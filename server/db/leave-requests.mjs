import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";
import { paperIssueFields, validatePaperValues } from "../../src/shared/ministry-papers.js";
import { algeriaToday } from "../../src/shared/career-dates.js";
import { calendarCharges, normalizeLeaveReason, validateLeavePeriod, validLeaveReason } from "../../src/shared/leave-rules.js";
import { paperContext, requestFields, readPaperPayload, paperPrefill } from "./paper-data.mjs";
import { lockSubmissionKey, saveSubmissionResult } from "./request-idempotency.mjs";
import { paperJobsForRequests } from "./paper-job-queries.mjs";
import { activeReservationRows, activeReservationTotals, insertActiveReservations, lockRequestReservations,
  reservationShortages, transitionActiveReservations } from "./leave-reservations.mjs";

const asIso = value => value instanceof Date ? value.toISOString() : value;
const asDate = value => asIso(value)?.slice(0, 10);
const decimal = value => Number(value);
export { calendarCharges };
const parseSnapshot = value => {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null; }
  catch { return null; }
};
const requestQuery = `SELECT r.*, e.employee_number, e.first_name, e.last_name,
  c.type_id, c.name_en, c.name_ar, c.requires_balance, l.name AS type_name,
  c.template_key, c.template_review_required, c.request_fields,
  COALESCE(c.balance_type_id, c.leave_type_id) AS balance_type_id, bc.type_id AS balance_group,
  ld.issued_at AS paper_issued_at, pd.manual_signed_at,
  COALESCE(hp.display_name, hu.username) AS handler_name
  FROM leave_requests r JOIN employees e ON e.employee_id = r.employee_id
  JOIN leave_types l ON l.leave_type_id = r.leave_type_id
  LEFT JOIN leave_type_catalog c ON c.leave_type_id = l.leave_type_id
  LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = COALESCE(c.balance_type_id, c.leave_type_id)
  LEFT JOIN leave_request_documents ld ON ld.leave_request_id = r.leave_request_id
  LEFT JOIN documents pd ON pd.document_id = ld.document_id
  LEFT JOIN users hu ON hu.user_id = r.handled_by_user_id
  LEFT JOIN user_profiles hp ON hp.user_id = hu.user_id`;

async function publicRequests(db, rows, viewer, protection, prefill = false) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.leave_request_id);
  const marks = ids.map(() => "?").join(",");
  const [actions] = await db.execute(`SELECT w.entity_id, w.action, w.comments, w.action_date,
    COALESCE(p.display_name, u.username) AS actor FROM workflow_actions w
    JOIN users u ON u.user_id = w.user_id LEFT JOIN user_profiles p ON p.user_id = u.user_id
    WHERE w.entity_type = 'LEAVE_REQUEST' AND w.entity_id IN (${marks}) ORDER BY w.workflow_action_id`, ids);
  const [charged] = await db.execute(`SELECT ch.leave_request_id, ch.year, ch.days,
    rr.balance_type_id, rr.status AS reservation_status,
    b.allocated_days, b.used_days, COALESCE(active.reserved_days, 0) AS reserved_days
    FROM leave_request_charges ch
    JOIN leave_requests r ON r.leave_request_id = ch.leave_request_id
    LEFT JOIN leave_type_catalog c ON c.leave_type_id = r.leave_type_id
    LEFT JOIN leave_request_reservations rr ON rr.leave_request_id = ch.leave_request_id AND rr.year = ch.year
    LEFT JOIN leave_balances b ON b.employee_id = r.employee_id
      AND b.leave_type_id = COALESCE(rr.balance_type_id, c.balance_type_id, c.leave_type_id) AND b.year = ch.year
    LEFT JOIN (SELECT employee_id, balance_type_id, year, SUM(days) AS reserved_days
      FROM leave_request_reservations WHERE status = 'ACTIVE' AND employee_id IN
        (SELECT employee_id FROM leave_requests WHERE leave_request_id IN (${marks}))
      GROUP BY employee_id, balance_type_id, year) active
      ON active.employee_id = r.employee_id
      AND active.balance_type_id = COALESCE(rr.balance_type_id, c.balance_type_id, c.leave_type_id)
      AND active.year = ch.year
    WHERE ch.leave_request_id IN (${marks}) ORDER BY ch.year`, [...ids, ...ids]);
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
      reservationStatus: row.reservation_status || "NOT_REQUIRED",
      allocatedDays: row.allocated_days === null ? null : decimal(row.allocated_days),
      usedDays: row.used_days === null ? null : decimal(row.used_days),
      reservedDays: decimal(row.reserved_days),
      availableDays: row.allocated_days === null ? null : decimal(row.allocated_days) - decimal(row.used_days) - decimal(row.reserved_days) });
  }
  return Promise.all(rows.map(async row => {
    const protectedPayload = readPaperPayload(row, "leave-request", row.leave_request_id, protection);
    const snapshot = parseSnapshot(row.rules_snapshot);
    const typeNames = snapshot?.names || { fr: row.type_name, en: row.name_en, ar: row.name_ar };
    return { id: row.leave_request_id,
    reference: `CONGE-${String(row.leave_request_id).padStart(6, "0")}`,
    employeeName: `${row.first_name} ${row.last_name}`, employeeNumber: row.employee_number,
    typeId: snapshot?.typeId ?? row.type_id ?? null, typeNames,
    requiresBalance: snapshot ? !!snapshot.requiresBalance : !!row.requires_balance,
    rulesReviewRequired: !!row.rules_review_required,
    startDate: asDate(row.start_date), endDate: asDate(row.end_date),
    days: row.requested_days, reason: protectedPayload.reason ?? row.reason ?? "", status: row.status.toLowerCase(),
    submittedAt: asIso(row.submitted_at), handledBy: row.handler_name || null,
    decisionReason: row.decision_reason || null, balanceOverride: !!row.balance_override,
    templateKey: snapshot?.templateKey ?? row.template_key ?? null, templateReviewRequired: !!row.template_review_required,
    balanceGroup: snapshot?.balanceTypeKey ?? row.balance_group ?? null, requestFields: requestFields(row),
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
    clauses.push(`INSTR(LOWER(CONCAT_WS(' ', e.employee_number, e.first_name, e.last_name,
      COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.rules_snapshot, '$.names.fr')), l.name),
      COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.rules_snapshot, '$.names.en')), c.name_en),
      COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.rules_snapshot, '$.names.ar')), c.name_ar),
      CONCAT('CONGE-', LPAD(r.leave_request_id, 6, '0')))), LOWER(?)) > 0`);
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

function snapshotFor(row) { return parseSnapshot(row.rules_snapshot); }

function sameCharges(expected, stored) {
  return expected.length === stored.length && expected.every((charge, index) =>
    Number(charge.year) === Number(stored[index]?.year) && Number(charge.days) === Number(stored[index]?.days));
}

export async function validateStoredLeaveRequest(db, row, protection) {
  const snapshot = snapshotFor(row);
  if (!snapshot || row.rules_review_required) return { valid: false, reason: "rules-review-required" };
  let payload;
  try { payload = readPaperPayload(row, "leave-request", row.leave_request_id, protection); }
  catch { return { valid: false, reason: "protected-details-unavailable" }; }
  const period = validateLeavePeriod({ startDate: asDate(row.start_date), endDate: asDate(row.end_date),
    type: { templateKey: snapshot.templateKey, maxDays: snapshot.maxDays },
    details: payload.details || {}, submittedOn: snapshot.submittedOn });
  if (!period.ok || period.policy.fixedDays !== (snapshot.fixedDays ?? null) ||
      Number(row.requested_days) !== period.days) return { valid: false, reason: period.code || "rule-snapshot-mismatch" };
  const requiresBalance = snapshot.requiresBalance === true || Number(snapshot.requiresBalance) === 1;
  const balanceTypeId = snapshot.balanceTypeId === null ? null : Number(snapshot.balanceTypeId);
  if (requiresBalance && (!Number.isSafeInteger(balanceTypeId) || balanceTypeId < 1 || !snapshot.balanceTypeKey)) {
    return { valid: false, reason: "balance-group-missing" };
  }
  const [storedCharges] = await db.execute(`SELECT year, days FROM leave_request_charges
    WHERE leave_request_id = ? ORDER BY year FOR UPDATE`, [row.leave_request_id]);
  if (!sameCharges(period.charges, storedCharges)) return { valid: false, reason: "year-charges-mismatch" };
  const [reservations] = await db.execute(`SELECT employee_id, balance_type_id, year, days, status
    FROM leave_request_reservations WHERE leave_request_id = ? ORDER BY year FOR UPDATE`, [row.leave_request_id]);
  if (!requiresBalance) return reservations.length ? { valid: false, reason: "unexpected-reservation" } :
    { valid: true, snapshot, period, details: payload.details || {} };
  const expectedStatus = row.status === "SUBMITTED" ? "ACTIVE" : row.status === "APPROVED" ? "CONSUMED" :
    ["REJECTED", "CANCELLED"].includes(row.status) ? "RELEASED" : null;
  if (!expectedStatus || reservations.length !== period.charges.length || period.charges.some((charge, index) => {
    const reservation = reservations[index];
    return !reservation || Number(reservation.employee_id) !== Number(row.employee_id) ||
      Number(reservation.balance_type_id) !== balanceTypeId || Number(reservation.year) !== charge.year ||
      Number(reservation.days) !== charge.days || reservation.status !== expectedStatus;
  })) return { valid: false, reason: "reservation-state-mismatch" };
  return { valid: true, snapshot, period, details: payload.details || {} };
}

async function lockEmployee(db, employeeId) {
  const [rows] = await db.execute("SELECT employee_id FROM employees WHERE employee_id = ? FOR UPDATE", [employeeId]);
  return rows[0] || null;
}

export async function submitLeaveRequest(pool, { typeId, startDate, endDate, reason, details = {}, idempotencyKey, userId, employeeId, ip, viewer, authorize }, protection) {
  const safeReason = normalizeLeaveReason(reason ?? "");
  if (!validLeaveReason(safeReason) || !details || typeof details !== "object" || Array.isArray(details)) {
    return { status: 400, code: "LEAVE_INVALID_FIELDS", error: "Invalid leave request" };
  }
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    if (idempotencyKey) {
      const idem = await lockSubmissionKey(db, { userId, scope: "leave-submission", key: idempotencyKey,
        payload: { typeId, startDate, endDate, reason: safeReason, details } });
      if (idem.conflict) return { status: 409, error: "Idempotency key reused with different request" };
      if (idem.entityId) return { status: 200, request: await getLeaveRequest(db, idem.entityId, viewer, protection) };
    }
    if (!await lockEmployee(db, employeeId)) return { status: 403, error: "Forbidden" };
    const [types] = await db.execute(`SELECT c.*, l.name AS name_fr, l.default_days,
        bc.type_id AS balance_type_key
      FROM leave_type_catalog c JOIN leave_types l ON l.leave_type_id = c.leave_type_id
      LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = COALESCE(c.balance_type_id, c.leave_type_id)
      WHERE c.type_id = ? AND c.active = TRUE FOR UPDATE`, [typeId]);
    if (!types.length) return { status: 400, error: "Leave type unavailable" };
    const [clock] = await db.execute("SELECT UTC_TIMESTAMP(3) AS submitted_at");
    const submittedAt = clock[0].submitted_at;
    const submittedOn = algeriaToday(submittedAt);
    const type = types[0];
    const validation = validateLeavePeriod({ startDate, endDate, type: { templateKey: type.template_key,
      maxDays: type.default_days }, details, submittedOn });
    if (!validation.ok) return { status: 400, error: validation.error, code: validation.code, fields: validation.fields };
    if (!validatePaperValues(details, requestFields(type), { today: submittedOn })) {
      return { status: 400, error: "Invalid request details" };
    }
    const hasDetails = Object.keys(details).length > 0;
    if ((hasDetails || safeReason) && !protection) {
      return { status: 503, error: "Personnel protection unavailable" };
    }
    const requiresBalance = !!type.requires_balance;
    const balanceTypeId = requiresBalance ? Number(type.balance_type_id || type.leave_type_id) : null;
    const balanceTypeKey = requiresBalance ? type.balance_type_key || type.type_id : null;
    if (requiresBalance) {
      const [unreviewed] = await db.execute(`SELECT leave_request_id FROM leave_requests
        WHERE employee_id = ? AND status = 'SUBMITTED'
          AND (rules_review_required = TRUE OR rules_snapshot IS NULL)
        ORDER BY leave_request_id FOR UPDATE`, [employeeId]);
      if (unreviewed.length) return { status: 409, code: "LEAVE_REVIEW_REQUIRED",
        error: "An existing leave request requires RH review", rulesReviewRequired: true };
      const { shortages } = await reservationShortages(db, { employeeId, balanceTypeId, charges: validation.charges });
      if (shortages.length) return { status: 409, code: "LEAVE_BALANCE_INSUFFICIENT",
        error: "Insufficient leave balance", shortages };
    }
    const [overlap] = await db.execute(`SELECT leave_request_id FROM leave_requests
      WHERE employee_id = ? AND status = 'APPROVED'
        AND start_date <= ? AND end_date >= ? LIMIT 1 FOR UPDATE`,
    [employeeId, endDate, startDate]);
    if (overlap.length) return { status: 409, code: "LEAVE_OVERLAP", error: "Approved leave overlaps these dates" };
    const snapshot = { typeId: type.type_id,
      names: { fr: type.name_fr, en: type.name_en, ar: type.name_ar },
      maxDays: validation.policy.maxDays, fixedDays: validation.policy.fixedDays,
      requiresBalance, balanceTypeId, balanceTypeKey, templateKey: validation.policy.templateKey,
      submittedOn, rulesVersion: Number(type.rules_version) };
    const [created] = await db.execute(`INSERT INTO leave_requests
      (employee_id, leave_type_id, start_date, end_date, reason, status, submitted_at,
       requested_by_user_id, requested_days, rules_snapshot, rules_review_required)
      VALUES (?, ?, ?, ?, NULL, 'SUBMITTED', ?, ?, ?, ?, FALSE)`,
    [employeeId, type.leave_type_id, startDate, endDate, submittedAt, userId, validation.days, JSON.stringify(snapshot)]);
    const id = created.insertId;
    if (idempotencyKey) await saveSubmissionResult(db, { userId, scope: "leave-submission", key: idempotencyKey, entityId: id });
    if (hasDetails || safeReason) {
      const payload = { details, ...(safeReason ? { reason: safeReason } : {}) };
      await db.execute("UPDATE leave_requests SET protected_details = ? WHERE leave_request_id = ?",
        [protection.encrypt(payload, paperContext(employeeId, "leave-request", id)), id]);
    }
    for (const charge of validation.charges) {
      await db.execute("INSERT INTO leave_request_charges (leave_request_id, year, days) VALUES (?, ?, ?)",
        [id, charge.year, charge.days]);
    }
    if (requiresBalance) await insertActiveReservations(db, { leaveRequestId: id, employeeId, balanceTypeId,
      charges: validation.charges });
    await appendWorkflow(db, { entityType: "LEAVE_REQUEST", entityId: id, userId, action: "SUBMITTED" });
    await appendAudit(db, { userId, action: "CREATE", entityType: "LEAVE_REQUEST", entityId: id, ip,
      description: "Leave request submitted", newValues: { typeId, startDate, endDate, days: validation.days,
        balanceGroup: balanceTypeKey, reservedDays: requiresBalance ? validation.days : 0 } });
    return { status: 201, request: await getLeaveRequest(db, id, viewer, protection) };
  });
}

export async function listLeaveBalances(db, employeeId) {
  const [rows] = await db.execute(`SELECT c.type_id, b.year, b.allocated_days, b.used_days
    FROM leave_balances b JOIN leave_type_catalog c ON c.leave_type_id = b.leave_type_id
    WHERE b.employee_id = ? ORDER BY b.year DESC, c.type_id`, [employeeId]);
  const reserved = await activeReservationTotals(db, employeeId);
  const balances = new Map();
  for (const row of rows) balances.set(`${row.type_id}:${row.year}`, { typeId: row.type_id, year: Number(row.year),
    allocatedDays: decimal(row.allocated_days), usedDays: decimal(row.used_days), reservedDays: 0 });
  for (const row of reserved) {
    const key = `${row.type_id}:${row.year}`;
    if (!balances.has(key)) balances.set(key, { typeId: row.type_id, year: Number(row.year),
      allocatedDays: 0, usedDays: 0, reservedDays: 0 });
    balances.get(key).reservedDays = decimal(row.reserved_days);
  }
  return [...balances.values()].sort((left, right) => right.year - left.year || left.typeId.localeCompare(right.typeId))
    .map(balance => ({ ...balance, availableDays: balance.allocatedDays - balance.usedDays - balance.reservedDays }));
}

export async function setLeaveBalance(pool, { employeeNumber, typeId, year, allocatedDays, reason, userId, ip, authorize }) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [employees] = await db.execute("SELECT employee_id FROM employees WHERE employee_number = ? FOR UPDATE", [employeeNumber]);
    const [types] = await db.execute("SELECT COALESCE(balance_type_id, leave_type_id) AS leave_type_id FROM leave_type_catalog WHERE type_id = ? FOR UPDATE", [typeId]);
    if (!employees.length || !types.length) return { status: 404, error: "Employee or leave type not found" };
    const employeeId = employees[0].employee_id;
    const leaveTypeId = types[0].leave_type_id;
    await db.execute(`INSERT IGNORE INTO leave_balances
      (employee_id, leave_type_id, year, allocated_days, used_days) VALUES (?, ?, ?, 0, 0)`,
    [employeeId, leaveTypeId, year]);
    const [rows] = await db.execute(`SELECT * FROM leave_balances
      WHERE employee_id = ? AND leave_type_id = ? AND year = ? FOR UPDATE`, [employeeId, leaveTypeId, year]);
    const prior = rows[0];
    const reservations = await activeReservationRows(db, { employeeId, balanceTypeId: leaveTypeId, year });
    const reservedDays = reservations.reduce((sum, row) => sum + decimal(row.days), 0);
    if (allocatedDays < decimal(prior.used_days) + reservedDays) return { status: 409,
      code: "LEAVE_ALLOCATION_BELOW_COMMITMENTS", error: "Allocation below used and reserved days" };
    await db.execute("UPDATE leave_balances SET allocated_days = ? WHERE leave_balance_id = ?", [allocatedDays, prior.leave_balance_id]);
    await appendAudit(db, { userId, action: "UPDATE", entityType: "LEAVE_BALANCE", entityId: prior.leave_balance_id,
      ip, description: "Leave allocation set by RH",
      oldValues: { allocatedDays: decimal(prior.allocated_days), usedDays: decimal(prior.used_days), reservedDays },
      newValues: { employeeNumber, typeId, year, allocatedDays, reservedDays, reason } });
    return { status: 200, balance: { typeId, year, allocatedDays,
      usedDays: decimal(prior.used_days), reservedDays,
      availableDays: allocatedDays - decimal(prior.used_days) - reservedDays } };
  });
}

export async function decideLeaveRequest(pool, { id, decision, reason, overrideBalance, userId, ip, viewer, authorize }, protection) {
  const preflight = await inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [lookups] = await db.execute("SELECT employee_id FROM leave_requests WHERE leave_request_id = ?", [id]);
    return lookups.length ? { employeeId: Number(lookups[0].employee_id) } : { status: 404 };
  });
  if (preflight.status) return preflight;
  const employeeId = preflight.employeeId;
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    if (!await lockEmployee(db, employeeId)) return { status: 404 };
    const [rows] = await db.execute(`${requestQuery} WHERE r.leave_request_id = ? FOR UPDATE`, [id]);
    const request = rows[0];
    if (!request || Number(request.employee_id) !== employeeId) return { status: 404 };
    if (request.status !== "SUBMITTED") return { status: 409, error: "Request already decided" };
    if (!["approve", "reject"].includes(decision)) return { status: 400, error: "Invalid leave decision" };
    if (decision === "reject") {
      const reservations = await lockRequestReservations(db, id);
      const active = reservations.filter(row => row.status === "ACTIVE");
      if (active.length) await transitionActiveReservations(db, id, "RELEASED", active.length);
      await db.execute(`UPDATE leave_requests SET status = 'REJECTED', handled_by_user_id = ?,
        decision_reason = ? WHERE leave_request_id = ?`, [userId, reason, id]);
    } else {
      if (request.rules_review_required) return { status: 409, code: "LEAVE_REVIEW_REQUIRED",
        error: "Request requires RH review", rulesReviewRequired: true };
      const stored = await validateStoredLeaveRequest(db, request, protection);
      if (!stored.valid) {
        if (!request.rules_review_required) {
          await db.execute("UPDATE leave_requests SET rules_review_required = TRUE WHERE leave_request_id = ?", [id]);
          await appendAudit(db, { userId, action: "UPDATE", entityType: "LEAVE_REQUEST", entityId: id, ip,
            description: "Leave request flagged for rule review", newValues: { reason: stored.reason } });
        }
        return { status: 409, code: "LEAVE_REVIEW_REQUIRED",
          error: "Request requires RH review", rulesReviewRequired: true };
      }
      const [overlap] = await db.execute(`SELECT leave_request_id FROM leave_requests
        WHERE employee_id = ? AND status = 'APPROVED' AND leave_request_id <> ?
          AND start_date <= ? AND end_date >= ? LIMIT 1 FOR UPDATE`,
      [employeeId, id, asDate(request.end_date), asDate(request.start_date)]);
      if (overlap.length) return { status: 409, code: "LEAVE_OVERLAP", error: "Approved leave overlaps these dates" };
      const charges = stored.period.charges;
      const snapshot = stored.snapshot;
      let shortages = [];
      if (snapshot.requiresBalance) {
        const result = await reservationShortages(db, { employeeId, balanceTypeId: Number(snapshot.balanceTypeId),
          charges, exceptRequestId: id });
        shortages = result.shortages;
        if (shortages.length && (!overrideBalance || !reason)) return { status: 409,
          code: "LEAVE_BALANCE_INSUFFICIENT", error: "Insufficient leave balance", shortages };
        for (const charge of [...charges].sort((left, right) => left.year - right.year)) {
          await db.execute(`INSERT IGNORE INTO leave_balances
            (employee_id, leave_type_id, year, allocated_days, used_days) VALUES (?, ?, ?, 0, 0)`,
          [employeeId, snapshot.balanceTypeId, charge.year]);
          await db.execute(`UPDATE leave_balances SET used_days = used_days + ?
            WHERE employee_id = ? AND leave_type_id = ? AND year = ?`,
          [charge.days, employeeId, snapshot.balanceTypeId, charge.year]);
        }
        const reservations = await lockRequestReservations(db, id);
        await transitionActiveReservations(db, id, "CONSUMED", reservations.length);
      }
      await db.execute(`UPDATE leave_requests SET status = 'APPROVED', handled_by_user_id = ?,
        approved_at = UTC_TIMESTAMP(), balance_override = ?, balance_override_reason = ?
        WHERE leave_request_id = ?`, [userId, shortages.length > 0, shortages.length > 0 ? reason : null, id]);
      await appendAudit(db, { userId, action: "APPROVE", entityType: "LEAVE_REQUEST", entityId: id, ip,
        description: shortages.length ? "Leave approved with balance exception" : "Leave approved",
        newValues: { chargedDays: request.requested_days, shortages, balanceOverride: shortages.length > 0,
          balanceGroup: snapshot.balanceTypeKey, ...(shortages.length ? { reason } : {}) } });
    }
    await appendWorkflow(db, { entityType: "LEAVE_REQUEST", entityId: id, userId,
      action: decision === "approve" ? "APPROVED" : "REJECTED", comments: reason || null });
    if (decision === "reject") await appendAudit(db, { userId, action: "REJECT", entityType: "LEAVE_REQUEST",
      entityId: id, ip, description: "Leave request rejected", newValues: { reason } });
    return { status: 200, request: await getLeaveRequest(db, id, viewer, protection) };
  });
}
