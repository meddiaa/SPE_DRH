import { issuedPdfMaxBytes } from "../lib/paper-limits.mjs";
import { createHash } from "node:crypto";
import PDFDocument from "pdfkit";
import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";
import { buildMinistryPaper } from "../lib/ministry-paper.mjs";
import { buildAdminDocument } from "../lib/admin-document-template.mjs";
import { readActiveLetterhead } from "./document-letterhead.mjs";
import { documentTemplateFrom } from "./document-templates.mjs";
import { documentTemplateValues, missingTemplateIssueFields } from "./document-template-values.mjs";
import { fillDocumentText } from "../../src/shared/admin-management.js";
import { notifyPaperReady } from "./paper-notifications.mjs";
import { paperIssueFields, validatePaperValues } from "../../src/shared/ministry-papers.js";
import { lockSubmissionKey, saveSubmissionResult } from "./request-idempotency.mjs";
import { paperContext, requestFields, readPaperDetails, readPaperPayload, paperPrefill,
  validateIssueData, saveProtectedPaper, readStoredPaper, paperEmployeeIdentity } from "./paper-data.mjs";
import { paperJobsForRequests } from "./paper-job-queries.mjs";

const transition = { take: { from: ["SUBMITTED"], to: "IN_REVIEW" },
  approve: { from: ["IN_REVIEW"], to: "APPROVED" },
  reject: { from: ["SUBMITTED", "IN_REVIEW"], to: "REJECTED" },
  issue: { from: ["APPROVED"], to: "ISSUED" } };
const actionLabel = { SUBMITTED: "createdAction", IN_REVIEW: "takenAction", APPROVED: "approvedAction",
  REJECTED: "rejectedAction", ISSUED: "issuedAction", MANUAL_SIGNED: "manualSignatureRecorded" };
const asIso = value => value instanceof Date ? value.toISOString() : value;
const baseQuery = `SELECT r.*, e.employee_number, e.first_name, e.last_name,
  d.name_fr AS type_name, d.kind, d.template_key, d.template_review_required, d.request_fields,
  tv.version AS template_version, tv.language AS template_language, tv.title AS template_title,
  tv.body AS template_body, tv.content_sha256 AS template_sha256,
  hp.display_name AS handler_name,
  rp.display_name AS requester_name, hd.uploaded_at AS issued_at, hd.manual_signed_at
  FROM document_requests r
  JOIN employees e ON e.employee_id = r.employee_id
  JOIN document_catalog_types d ON d.type_id = r.document_type
  LEFT JOIN document_template_revisions tv ON tv.template_revision_id = r.template_revision_id AND tv.type_id = r.document_type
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
  const jobs = await paperJobsForRequests(db, "document", rows.map(row => Number(row.document_request_id)));
  return Promise.all(rows.map(async row => {
    const customTemplate = documentTemplateFrom(row);
    const customValues = customTemplate && viewer.role === "hr" && prefill && row.status !== "ISSUED" ?
      await documentTemplateValues(db, row, customTemplate, protection) : null;
    const preview = customValues ? fillDocumentText(customTemplate, customValues) : null;
    const issueFields = customTemplate ? customValues ? missingTemplateIssueFields(row, customTemplate, customValues) : [] : paperIssueFields(row.template_key);
    return { id: row.document_request_id,
    employee: viewer.role === "employee" ? "self" : `employee-${row.employee_id}`,
    person: { name: `${row.first_name} ${row.last_name}`, number: row.employee_number, direction: "—" },
    type: row.document_type, status: row.status.toLowerCase() === "in_review" ? "in_progress" : row.status.toLowerCase(),
    created: asIso(row.requested_at), handler: row.handler_name || null,
    issuedAt: row.issued_at ? asIso(row.issued_at) : null,
    manualSignedAt: row.manual_signed_at ? asIso(row.manual_signed_at) : null,
    templateKey: row.template_key || null, templateReviewRequired: !customTemplate && !!row.template_review_required,
    requestFields: requestFields(row), details: readPaperDetails(row, "document-request", row.document_request_id, protection),
    ...(customTemplate ? { customTemplate: true, templateRevisionId: customTemplate.id } : {}),
    ...(preview ? { templatePreview: { ...preview, language: customTemplate.language, title: customTemplate.title } } : {}),
    ...(viewer.role === "hr" ? { issueFields,
      ...(prefill ? { paperData: customTemplate ? {} : { ...await paperPrefill(db, row.employee_id, row.template_key, protection),
        ...readPaperPayload(row, "document-request", row.document_request_id, protection).paperData } } : {}) } : {}),
    ...(jobs.has(Number(row.document_request_id)) ? { generationJob: jobs.get(Number(row.document_request_id)) } : {}),
    history: history.get(row.document_request_id) || [] };
  }));
}

export async function pageDocumentRequests(db, viewer, protection, { page, pageSize, q, status }) {
  const own = viewer.role === "employee", scope = own ? "WHERE r.employee_id = ?" : "";
  const args = own ? [viewer.employeeId] : [];
  const [counts] = await db.execute(`SELECT status, COUNT(*) AS total FROM document_requests r ${scope} GROUP BY status`, args);
  const summary = Object.fromEntries(counts.map(row => [row.status === "IN_REVIEW" ? "in_progress" : row.status.toLowerCase(), Number(row.total)]));
  const clauses = own ? ["r.employee_id = ?"] : [];
  if (status) { clauses.push("r.status = ?"); args.push(status === "in_progress" ? "IN_REVIEW" : status.toUpperCase()); }
  if (q) {
    clauses.push("INSTR(LOWER(CONCAT_WS(' ', e.employee_number, e.first_name, e.last_name, d.name_fr, d.name_en, d.name_ar, CONCAT('DEM-', LPAD(r.document_request_id, 6, '0')))), LOWER(?)) > 0");
    args.push(q);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const from = baseQuery.slice(baseQuery.indexOf("\n  FROM"));
  const [[count]] = await db.execute(`SELECT COUNT(*) AS total ${from}${where}`, args);
  const [rows] = await db.execute(`${baseQuery}${where} ORDER BY r.document_request_id DESC LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize]);
  return { requests: await publicRequests(db, rows, viewer, protection), page, pageSize, total: Number(count.total),
    pageCount: Math.ceil(Number(count.total) / pageSize), summary };
}

export async function getDocumentRequest(db, id, viewer, protection) {
  const own = viewer.role === "employee";
  const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ?${own ? " AND r.employee_id = ?" : ""}`,
    own ? [id, viewer.employeeId] : [id]);
  return (await publicRequests(db, rows, viewer, protection, true))[0] || null;
}

export async function submitDocumentRequest(pool, { typeId, details = {}, idempotencyKey, userId, employeeId, ip, viewer, authorize }, protection) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    if (idempotencyKey) {
      const idem = await lockSubmissionKey(db, { userId, scope: "document-submission", key: idempotencyKey,
        payload: { typeId, details } });
      if (idem.conflict) return { status: 409, error: "Idempotency key reused with different request" };
      if (idem.entityId) return { status: 200, request: await getDocumentRequest(db, idem.entityId, viewer, protection) };
    }
    const [catalog] = await db.execute("SELECT * FROM document_catalog_types WHERE type_id = ? AND active = TRUE FOR UPDATE", [typeId]);
    if (!catalog.length) return { status: 400, error: "Document type unavailable" };
    if (!validatePaperValues(details, requestFields(catalog[0]))) return { status: 400, error: "Invalid request details" };
    if (Object.keys(details).length && !protection) return { status: 503, error: "Personnel protection unavailable" };
    const [created] = await db.execute(`INSERT INTO document_requests
      (employee_id, requested_by_user_id, document_type) VALUES (?, ?, ?)`, [employeeId, userId, typeId]);
    const id = created.insertId;
    if (catalog[0].active_template_revision_id) await db.execute(
      "UPDATE document_requests SET template_revision_id = ? WHERE document_request_id = ?",
      [catalog[0].active_template_revision_id, id]);
    if (idempotencyKey) await saveSubmissionResult(db, { userId, scope: "document-submission", key: idempotencyKey, entityId: id });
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

async function documentIssueSnapshot(db, id) {
  const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ? FOR UPDATE`, [id]);
  const row = rows[0];
  if (!row) return { status: 404 };
  if (row.status !== "APPROVED") return { status: 409, error: "Request state changed" };
  const [versions] = await db.execute(`SELECT section, version FROM employee_career_records
    WHERE employee_id = ? AND section IN ('initial', 'current', 'civil') ORDER BY section FOR UPDATE`, [row.employee_id]);
  const [employeeRows] = await db.execute(`SELECT e.recruitment_date, g.grade_name FROM employees e
    LEFT JOIN grades g ON g.grade_id = e.grade_id WHERE e.employee_id = ? FOR UPDATE`, [row.employee_id]);
  return { row, versions, employee: employeeRows[0] || {}, letterhead: await readActiveLetterhead(db) };
}

function documentIssueFingerprint(snapshot) {
  const { row, versions, employee } = snapshot;
  return JSON.stringify({ letterheadRevisionId: snapshot.letterhead?.id || null,
    letterheadSha256: snapshot.letterhead?.contentSha256 || null,
    requestId: row.document_request_id, status: row.status, employeeId: row.employee_id,
    documentType: row.document_type, protectedDetails: row.protected_details, issuedDocumentId: row.issued_document_id,
    templateKey: row.template_key, templateReviewRequired: row.template_review_required, requestFields: row.request_fields,
    templateRevisionId: row.template_revision_id, templateSha256: row.template_sha256,
    typeName: row.type_name, kind: row.kind, employeeNumber: row.employee_number, firstName: row.first_name,
    lastName: row.last_name, recruitmentDate: employee.recruitment_date, gradeName: employee.grade_name,
    careerVersions: versions.map(item => [item.section, Number(item.version)]) });
}

export async function captureDocumentIssue(db, { id, paperData = {}, templateReviewConfirmed }, protection) {
  const snapshot = await documentIssueSnapshot(db, id);
  if (snapshot.status) return snapshot;
  const { row, versions, employee } = snapshot;
  if (!protection) return { status: 503, error: "Personnel protection unavailable" };
  const customTemplate = documentTemplateFrom(row);
  let customValues = customTemplate ? await documentTemplateValues(db, row, customTemplate, protection) : null;
  if (customTemplate) {
    if (!validatePaperValues(paperData, missingTemplateIssueFields(row, customTemplate, customValues)) || templateReviewConfirmed !== undefined) return { status: 400, error: "Verify paper fields" };
    customValues = { ...customValues, ...Object.fromEntries(Object.entries(paperData).map(([key, value]) => [key,
      /^\d{4}-\d{2}-\d{2}$/u.test(value) ? value.split("-").reverse().join("/") : value])) };
  }
  if (row.template_key && !customTemplate) paperData = { ...await paperPrefill(db, row.employee_id, row.template_key, protection), ...paperData };
  if (row.template_key && !customTemplate && (!validateIssueData(row.template_key, paperData) ||
      (row.template_review_required && templateReviewConfirmed !== true))) {
    return { status: 400, error: "Verify paper fields and template review" };
  }
  if (!row.template_key && !customTemplate && (Object.keys(paperData).length || templateReviewConfirmed !== undefined)) return { status: 400 };
  const details = readPaperDetails(row, "document-request", id, protection);
  const identity = row.template_key && !customTemplate ? await paperEmployeeIdentity(db, row, row.template_key, protection) : null;
  if (customTemplate && fillDocumentText(customTemplate, customValues).missing) {
    return { status: 400, error: "Required personnel fields unavailable" };
  }
  const fingerprint = documentIssueFingerprint(snapshot);
  return { row, versions, employee, letterhead: snapshot.letterhead, fingerprint, fingerprintHash: createHash("sha256").update(fingerprint).digest("hex"),
    employeeId: Number(row.employee_id), paperData, details, identity, customTemplate, customValues };
}

async function issueDocumentRequest(pool, { id, paperData = {}, templateReviewConfirmed, userId, ip, viewer, authorize,
  expectedFingerprint, beforeCommit, finalizeJob, sessionHash }, protection, paperConverter) {
  const captured = await inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    return captureDocumentIssue(db, { id, paperData, templateReviewConfirmed }, protection);
  });
  if (captured.status) return captured;
  if (expectedFingerprint && captured.fingerprintHash !== expectedFingerprint) return { status: 409, error: "Request changed before paper generation" };
  const { row, paperData: finalPaperData, details, identity, fingerprint } = captured;
  const reference = `DEM-${String(id).padStart(6, "0")}`;
  let pdf;
  const renderOptions = { convert: paperConverter, letterheadOverride: captured.letterhead };
  try { pdf = captured.customTemplate ? await buildAdminDocument(captured.customTemplate, captured.customValues, renderOptions) :
    row.template_key ? await buildMinistryPaper({ ...finalPaperData, grade: finalPaperData.rank,
    templateKey: row.template_key, reference, ...identity, employeeNumber: row.employee_number,
    issuedAt: new Date().toISOString(), details }, renderOptions) :
    await demoPdf({ reference, employeeName: `${row.first_name} ${row.last_name}`,
      employeeNumber: row.employee_number, typeName: row.type_name }); }
  catch (error) {
    if (["ERR_MINISTRY_TEMPLATE_FIELDS", "ERR_MINISTRY_TEMPLATE_PROVISIONAL", "ERR_ADMIN_TEMPLATE_MISSING_FIELDS"].includes(error.code)) return { status: 400, error: "Verify source template fields and duration" };
    if (error.code?.startsWith("WORD_PDF_")) return { status: 503, error: "Paper conversion unavailable" };
    throw error;
  }
  if (pdf.length > issuedPdfMaxBytes) throw new Error("Generated document too large");
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const current = await documentIssueSnapshot(db, id);
    if (current.status) return current;
    if (current.row.status !== "APPROVED" || documentIssueFingerprint(current) !== fingerprint) {
      return { status: 409, error: "Request changed during paper generation" };
    }
    if (beforeCommit && !await beforeCommit(db)) return { status: 409, error: "Paper job lease lost" };
    const fresh = current.row;
    const sourceTemplate = pdf.sourceTemplate || null;
    const [created] = await db.execute(`INSERT INTO documents
      (employee_id, document_type, document_name, reference_number) VALUES (?, ?, ?, ?)`,
    [fresh.employee_id, fresh.document_type, fresh.type_name, reference]);
    const documentId = created.insertId;
    const issuedHash = await saveProtectedPaper(db, { employeeId: fresh.employee_id, documentId,
      fileName: fresh.template_key || fresh.template_revision_id ? `${reference}.pdf` : `${reference}-DEMO.pdf`, pdf, protection });
    if (fresh.template_key || fresh.template_revision_id) {
      await db.execute("UPDATE document_requests SET protected_details = ? WHERE document_request_id = ?",
        [protection.encrypt({ details, paperData: finalPaperData, templateKey: fresh.template_key, sourceTemplate,
          templateReviewConfirmed: templateReviewConfirmed === true }, paperContext(fresh.employee_id, "document-request", id)), id]);
    }
    if (fresh.kind === "attestation") await db.execute(`INSERT INTO attestations
      (employee_id, attestation_type, reference_number, issue_date, document_id, status)
      VALUES (?, 'OTHER', ?, UTC_DATE(), ?, 'GENERATED')`, [fresh.employee_id, reference, documentId]);
    await db.execute(`UPDATE document_requests SET status = 'ISSUED', handled_by_user_id = ?, issued_document_id = ?
      WHERE document_request_id = ? AND status = 'APPROVED'`, [userId, documentId, id]);
    await appendWorkflow(db, { entityType: "DOCUMENT_REQUEST", entityId: id, userId, action: "ISSUED" });
    await appendAudit(db, { userId, action: "GENERATE_DOCUMENT", entityType: "DOCUMENT_REQUEST", entityId: id, ip,
      sessionHash,
      description: "Document request issue", newValues: { documentId, sha256: issuedHash,
        ...(sourceTemplate ? { templateKey: fresh.template_key, templateVersion: sourceTemplate.templateVersion,
          sourceTemplate, templateReviewConfirmed: templateReviewConfirmed === true } : {}) } });
    await notifyPaperReady(db, { employeeId: fresh.employee_id, entityType: "DOCUMENT_REQUEST", entityId: id, userId, ip });
    if (finalizeJob) await finalizeJob(db);
    return { status: 200, request: await getDocumentRequest(db, id, viewer, protection) };
  });
}

export async function changeDocumentRequest(pool, { id, action, reason, paperData = {}, templateReviewConfirmed,
  userId, ip, viewer, authorize, expectedFingerprint, beforeCommit, finalizeJob, sessionHash }, protection, paperConverter) {
  if (!transition[action]) return { status: 400 };
  if (action === "issue") return issueDocumentRequest(pool, { id, paperData, templateReviewConfirmed, userId, ip, viewer, authorize,
    expectedFingerprint, beforeCommit, finalizeJob, sessionHash }, protection, paperConverter);
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ? FOR UPDATE`, [id]);
    const row = rows[0];
    if (!row) return { status: 404 };
    const { from, to } = transition[action];
    if (!from.includes(row.status)) return { status: 409, error: "Request state changed" };
    if (action === "reject" && (!reason || reason.length < 5 || reason.length > 500)) return { status: 400, error: "Reason required" };
    await db.execute(`UPDATE document_requests SET status = ?, handled_by_user_id = ?
      WHERE document_request_id = ?`, [to, userId, id]);
    await appendWorkflow(db, { entityType: "DOCUMENT_REQUEST", entityId: id, userId,
      action: to, comments: action === "reject" ? reason : null });
    await appendAudit(db, { userId, action: action === "approve" ? "APPROVE" : action === "reject" ? "REJECT" : "UPDATE",
      entityType: "DOCUMENT_REQUEST", entityId: id, ip, description: `Document request ${action}` });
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
