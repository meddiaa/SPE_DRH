import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";

// This records RH's declaration of a physical signature and stamp. It never
// applies a digital signature or alters the immutable prepared PDF.
export async function recordManualSignature(pool, { entityType, id, userId, ip, authorize }) {
  const leave = entityType === "LEAVE_REQUEST";
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [rows] = await db.execute(leave ? `SELECT d.document_id, d.manual_signed_at
      FROM leave_requests r JOIN leave_request_documents ld ON ld.leave_request_id = r.leave_request_id
      JOIN documents d ON d.document_id = ld.document_id
      WHERE r.leave_request_id = ? AND r.status = 'APPROVED' AND d.employee_id = r.employee_id FOR UPDATE` :
      `SELECT d.document_id, d.manual_signed_at FROM document_requests r
      JOIN documents d ON d.document_id = r.issued_document_id
      WHERE r.document_request_id = ? AND r.status = 'ISSUED' AND d.employee_id = r.employee_id FOR UPDATE`, [id]);
    if (!rows.length) return { status: 404 };
    if (rows[0].manual_signed_at) return { status: 409 };
    const documentId = rows[0].document_id;
    await db.execute(`UPDATE documents SET manual_signed_at = UTC_TIMESTAMP(3), manual_signed_by_user_id = ?
      WHERE document_id = ?`, [userId, documentId]);
    await appendWorkflow(db, { entityType, entityId: id, userId, action: "MANUAL_SIGNED" });
    await appendAudit(db, { userId, ip, action: "UPDATE", entityType, entityId: id,
      description: "RH declared the printed paper physically signed and stamped by DRH",
      newValues: { documentId, signatureMethod: "MANUAL", drhStampConfirmed: true } });
    return { status: 200 };
  });
}
