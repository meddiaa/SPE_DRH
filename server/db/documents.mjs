import { createHash } from "node:crypto";
import PDFDocument from "pdfkit";
import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";

const transition = { take: { from: ["SUBMITTED"], to: "IN_REVIEW" },
  approve: { from: ["IN_REVIEW"], to: "APPROVED" },
  reject: { from: ["SUBMITTED", "IN_REVIEW"], to: "REJECTED" },
  issue: { from: ["APPROVED"], to: "ISSUED" } };
const actionLabel = { SUBMITTED: "createdAction", IN_REVIEW: "takenAction", APPROVED: "approvedAction",
  REJECTED: "rejectedAction", ISSUED: "issuedAction" };
const asIso = value => value instanceof Date ? value.toISOString() : value;
const baseQuery = `SELECT r.*, e.employee_number, e.first_name, e.last_name,
  d.name_fr AS type_name, d.kind, hp.display_name AS handler_name,
  rp.display_name AS requester_name, hd.uploaded_at AS issued_at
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

async function publicRequests(db, rows, viewer) {
  const history = await historyFor(db, rows.map(row => row.document_request_id));
  return rows.map(row => ({ id: row.document_request_id,
    employee: viewer.role === "employee" ? "self" : `employee-${row.employee_id}`,
    person: { name: `${row.first_name} ${row.last_name}`, number: row.employee_number, direction: "—" },
    type: row.document_type, status: row.status.toLowerCase() === "in_review" ? "in_progress" : row.status.toLowerCase(),
    created: asIso(row.requested_at), handler: row.handler_name || null,
    issuedAt: row.issued_at ? asIso(row.issued_at) : null,
    history: history.get(row.document_request_id) || [] }));
}

export async function listDocumentRequests(db, viewer) {
  const own = viewer.role === "employee";
  const [rows] = await db.execute(`${baseQuery}${own ? " WHERE r.employee_id = ?" : ""}
    ORDER BY r.document_request_id DESC LIMIT 500`, own ? [viewer.employeeId] : []);
  return publicRequests(db, rows, viewer);
}

export async function getDocumentRequest(db, id, viewer) {
  const own = viewer.role === "employee";
  const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ?${own ? " AND r.employee_id = ?" : ""}`,
    own ? [id, viewer.employeeId] : [id]);
  return (await publicRequests(db, rows, viewer))[0] || null;
}

export async function submitDocumentRequest(pool, { typeId, userId, employeeId, ip, viewer }) {
  return inTransaction(pool, async db => {
    const [catalog] = await db.execute("SELECT type_id FROM document_catalog_types WHERE type_id = ? AND active = TRUE", [typeId]);
    if (!catalog.length) return { status: 400, error: "Document type unavailable" };
    const [created] = await db.execute(`INSERT INTO document_requests
      (employee_id, requested_by_user_id, document_type) VALUES (?, ?, ?)`, [employeeId, userId, typeId]);
    const id = created.insertId;
    await appendWorkflow(db, { entityType: "DOCUMENT_REQUEST", entityId: id, userId, action: "SUBMITTED" });
    await appendAudit(db, { userId, action: "CREATE", entityType: "DOCUMENT_REQUEST", entityId: id, ip,
      description: `Document request submitted for type ${typeId}` });
    return { status: 201, request: await getDocumentRequest(db, id, viewer) };
  });
}

async function demoPdf({ reference, employeeName, employeeNumber, typeName }) {
  const doc = new PDFDocument({ size: "A4", margin: 56, info: { Title: "Document de démonstration", Author: "Portail DRH - démonstration" } });
  const chunks = [];
  doc.on("data", chunk => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  doc.rect(0, 0, 595, 842).fill("#ffffff");
  doc.fillColor("#174f79").fontSize(17).text("République algérienne démocratique et populaire", { align: "center" });
  doc.fontSize(13).text("Ministère des Hydrocarbures et des Mines", { align: "center" });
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

export async function changeDocumentRequest(pool, { id, action, reason, userId, ip, viewer }) {
  if (!transition[action]) return { status: 400 };
  return inTransaction(pool, async db => {
    const [rows] = await db.execute(`${baseQuery} WHERE r.document_request_id = ? FOR UPDATE`, [id]);
    const row = rows[0];
    if (!row) return { status: 404 };
    const { from, to } = transition[action];
    if (!from.includes(row.status)) return { status: 409, error: "Request state changed" };
    if (action === "reject" && (!reason || reason.length < 5 || reason.length > 500)) return { status: 400, error: "Reason required" };
    let documentId = null;
    if (action === "issue") {
      const reference = `DEM-${String(id).padStart(6, "0")}`;
      const pdf = await demoPdf({ reference, employeeName: `${row.first_name} ${row.last_name}`,
        employeeNumber: row.employee_number, typeName: row.type_name });
      if (pdf.length > 1048576) throw new Error("Generated document too large");
      const [created] = await db.execute(`INSERT INTO documents
        (employee_id, document_type, document_name, reference_number)
        VALUES (?, ?, ?, ?)`, [row.employee_id, row.document_type, row.type_name, reference]);
      documentId = created.insertId;
      await db.execute(`INSERT INTO document_files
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
      entityType: "DOCUMENT_REQUEST", entityId: id, ip, description: `Document request ${action}` });
    return { status: 200, request: await getDocumentRequest(db, id, viewer) };
  });
}

export async function downloadDocument(pool, { id, viewer, userId, ip }) {
  return inTransaction(pool, async db => {
    const own = viewer.role === "employee";
    const [rows] = await db.execute(`SELECT r.employee_id, r.status, r.issued_document_id,
      d.employee_id AS document_employee_id, f.content, f.sha256, f.file_name, f.mime_type, f.byte_length
      FROM document_requests r JOIN documents d ON d.document_id = r.issued_document_id
      JOIN document_files f ON f.document_id = d.document_id
      WHERE r.document_request_id = ?${own ? " AND r.employee_id = ?" : ""}`,
    own ? [id, viewer.employeeId] : [id]);
    const row = rows[0];
    if (!row || row.status !== "ISSUED" || row.employee_id !== row.document_employee_id) return null;
    if (row.byte_length !== row.content.length || !createHash("sha256").update(row.content).digest().equals(row.sha256))
      throw new Error("Stored document integrity check failed");
    await appendAudit(db, { userId, action: "READ", entityType: "DOCUMENT", entityId: row.issued_document_id,
      ip, description: `Document downloaded for request ${id}` });
    return { content: row.content, fileName: row.file_name, mimeType: row.mime_type };
  });
}
