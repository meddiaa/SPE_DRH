import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";
import { getLeaveRequest } from "./leave-requests.mjs";
import { buildMinistryPaper } from "../lib/ministry-paper.mjs";
import { notifyPaperReady } from "./paper-notifications.mjs";
import { paperContext, readPaperPayload, validateIssueData, saveProtectedPaper, readStoredPaper, paperEmployeeIdentity, paperPrefill } from "./paper-data.mjs";

export async function issueLeavePaper(pool, { id, paperData = {}, templateReviewConfirmed, userId, ip, viewer }, protection, paperConverter) {
  return inTransaction(pool, async db => {
    const [rows] = await db.execute(`SELECT r.*, e.first_name, e.last_name, e.employee_number,
      c.type_id, c.template_key, c.template_review_required, c.balance_type_id, l.name AS type_name
      FROM leave_requests r JOIN employees e ON e.employee_id = r.employee_id
      JOIN leave_type_catalog c ON c.leave_type_id = r.leave_type_id
      JOIN leave_types l ON l.leave_type_id = r.leave_type_id
      WHERE r.leave_request_id = ? FOR UPDATE`, [id]);
    const row = rows[0];
    if (!row) return { status: 404 };
    if (row.status !== "APPROVED") return { status: 409, error: "Leave must be approved before issuance" };
    const [existing] = await db.execute("SELECT document_id FROM leave_request_documents WHERE leave_request_id = ?", [id]);
    if (existing.length) return { status: 409, error: "Paper already issued" };
    if (!row.template_key) return { status: 400, error: "Leave template unavailable" };
    if (!protection) return { status: 503, error: "Personnel protection unavailable" };
    paperData = { ...await paperPrefill(db, row.employee_id, row.template_key, protection), ...paperData };
    if (!validateIssueData(row.template_key, paperData) || (row.template_review_required && templateReviewConfirmed !== true)) {
      return { status: 400, error: "Verify paper fields and template review" };
    }
    const payload = readPaperPayload(row, "leave-request", id, protection);
    const details = payload.details || {};
    const request = await getLeaveRequest(db, id, viewer, protection);
    const remainingBalance = request.requiresBalance ? request.charges.reduce((sum, charge) => sum + (charge.availableDays ?? 0), 0) : undefined;
    const reference = `CONGE-${String(id).padStart(6, "0")}`;
    let pdf;
    try { pdf = await buildMinistryPaper({ ...paperData, grade: paperData.rank, templateKey: row.template_key, reference,
      ...await paperEmployeeIdentity(db, row, row.template_key, protection), employeeNumber: row.employee_number,
      startDate: request.startDate, endDate: request.endDate, days: request.days, remainingBalance,
      issuedAt: new Date().toISOString(), details }, { convert: paperConverter }); }
    catch (error) {
      if (["ERR_MINISTRY_TEMPLATE_FIELDS", "ERR_MINISTRY_TEMPLATE_PROVISIONAL"].includes(error.code)) return { status: 400, error: "Verify source template fields and duration" };
      if (error.code?.startsWith("WORD_PDF_")) return { status: 503, error: "Paper conversion unavailable" };
      throw error;
    }
    const [created] = await db.execute(`INSERT INTO documents
      (employee_id, document_type, document_name, reference_number) VALUES (?, ?, ?, ?)`,
    [row.employee_id, row.type_id, row.type_name, reference]);
    const documentId = created.insertId;
    const sha256 = await saveProtectedPaper(db, { employeeId: row.employee_id, documentId,
      fileName: `${reference}.pdf`, pdf, protection });
    await db.execute(`INSERT INTO leave_request_documents
      (leave_request_id, document_id, template_key, issued_by_user_id) VALUES (?, ?, ?, ?)`,
    [id, documentId, row.template_key, userId]);
    await db.execute("UPDATE leave_requests SET protected_details = ? WHERE leave_request_id = ?",
      [protection.encrypt({ ...payload, details, paperData, templateKey: row.template_key, sourceTemplate: pdf.sourceTemplate, templateReviewConfirmed: templateReviewConfirmed === true },
        paperContext(row.employee_id, "leave-request", id)), id]);
    await appendWorkflow(db, { entityType: "LEAVE_REQUEST", entityId: id, userId, action: "ISSUED" });
    await appendAudit(db, { userId, action: "GENERATE_DOCUMENT", entityType: "LEAVE_REQUEST", entityId: id, ip,
      description: "Unsigned source-template leave paper prepared", newValues: { templateKey: row.template_key,
        templateVersion: pdf.sourceTemplate.templateVersion, documentId, sha256, sourceTemplate: pdf.sourceTemplate, templateReviewConfirmed: templateReviewConfirmed === true } });
    await notifyPaperReady(db, { employeeId: row.employee_id, entityType: "LEAVE_REQUEST", entityId: id, userId, ip });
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
