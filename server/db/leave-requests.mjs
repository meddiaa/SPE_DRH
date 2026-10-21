import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";
import { paperIssueFields, validatePaperValues, requiredLeaveDuration } from "../../src/shared/ministry-papers.js";
import { paperContext, requestFields, readPaperPayload, paperPrefill } from "./paper-data.mjs";
import { lockSubmissionKey, saveSubmissionResult } from "./request-idempotency.mjs";
import { paperJobsForRequests } from "./paper-job-queries.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const asIso = value => value instanceof Date ? value.toISOString() : value;
const asDate = value => asIso(value)?.slice(0, 10);
const decimal = value => Number(value);
const requestQuery = `SELECT r.*, e.employee_number, e.first_name, e.last_name,
  c.type_id, c.name_en, c.name_ar, c.requires_balance, l.name AS type_name,
  c.template_key, c.template_review_required, c.request_fields,
  COALESCE(c.balance_type_id, c.leave_type_id) AS balance_type_id, bc.type_id AS balance_group,
  ld.issued_at AS paper_issued_at, pd.manual_signed_at,
  COALESCE(hp.display_name, hu.username) AS handler_name
  FROM leave_requests r JOIN employees e ON e.employee_id = r.employee_id
  JOIN leave_types l ON l.leave_type_id = r.leave_type_id
  JOIN leave_type_catalog c ON c.leave_type_id = l.leave_type_id
  LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = c.balance_type_id
  LEFT JOIN leave_request_documents ld ON ld.leave_request_id = r.leave_request_id
  LEFT JOIN documents pd ON pd.document_id = ld.document_id
  LEFT JOIN users hu ON hu.user_id = r.handled_by_user_id
  LEFT JOIN user_profiles hp ON hp.user_id = hu.user_id`;

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export function calendarCharges(startDate, endDate) {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (!start || !end || end < start) return null;
  const days = Math.round((end - start) / DAY_MS) + 1;
  if (days > 3650) return null;
  const charges = [];
  for (let year = start.getUTCFullYear(); year <= end.getUTCFullYear(); year += 1) {
    const lower = Math.max(start.getTime(), Date.UTC(year, 0, 1));
    const upper = Math.min(end.getTime(), Date.UTC(year + 1, 0, 1) - DAY_MS);
    charges.push({ year, days: Math.round((upper - lower) / DAY_MS) + 1 });
  }
  return { days, charges };
}

async function publicRequests(db, rows, viewer, protection, prefill = false) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.leave_request_id);
  const marks = ids.map(() => "?").join(",");
  const [actions] = await db.execute(`SELECT w.entity_id, w.action, w.comments, w.action_date,
    COALESCE(p.display_name, u.username) AS actor FROM workflow_actions w
    JOIN users u ON u.user_id = w.user_id LEFT JOIN user_profiles p ON p.user_id = u.user_id
    WHERE w.entity_type = 'LEAVE_REQUEST' AND w.entity_id IN (${marks}) ORDER BY w.workflow_action_id`, ids);
  const [charged] = await db.execute(`SELECT ch.leave_request_id, ch.year, ch.days,
    b.allocated_days, b.used_days FROM leave_request_charges ch
    JOIN leave_requests r ON r.leave_request_id = ch.leave_request_id
    JOIN leave_type_catalog c ON c.leave_type_id = r.leave_type_id
    LEFT JOIN leave_balances b ON b.employee_id = r.employee_id
      AND b.leave_type_id = COALESCE(c.balance_type_id, c.leave_type_id) AND b.year = ch.year
    WHERE ch.leave_request_id IN (${marks}) ORDER BY ch.year`, ids);
  const jobs = await paperJobsForRequests(db, "leave", ids.map(Number));
  const history = new Map();
  const charges = new Map();
  for (const row of actions) {
    if (!history.has(row.entity_id)) history.set(row.entity_id, []);
    history.get(row.entity_id).push({ action: row.action, date: asIso(row.action_date), actor: row.actor,
      ...(row.comments && (viewer.role === "hr" || row.action === "REJECTED") ? { reason: row.comments } : {}) });
  }
  for (const row of charged) {
    if (!charges.has(row.leave_request_id)) charges.set(row.leave_request_id, []);
    charges.get(row.leave_request_id).push({ year: row.year, days: row.days,
      allocatedDays: row.allocated_days === null ? null : decimal(row.allocated_days),
      usedDays: row.used_days === null ? null : decimal(row.used_days),
      availableDays: row.allocated_days === null ? null : decimal(row.allocated_days) - decimal(row.used_days) });
  }
  return Promise.all(rows.map(async row => {
    const protectedPayload = readPaperPayload(row, "leave-request", row.leave_request_id, protection);
    return { id: row.leave_request_id,
    reference: `CONGE-${String(row.leave_request_id).padStart(6, "0")}`,
    employeeName: `${row.first_name} ${row.last_name}`, employeeNumber: row.employee_number,
    typeId: row.type_id, typeNames: { fr: row.type_name, en: row.name_en, ar: row.name_ar },
    requiresBalance: !!row.requires_balance, startDate: asDate(row.start_date), endDate: asDate(row.end_date),
    days: row.requested_days, reason: protectedPayload.reason ?? row.reason ?? "", status: row.status.toLowerCase(),
    submittedAt: asIso(row.submitted_at), handledBy: row.handler_name || null,
    decisionReason: row.decision_reason || null, balanceOverride: !!row.balance_override,
    templateKey: row.template_key || null, templateReviewRequired: !!row.template_review_required,
    balanceGroup: row.balance_group || null, requestFields: requestFields(row),
    details: protectedPayload.details || {},
    documentAvailable: !!row.paper_issued_at, issuedAt: row.paper_issued_at ? asIso(row.paper_issued_at) : null,
    manualSignedAt: row.manual_signed_at ? asIso(row.manual_signed_at) : null,
    ...(jobs.has(Number(row.leave_request_id)) ? { generationJob: jobs.get(Number(row.leave_request_id)) } : {}),
    ...(viewer.role === "hr" ? { issueFields: paperIssueFields(row.template_key),
      ...(prefill ? { paperData: { ...await paperPrefill(db, row.employee_id, row.template_key, protection),
        ...Object.fromEntries(paperIssueFields(row.template_key)
          .filter(field => typeof protectedPayload.details?.[field.key] === "string")
          .map(field => [field.key, protectedPayload.details[field.key]])),
        ...protectedPayload.paperData } } : {}) } : {}),
    charges: charges.get(row.leave_request_id) || [], history: history.get(row.leave_request_id) || [] };
  }));
}

export async function pageLeaveRequests(db, viewer, protection, { page, pageSize, q, status, issued }) {
  const own = viewer.role === "employee", args = own ? [viewer.employeeId] : [];
  const [counts] = await db.execute(`SELECT r.status, COUNT(*) AS total, SUM(ld.document_id IS NOT NULL) AS papers
    FROM leave_requests r LEFT JOIN leave_request_documents ld ON ld.leave_request_id = r.leave_request_id
    ${own ? "WHERE r.employee_id = ?" : ""} GROUP BY r.status`, args);
  const summary = Object.fromEntries(counts.map(row => [row.status.toLowerCase(), Number(row.total)]));
  summary.issued = counts.reduce((sum, row) => sum + Number(row.papers || 0), 0);
  const clauses = own ? ["r.employee_id = ?"] : [];
  if (status) { clauses.push("r.status = ?"); args.push(status.toUpperCase()); }
  if (issued) clauses.push("ld.document_id IS NOT NULL");
  if (q) {
    clauses.push("INSTR(LOWER(CONCAT_WS(' ', e.employee_number, e.first_name, e.last_name, l.name, c.name_en, c.name_ar, CONCAT('CONGE-', LPAD(r.leave_request_id, 6, '0')))), LOWER(?)) > 0");
    args.push(q);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const from = requestQuery.slice(requestQuery.indexOf("\n  FROM"));
  const [[count]] = await db.execute(`SELECT COUNT(*) AS total ${from}${where}`, args);
  const [rows] = await db.execute(`${requestQuery}${where} ORDER BY r.leave_request_id DESC LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize]);
  return { requests: await publicRequests(db, rows, viewer, protection), page, pageSize, total: Number(count.total),
    pageCount: Math.ceil(Number(count.total) / pageSize), summary };
}

export async function getLeaveRequest(db, id, viewer, protection) {
  const own = viewer.role === "employee";
  const [rows] = await db.execute(`${requestQuery} WHERE r.leave_request_id = ?${own ? " AND r.employee_id = ?" : ""}`,
    own ? [id, viewer.employeeId] : [id]);
  return (await publicRequests(db, rows, viewer, protection, true))[0] || null;
}

export async function submitLeaveRequest(pool, { typeId, startDate, endDate, reason, details = {}, idempotencyKey, userId, employeeId, ip, viewer, authorize }, protection) {
  const duration = calendarCharges(startDate, endDate);
  if (!duration) return { status: 400, error: "Invalid dates" };
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const safeReason = reason || "";
    if (idempotencyKey) {
      const idem = await lockSubmissionKey(db, { userId, scope: "leave-submission", key: idempotencyKey,
        payload: { typeId, startDate, endDate, reason: safeReason, details } });
      if (idem.conflict) return { status: 409, error: "Idempotency key reused with different request" };
      if (idem.entityId) return { status: 200, request: await getLeaveRequest(db, idem.entityId, viewer, protection) };
    }
    const [types] = await db.execute(`SELECT c.* FROM leave_type_catalog c
      WHERE c.type_id = ? AND c.active = TRUE FOR UPDATE`, [typeId]);
    if (!types.length) return { status: 400, error: "Leave type unavailable" };
    const requiredDuration = requiredLeaveDuration(types[0].template_key);
    if (requiredDuration !== null && duration.days !== requiredDuration) return { status: 400, error: "Invalid leave duration" };
    if (!validatePaperValues(details, requestFields(types[0]))) return { status: 400, error: "Invalid request details" };
    const hasDetails = Object.keys(details).length > 0;
    if ((hasDetails || safeReason) && !protection) {
      return { status: 503, error: "Personnel protection unavailable" };
    }
    const [created] = await db.execute(`INSERT INTO leave_requests
      (employee_id, leave_type_id, start_date, end_date, reason, status,
       submitted_at, requested_by_user_id, requested_days)
      VALUES (?, ?, ?, ?, ?, 'SUBMITTED', UTC_TIMESTAMP(), ?, ?)`,
    [employeeId, types[0].leave_type_id, startDate, endDate, null,
      userId, duration.days]);
    const id = created.insertId;
    if (idempotencyKey) await saveSubmissionResult(db, { userId, scope: "leave-submission", key: idempotencyKey, entityId: id });
    if (hasDetails || safeReason) {
      const payload = { details, ...(safeReason ? { reason: safeReason } : {}) };
      await db.execute("UPDATE leave_requests SET protected_details = ? WHERE leave_request_id = ?",
        [protection.encrypt(payload, paperContext(employeeId, "leave-request", id)), id]);
    }
    for (const charge of duration.charges) {
      await db.execute("INSERT INTO leave_request_charges (leave_request_id, year, days) VALUES (?, ?, ?)",
        [id, charge.year, charge.days]);
    }
    await appendWorkflow(db, { entityType: "LEAVE_REQUEST", entityId: id, userId, action: "SUBMITTED" });
    await appendAudit(db, { userId, action: "CREATE", entityType: "LEAVE_REQUEST", entityId: id, ip,
      description: "Leave request submitted", newValues: { typeId, startDate, endDate, days: duration.days } });
    return { status: 201, request: await getLeaveRequest(db, id, viewer, protection) };
  });
}

export async function listLeaveBalances(db, employeeId) {
  const [rows] = await db.execute(`SELECT c.type_id, b.year, b.allocated_days, b.used_days
    FROM leave_balances b JOIN leave_type_catalog c ON c.leave_type_id = b.leave_type_id
    WHERE b.employee_id = ? ORDER BY b.year DESC, c.type_id`, [employeeId]);
  return rows.map(row => ({ typeId: row.type_id, year: row.year,
    allocatedDays: decimal(row.allocated_days), usedDays: decimal(row.used_days),
    availableDays: decimal(row.allocated_days) - decimal(row.used_days) }));
}

export async function setLeaveBalance(pool, { employeeNumber, typeId, year, allocatedDays, reason, userId, ip, authorize }) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [employees] = await db.execute("SELECT employee_id FROM employees WHERE employee_number = ? FOR UPDATE", [employeeNumber]);
    const [types] = await db.execute("SELECT COALESCE(balance_type_id, leave_type_id) AS leave_type_id FROM leave_type_catalog WHERE type_id = ?", [typeId]);
    if (!employees.length || !types.length) return { status: 404, error: "Employee or leave type not found" };
    const employeeId = employees[0].employee_id;
    const leaveTypeId = types[0].leave_type_id;
    await db.execute(`INSERT IGNORE INTO leave_balances
      (employee_id, leave_type_id, year, allocated_days, used_days) VALUES (?, ?, ?, 0, 0)`,
    [employeeId, leaveTypeId, year]);
    const [rows] = await db.execute(`SELECT * FROM leave_balances
      WHERE employee_id = ? AND leave_type_id = ? AND year = ? FOR UPDATE`, [employeeId, leaveTypeId, year]);
    const prior = rows[0];
    if (allocatedDays < decimal(prior.used_days)) return { status: 409, error: "Allocation below used days" };
    await db.execute("UPDATE leave_balances SET allocated_days = ? WHERE leave_balance_id = ?", [allocatedDays, prior.leave_balance_id]);
    await appendAudit(db, { userId, action: "UPDATE", entityType: "LEAVE_BALANCE", entityId: prior.leave_balance_id,
      ip, description: "Leave allocation set by RH", oldValues: { allocatedDays: decimal(prior.allocated_days), usedDays: decimal(prior.used_days) },
      newValues: { employeeNumber, typeId, year, allocatedDays, reason } });
    return { status: 200, balance: { typeId, year, allocatedDays,
      usedDays: decimal(prior.used_days), availableDays: allocatedDays - decimal(prior.used_days) } };
  });
}

export async function decideLeaveRequest(pool, { id, decision, reason, overrideBalance, userId, ip, viewer, authorize }, protection) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [rows] = await db.execute(`${requestQuery} WHERE r.leave_request_id = ? FOR UPDATE`, [id]);
    const request = rows[0];
    if (!request) return { status: 404 };
    if (request.status !== "SUBMITTED") return { status: 409, error: "Request already decided" };
    const requiredDuration = requiredLeaveDuration(request.template_key);
    if (decision === "approve" && requiredDuration !== null &&
        calendarCharges(asDate(request.start_date), asDate(request.end_date))?.days !== requiredDuration) {
      return { status: 409, error: "Request duration does not match the source template" };
    }
    if (decision === "reject") {
      await db.execute(`UPDATE leave_requests SET status = 'REJECTED', handled_by_user_id = ?,
        decision_reason = ? WHERE leave_request_id = ?`, [userId, reason, id]);
    } else {
      await db.execute("SELECT employee_id FROM employees WHERE employee_id = ? FOR UPDATE", [request.employee_id]);
      const [overlap] = await db.execute(`SELECT leave_request_id FROM leave_requests
        WHERE employee_id = ? AND status = 'APPROVED' AND leave_request_id <> ?
          AND start_date <= ? AND end_date >= ? LIMIT 1 FOR UPDATE`,
      [request.employee_id, id, asDate(request.end_date), asDate(request.start_date)]);
      if (overlap.length) return { status: 409, error: "Approved leave overlaps these dates" };
      const [charges] = await db.execute("SELECT year, days FROM leave_request_charges WHERE leave_request_id = ? ORDER BY year", [id]);
      const shortages = [];
      if (request.requires_balance) {
        for (const charge of charges) {
          const [balances] = await db.execute(`SELECT * FROM leave_balances
            WHERE employee_id = ? AND leave_type_id = ? AND year = ? FOR UPDATE`,
          [request.employee_id, request.balance_type_id, charge.year]);
          const balance = balances[0];
          const available = balance ? decimal(balance.allocated_days) - decimal(balance.used_days) : 0;
          if (available < charge.days) shortages.push({ year: charge.year, missingDays: charge.days - available });
        }
        if (shortages.length && (!overrideBalance || !reason)) return { status: 409, error: "Insufficient leave balance", shortages };
        for (const charge of charges) {
          await db.execute(`INSERT IGNORE INTO leave_balances
            (employee_id, leave_type_id, year, allocated_days, used_days) VALUES (?, ?, ?, 0, 0)`,
          [request.employee_id, request.balance_type_id, charge.year]);
          await db.execute(`UPDATE leave_balances SET used_days = used_days + ?
            WHERE employee_id = ? AND leave_type_id = ? AND year = ?`,
          [charge.days, request.employee_id, request.balance_type_id, charge.year]);
        }
      }
      await db.execute(`UPDATE leave_requests SET status = 'APPROVED', handled_by_user_id = ?,
        approved_at = UTC_TIMESTAMP(), balance_override = ?, balance_override_reason = ?
        WHERE leave_request_id = ?`, [userId, shortages.length > 0, shortages.length > 0 ? reason : null, id]);
      await appendAudit(db, { userId, action: "APPROVE", entityType: "LEAVE_REQUEST", entityId: id, ip,
        description: shortages.length ? "Leave approved with balance exception" : "Leave approved",
        newValues: { chargedDays: request.requested_days, shortages, balanceOverride: shortages.length > 0,
          ...(shortages.length ? { reason } : {}) } });
    }
    await appendWorkflow(db, { entityType: "LEAVE_REQUEST", entityId: id, userId,
      action: decision === "approve" ? "APPROVED" : "REJECTED", comments: reason || null });
    if (decision === "reject") await appendAudit(db, { userId, action: "REJECT", entityType: "LEAVE_REQUEST",
      entityId: id, ip, description: "Leave request rejected", newValues: { reason } });
    return { status: 200, request: await getLeaveRequest(db, id, viewer, protection) };
  });
}
