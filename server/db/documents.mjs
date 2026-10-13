import { createHash } from "node:crypto";
import PDFDocument from "pdfkit";
import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";
import { buildMinistryPaper } from "../lib/ministry-paper.mjs";
import { notifyPaperReady } from "./paper-notifications.mjs";
import { paperIssueFields, validatePaperValues } from "../../src/shared/ministry-papers.js";
import { paperContext, requestFields, readPaperDetails, readPaperPayload, paperPrefill,
  validateIssueData, saveProtectedPaper, readStoredPaper, paperEmployeeIdentity } from "./paper-data.mjs";

const transition = { take: { from: ["SUBMITTED"], to: "IN_REVIEW" },
  approve: { from: ["IN_REVIEW"], to: "APPROVED" },
  reject: { from: ["SUBMITTED", "IN_REVIEW"], to: "REJECTED" },
  issue: { from: ["APPROVED"], to: "ISSUED" } };
const actionLabel = { SUBMITTED: "createdAction", IN_REVIEW: "takenAction", APPROVED: "approvedAction",
  REJECTED: "rejectedAction", ISSUED: "issuedAction", MANUAL_SIGNED: "manualSignatureRecorded" };
const asIso = value => value instanceof Date ? value.toISOString() : value;
const baseQuery = `SELECT r.*, e.employee_number, e.first_name, e.last_name,
  d.name_fr AS type_name, d.kind, d.template_key, d.template_review_required, d.request_fields,
  hp.display_name AS handler_name,
  rp.display_name AS requester_name, hd.uploaded_at AS issued_at, hd.manual_signed_at
  FROM document_requests r
  JOIN employees e ON e.employee_id = r.employee_id
  JOIN document_catalog_types d ON d.type_id = r.document_type
  LEFT JOIN user_profiles hp ON hp.user_id = r.handled_by_user_id
  LEFT JOIN user_profiles rp ON rp.user_id = r.requested_by_user_id
  LEFT JOIN documents hd ON hd.document_id = r.issued_document_id`;

async function historyFor(db, ids) {
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => "?").join(",");
  const [rows] = await db.execute(`SELECT w.entity_id, w.action, w.comments, w.action_date,
    COALESCE(p.display_name, u.username) AS actor FROM workflow_actions w
    JOIN users u ON u.user_id = w.user_id LEFT JOIN user_profiles p ON p.user_id = u.user_id
    WHERE w.entity_type = 'DOCUMENT_REQUEST' AND w.entity_id IN (${placeholders})
    ORDER BY w.workflow_action_id`, ids);
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row.entity_id)) result.set(row.entity_id, []);
    result.get(row.entity_id).push({ action: actionLabel[row.action], date: asIso(row.action_date),
      actor: row.actor, ...(row.comments ? { reason: row.comments } : {}) });
  }
  return result;
}

async function publicRequests(db, rows, viewer, protection, prefill = false) {
  const history = await historyFor(db, rows.map(row => row.document_request_id));
  return Promise.all(rows.map(async row => ({ id: row.document_request_id,
    employee: viewer.role === "employee" ? "self" : `employee-${row.employee_id}`,
    person: { name: `${row.first_name} ${row.last_name}`, number: row.employee_number, direction: "—" },
    type: row.document_type, status: row.status.toLowerCase() === "in_review" ? "in_progress" : row.status.toLowerCase(),
    created: asIso(row.requested_at), handler: row.handler_name || null,
    issuedAt: row.issued_at ? asIso(row.issued_at) : null,
    manualSignedAt: row.manual_signed_at ? asIso(row.manual_signed_at) : null,
    templateKey: row.template_key || null, templateReviewRequired: !!row.template_review_required,
    requestFields: requestFields(row), details: readPaperDetails(row, "document-request", row.document_request_id, protection),
    ...(viewer.role === "hr" ? { issueFields: paperIssueFields(row.template_key),
      ...(prefill ? { paperData: { ...await paperPrefill(db, row.employee_id, row.template_key, protection),
        ...readPaperPayload(row, "document-request", row.document_request_id, protection).paperData } } : {}) } : {}),
    history: history.get(row.document_request_id) || [] })));
}

export async function listDocumentRequests(db, viewer, protection) {
  const own = viewer.role === "employee";
  const [rows] = await db.execute(`${baseQuery}${own ? " WHERE r.employee_id = ?" : ""}
    ORDER BY r.document_request_id DESC LIMIT 500`, own ? [viewer.employeeId] : []);
  return publicRequests(db, rows, viewer, protection);
}

export async function getDocumentRequest(db, id, viewer, protection) {
  const own = viewer.role === "employee";
  const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ?${own ? " AND r.employee_id = ?" : ""}`,
    own ? [id, viewer.employeeId] : [id]);
  return (await publicRequests(db, rows, viewer, protection, true))[0] || null;
}

export async function submitDocumentRequest(pool, { typeId, details = {}, userId, employeeId, ip, viewer }, protection) {
  return inTransaction(pool, async db => {
    const [catalog] = await db.execute("SELECT * FROM document_catalog_types WHERE type_id = ? AND active = TRUE FOR UPDATE", [typeId]);
    if (!catalog.length) return { status: 400, error: "Document type unavailable" };
    if (!validatePaperValues(details, requestFields(catalog[0]))) return { status: 400, error: "Invalid request details" };
    if (Object.keys(details).length && !protection) return { status: 503, error: "Personnel protection unavailable" };
    const [created] = await db.execute(`INSERT INTO document_requests
      (employee_id, requested_by_user_id, document_type) VALUES (?, ?, ?)`, [employeeId, userId, typeId]);
    const id = created.insertId;
    if (Object.keys(details).length) await db.execute("UPDATE document_requests SET protected_details = ? WHERE document_request_id = ?",
      [protection.encrypt({ details }, paperContext(employeeId, "document-request", id)), id]);
    await appendWorkflow(db, { entityType: "DOCUMENT_REQUEST", entityId: id, userId, action: "SUBMITTED" });
    await appendAudit(db, { userId, action: "CREATE", entityType: "DOCUMENT_REQUEST", entityId: id, ip,
      description: `Document request submitted for type ${typeId}` });
    return { status: 201, request: await getDocumentRequest(db, id, viewer, protection) };
  });
}

async function demoPdf({ reference, employeeName, employeeNumber, typeName }) {
  const doc = new PDFDocument({ size: "A4", margin: 56, info: { Title: "Document de démonstration", Author: "Portail DRH - démonstration" } });
  const chunks = [];
  doc.on("data", chunk => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  doc.rect(0, 0, 595, 842).fill("#ffffff");
  doc.fillColor("#174f79").fontSize(17).text("République algérienne démocratique et populaire", { align: "center" });
  doc.fontSize(13).text("Ministère des Hydrocarbures", { align: "center" });
  doc.moveDown(3).fillColor("#ab2020").fontSize(20).text("DOCUMENT DE DÉMONSTRATION", { align: "center" });
  doc.fontSize(14).text("SANS VALEUR OFFICIELLE", { align: "center" });
  doc.moveDown(3).fillColor("#222222").fontSize(13);
  doc.text(`Référence : ${reference}`);
  doc.moveDown().text(`Type : ${typeName}`);
  doc.moveDown().text(`Employé : ${employeeName}`);
  doc.moveDown().text(`Matricule : ${employeeNumber}`);
  doc.moveDown(3).fontSize(11).fillColor("#555555").text("Ce PDF illustre le parcours de délivrance et de téléchargement. Il ne constitue pas un document administratif officiel et ne comporte aucune signature valide.");
  doc.end();
  return finished;
}

export async function changeDocumentRequest(pool, { id, action, reason, paperData = {}, templateReviewConfirmed,
  userId, ip, viewer }, protection, paperConverter) {
  if (!transition[action]) return { status: 400 };
  return inTransaction(pool, async db => {
    const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ? FOR UPDATE`, [id]);
    const row = rows[0];
    if (!row) return { status: 404 };
    const { from, to } = transition[action];
    if (!from.includes(row.status)) return { status: 409, error: "Request state changed" };
    if (action === "reject" && (!reason || reason.length < 5 || reason.length > 500)) return { status: 400, error: "Reason required" };
    let documentId = null;
    let issuedHash = null;
    let sourceTemplate = null;
    if (action === "issue") {
      if (row.template_key && !protection) return { status: 503, error: "Personnel protection unavailable" };
      if (row.template_key) paperData = { ...await paperPrefill(db, row.employee_id, row.template_key, protection), ...paperData };
      if (row.template_key && (!validateIssueData(row.template_key, paperData) ||
          (row.template_review_required && templateReviewConfirmed !== true))) {
        return { status: 400, error: "Verify paper fields and template review" };
      }
      if (!row.template_key && (Object.keys(paperData).length || templateReviewConfirmed !== undefined)) return { status: 400 };
      const reference = `DEM-${String(id).padStart(6, "0")}`;
      const details = readPaperDetails(row, "document-request", id, protection);
      let pdf;
      try { pdf = row.template_key ? await buildMinistryPaper({ ...paperData, grade: paperData.rank,
        templateKey: row.template_key, reference, ...await paperEmployeeIdentity(db, row, row.template_key, protection),
        employeeNumber: row.employee_number, issuedAt: new Date().toISOString(), details }, { convert: paperConverter }) :
        await demoPdf({ reference, employeeName: `${row.first_name} ${row.last_name}`,
          employeeNumber: row.employee_number, typeName: row.type_name }); }
      catch (error) {
        if (["ERR_MINISTRY_TEMPLATE_FIELDS", "ERR_MINISTRY_TEMPLATE_PROVISIONAL"].includes(error.code)) return { status: 400, error: "Verify source template fields and duration" };
        if (error.code?.startsWith("WORD_PDF_")) return { status: 503, error: "Paper conversion unavailable" };
        throw error;
      }
      sourceTemplate = pdf.sourceTemplate || null;
      if (pdf.length > 1048576) throw new Error("Generated document too large");
      const [created] = await db.execute(`INSERT INTO documents
        (employee_id, document_type, document_name, reference_number)
        VALUES (?, ?, ?, ?)`, [row.employee_id, row.document_type, row.type_name, reference]);
      documentId = created.insertId;
      if (row.template_key) {
        issuedHash = await saveProtectedPaper(db, { employeeId: row.employee_id, documentId,
          fileName: `${reference}.pdf`, pdf, protection });
        await db.execute("UPDATE document_requests SET protected_details = ? WHERE document_request_id = ?",
          [protection.encrypt({ details, paperData, templateKey: row.template_key, sourceTemplate, templateReviewConfirmed: templateReviewConfirmed === true },
            paperContext(row.employee_id, "document-request", id)), id]);
      } else await db.execute(`INSERT INTO document_files
        (document_id, mime_type, file_name, byte_length, sha256, content) VALUES (?, ?, ?, ?, ?, ?)`,
      [documentId, "application/pdf", `${reference}-DEMO.pdf`, pdf.length, createHash("sha256").update(pdf).digest(), pdf]);
      if (row.kind === "attestation") {
        await db.execute(`INSERT INTO attestations
          (employee_id, attestation_type, reference_number, issue_date, document_id, status)
          VALUES (?, 'OTHER', ?, UTC_DATE(), ?, 'GENERATED')`, [row.employee_id, reference, documentId]);
      }
    }
    await db.execute(`UPDATE document_requests SET status = ?, handled_by_user_id = ?,
      issued_document_id = COALESCE(?, issued_document_id) WHERE document_request_id = ?`, [to, userId, documentId, id]);
    await appendWorkflow(db, { entityType: "DOCUMENT_REQUEST", entityId: id, userId,
      action: to, comments: action === "reject" ? reason : null });
    await appendAudit(db, { userId, action: action === "approve" ? "APPROVE" : action === "reject" ? "REJECT" : action === "issue" ? "GENERATE_DOCUMENT" : "UPDATE",
      entityType: "DOCUMENT_REQUEST", entityId: id, ip, description: `Document request ${action}`,
      ...(issuedHash ? { newValues: { templateKey: row.template_key, templateVersion: sourceTemplate.templateVersion, documentId,
        sha256: issuedHash, sourceTemplate, templateReviewConfirmed: templateReviewConfirmed === true } } : {}) });
    if (action === "issue") await notifyPaperReady(db, { employeeId: row.employee_id,
      entityType: "DOCUMENT_REQUEST", entityId: id, userId, ip });
    return { status: 200, request: await getDocumentRequest(db, id, viewer, protection) };
  });
}

export async function downloadDocument(pool, { id, viewer, userId, ip }, protection) {
  return inTransaction(pool, async db => {
    const own = viewer.role === "employee";
    const [rows] = await db.execute(`SELECT r.employee_id, r.status, r.issued_document_id,
      d.employee_id AS document_employee_id, f.content, f.sha256, f.file_name, f.mime_type, f.byte_length, f.protected_content
      FROM document_requests r JOIN documents d ON d.document_id = r.issued_document_id
      JOIN document_files f ON f.document_id = d.document_id
      WHERE r.document_request_id = ?${own ? " AND r.employee_id = ?" : ""}`,
    own ? [id, viewer.employeeId] : [id]);
    const row = rows[0];
    if (!row || row.status !== "ISSUED" || row.employee_id !== row.document_employee_id) return null;
    const file = readStoredPaper(row, protection, row.issued_document_id);
    await appendAudit(db, { userId, action: "READ", entityType: "DOCUMENT", entityId: row.issued_document_id,
      ip, description: `Document downloaded for request ${id}` });
    return file;
  });
}
