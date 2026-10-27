import { createHash } from "node:crypto";
import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";
import { readActiveLetterhead } from "./document-letterhead.mjs";
import { getLeaveRequest, validateStoredLeaveRequest } from "./leave-requests.mjs";
import { buildMinistryPaper } from "../lib/ministry-paper.mjs";
import { notifyPaperReady } from "./paper-notifications.mjs";
import { paperContext, readPaperPayload, validateIssueData, saveProtectedPaper, readStoredPaper, paperEmployeeIdentity, paperPrefill } from "./paper-data.mjs";

export async function leaveIssueEmployee(pool, id, authorize) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [rows] = await db.execute("SELECT employee_id FROM leave_requests WHERE leave_request_id = ?", [id]);
    return rows.length ? { employeeId: Number(rows[0].employee_id) } : { status: 404 };
  });
}

async function leaveIssueSnapshot(db, id, protection, employeeId) {
  if (!Number.isSafeInteger(employeeId) || employeeId < 1) return { status: 404 };
  const [employees] = await db.execute("SELECT employee_id FROM employees WHERE employee_id = ? FOR UPDATE", [employeeId]);
  if (!employees.length) return { status: 404 };
  const [rows] = await db.execute(`SELECT r.*, e.first_name, e.last_name, e.employee_number,
    c.type_id, c.template_key, c.template_review_required, COALESCE(c.balance_type_id, c.leave_type_id) AS balance_type_id, c.name_en, c.name_ar,
    c.requires_balance, c.active, c.request_fields, l.name AS type_name
    FROM leave_requests r JOIN employees e ON e.employee_id = r.employee_id
    JOIN leave_type_catalog c ON c.leave_type_id = r.leave_type_id
    JOIN leave_types l ON l.leave_type_id = r.leave_type_id
    WHERE r.leave_request_id = ? FOR UPDATE`, [id]);
  const row = rows[0];
  if (!row || Number(row.employee_id) !== employeeId) return { status: 404 };
  if (row.status !== "APPROVED") return { status: 409, error: "Leave must be approved before issuance" };
  const validation = await validateStoredLeaveRequest(db, row, protection);
  if (!validation.valid) return { status: 409, code: "LEAVE_REVIEW_REQUIRED", error: "Verify the recorded leave period before issuance" };
  const rules = validation.snapshot;
  Object.assign(row, { type_id: rules.typeId, type_name: rules.names.fr, name_en: rules.names.en, name_ar: rules.names.ar,
    template_key: rules.templateKey, requires_balance: rules.requiresBalance,
    balance_type_id: rules.balanceTypeId });
  const [versions] = await db.execute(`SELECT section, version FROM employee_career_records
    WHERE employee_id = ? AND section IN ('initial', 'current', 'civil') ORDER BY section FOR UPDATE`, [row.employee_id]);
  const [employeeRows] = await db.execute(`SELECT e.recruitment_date, g.grade_name FROM employees e
    LEFT JOIN grades g ON g.grade_id = e.grade_id WHERE e.employee_id = ? FOR UPDATE`, [row.employee_id]);
  const [balanceSnapshot] = await db.execute(`SELECT ch.year, ch.days, b.allocated_days, b.used_days
    FROM leave_request_charges ch LEFT JOIN leave_balances b ON b.employee_id = ?
      AND b.leave_type_id = ? AND b.year = ch.year
    WHERE ch.leave_request_id = ? ORDER BY ch.year FOR UPDATE`, [row.employee_id, row.balance_type_id, id]);
  const [existing] = await db.execute("SELECT document_id FROM leave_request_documents WHERE leave_request_id = ?", [id]);
  if (existing.length) return { status: 409, error: "Paper already issued" };
  return { row, versions, employee: employeeRows[0] || {}, balanceSnapshot, letterhead: await readActiveLetterhead(db) };
}

function leaveIssueFingerprint(snapshot) {
  const { row, versions, employee, balanceSnapshot } = snapshot;
  return JSON.stringify({ letterheadRevisionId: snapshot.letterhead?.id || null,
    letterheadSha256: snapshot.letterhead?.contentSha256 || null,
    request: [row.leave_request_id, row.status, row.employee_id, row.leave_type_id,
    row.start_date, row.end_date, row.requested_days, row.reason, row.protected_details, row.requires_balance,
    row.rules_snapshot, row.rules_review_required,
    row.balance_type_id, row.type_id, row.template_key, row.template_review_required, row.request_fields,
    row.name_en, row.name_ar, row.type_name, row.employee_number, row.first_name, row.last_name],
    recruitmentDate: employee.recruitment_date, gradeName: employee.grade_name,
    careerVersions: versions.map(item => [item.section, Number(item.version)]),
    balanceSnapshot: balanceSnapshot.map(item => [item.year, item.days, item.allocated_days, item.used_days]) });
}

export async function captureLeaveIssue(db, { id, employeeId, paperData = {}, templateReviewConfirmed, viewer }, protection) {
  const snapshot = await leaveIssueSnapshot(db, id, protection, employeeId);
  if (snapshot.status) return snapshot;
  const { row } = snapshot;
  if (!row.template_key) return { status: 400, error: "Leave template unavailable" };
  if (!protection) return { status: 503, error: "Personnel protection unavailable" };
  paperData = { ...await paperPrefill(db, row.employee_id, row.template_key, protection), ...paperData };
  if (!validateIssueData(row.template_key, paperData) || (row.template_review_required && templateReviewConfirmed !== true)) {
    return { status: 400, error: "Verify paper fields and template review" };
  }
  const payload = readPaperPayload(row, "leave-request", id, protection);
  const details = payload.details || {};
  const request = await getLeaveRequest(db, id, viewer, protection);
  // Pending holds are shown in the portal; the paper retains the booked balance
  // after approved leave, so unrelated pending submissions do not change it.
  const remainingBalance = request.requiresBalance ? request.charges.reduce((sum, charge) =>
    sum + (charge.availableDays ?? 0) + (charge.reservedDays ?? 0), 0) : undefined;
  const identity = await paperEmployeeIdentity(db, row, row.template_key, protection);
  return { ...snapshot, fingerprint: leaveIssueFingerprint(snapshot), paperData, payload, details, identity,
    employeeId: Number(row.employee_id), startDate: request.startDate, endDate: request.endDate,
    days: request.days, remainingBalance };
}

export async function issueLeavePaper(pool, { id, paperData = {}, templateReviewConfirmed, userId, ip, viewer, authorize,
  expectedFingerprint, beforeCommit, finalizeJob, sessionHash }, protection, paperConverter) {
  const employeeLookup = await leaveIssueEmployee(pool, id, authorize);
  if (employeeLookup.status) return employeeLookup;
  const captured = await inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    if (beforeCommit && !await beforeCommit(db)) return { status: 409, error: "Paper job lease lost" };
    return captureLeaveIssue(db, { id, employeeId: employeeLookup.employeeId, paperData, templateReviewConfirmed, viewer }, protection);
  });
  if (captured.status) return captured;
  if (expectedFingerprint && createHash("sha256").update(captured.fingerprint).digest("hex") !== expectedFingerprint) {
    return { status: 409, error: "Leave request changed before paper generation" };
  }
  const { row, paperData: finalPaperData, payload, details, identity, startDate, endDate, days, remainingBalance, fingerprint } = captured;
  const reference = `CONGE-${String(id).padStart(6, "0")}`;
  let pdf;
  try { pdf = await buildMinistryPaper({ ...finalPaperData, grade: finalPaperData.rank, templateKey: row.template_key, reference,
    ...identity, employeeNumber: row.employee_number, startDate, endDate, days, remainingBalance,
    issuedAt: new Date().toISOString(), details }, { convert: paperConverter, letterheadOverride: captured.letterhead }); }
  catch (error) {
    if (["ERR_MINISTRY_TEMPLATE_FIELDS", "ERR_MINISTRY_TEMPLATE_PROVISIONAL"].includes(error.code)) return { status: 400, error: "Verify source template fields and duration" };
    if (error.code?.startsWith("WORD_PDF_")) return { status: 503, error: "Paper conversion unavailable" };
    throw error;
  }
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    if (beforeCommit && !await beforeCommit(db)) return { status: 409, error: "Paper job lease lost" };
    const current = await leaveIssueSnapshot(db, id, protection, employeeLookup.employeeId);
    if (current.status) return current;
    if (leaveIssueFingerprint(current) !== fingerprint) return { status: 409, error: "Leave request changed during paper generation" };
    const fresh = current.row;
    const [created] = await db.execute(`INSERT INTO documents
      (employee_id, document_type, document_name, reference_number) VALUES (?, ?, ?, ?)`,
    [fresh.employee_id, fresh.type_id, fresh.type_name, reference]);
    const documentId = created.insertId;
    const sha256 = await saveProtectedPaper(db, { employeeId: fresh.employee_id, documentId,
      fileName: `${reference}.pdf`, pdf, protection });
    await db.execute(`INSERT INTO leave_request_documents
      (leave_request_id, document_id, template_key, issued_by_user_id) VALUES (?, ?, ?, ?)`,
    [id, documentId, fresh.template_key, userId]);
    await db.execute("UPDATE leave_requests SET protected_details = ? WHERE leave_request_id = ? AND status = 'APPROVED'",
      [protection.encrypt({ ...payload, details, paperData: finalPaperData, templateKey: fresh.template_key,
        sourceTemplate: pdf.sourceTemplate, templateReviewConfirmed: templateReviewConfirmed === true },
      paperContext(fresh.employee_id, "leave-request", id)), id]);
    await appendWorkflow(db, { entityType: "LEAVE_REQUEST", entityId: id, userId, action: "ISSUED" });
    await appendAudit(db, { userId, action: "GENERATE_DOCUMENT", entityType: "LEAVE_REQUEST", entityId: id, ip,
      sessionHash,
      description: "Unsigned source-template leave paper prepared", newValues: { templateKey: fresh.template_key,
        templateVersion: pdf.sourceTemplate.templateVersion, documentId, sha256, sourceTemplate: pdf.sourceTemplate,
        templateReviewConfirmed: templateReviewConfirmed === true } });
    await notifyPaperReady(db, { employeeId: fresh.employee_id, entityType: "LEAVE_REQUEST", entityId: id, userId, ip });
    if (finalizeJob) await finalizeJob(db);
    return { status: 200, request: await getLeaveRequest(db, id, viewer, protection) };
  });
}

export async function downloadLeavePaper(pool, { id, viewer, userId, ip }, protection) {
  return inTransaction(pool, async db => {
    const own = viewer.role === "employee";
    const [rows] = await db.execute(`SELECT r.employee_id, r.status, d.employee_id AS document_employee_id,
      d.document_id, f.content, f.sha256, f.file_name, f.mime_type, f.byte_length, f.protected_content
      FROM leave_requests r JOIN leave_request_documents ld ON ld.leave_request_id = r.leave_request_id
      JOIN documents d ON d.document_id = ld.document_id JOIN document_files f ON f.document_id = d.document_id
      WHERE r.leave_request_id = ?${own ? " AND r.employee_id = ?" : ""}`, own ? [id, viewer.employeeId] : [id]);
    const row = rows[0];
    if (!row || row.status !== "APPROVED" || row.employee_id !== row.document_employee_id) return null;
    const file = readStoredPaper(row, protection, row.document_id);
    await appendAudit(db, { userId, action: "READ", entityType: "DOCUMENT", entityId: row.document_id, ip,
      description: `Leave paper downloaded for request ${id}` });
    return file;
  });
}
