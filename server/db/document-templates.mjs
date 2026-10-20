import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { templateInputErrors } from "../../src/shared/admin-management.js";
import { originalTextTemplate, templateDigest } from "../lib/admin-document-template.mjs";

export function documentTemplateFrom(row) {
  if (!row?.template_revision_id) return null;
  const template = { id: Number(row.template_revision_id), version: Number(row.template_version ?? row.version),
    language: row.template_language ?? row.language, title: row.template_title ?? row.title, body: row.template_body ?? row.body };
  const storedHash = row.template_sha256 ?? row.content_sha256;
  if (templateInputErrors(template).length || !Buffer.isBuffer(storedHash) || !templateDigest(template).equals(storedHash)) {
    throw new Error("Stored document template failed integrity verification");
  }
  return template;
}

export async function getDocumentTemplate(pool, { id, userId, ip }) {
  return inTransaction(pool, async db => {
    const [types] = await db.execute("SELECT * FROM document_catalog_types WHERE type_id = ?", [id]);
    const type = types[0];
    if (!type) return { status: 404, error: "Not found" };
    const [rows] = type.active_template_revision_id ? await db.execute(
      "SELECT * FROM document_template_revisions WHERE template_revision_id = ? AND type_id = ?", [type.active_template_revision_id, id]) : [[]];
    const template = rows.length ? documentTemplateFrom(rows[0]) : { ...await originalTextTemplate(type), version: 0 };
    await appendAudit(db, { userId, ip, action: "READ", entityType: "DOCUMENT_TEMPLATE",
      description: "Administrator read document template", newValues: { typeId: id, version: template.version } });
    return { status: 200, template };
  });
}

// The caller owns the transaction (also used during atomic catalog creation).
export async function insertDocumentTemplate(db, { id, template, expectedVersion, reason, userId, ip }) {
  const fields = templateInputErrors(template);
  if (fields.length || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 ||
      typeof reason !== "string" || reason.trim() !== reason || reason.length < 5 || reason.length > 500 ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason)) return { status: 400, error: "INVALID_FIELDS", fields };
  const [types] = await db.execute("SELECT active, active_template_revision_id FROM document_catalog_types WHERE type_id = ? FOR UPDATE", [id]);
  if (!types.length) return { status: 404, error: "Not found" };
  if (!types[0].active) return { status: 409, error: "TYPE_RETIRED" };
  const [versions] = types[0].active_template_revision_id ? await db.execute(
    "SELECT version FROM document_template_revisions WHERE template_revision_id = ? AND type_id = ?", [types[0].active_template_revision_id, id]) : [[]];
  const priorVersion = Number(versions[0]?.version) || 0;
  if (priorVersion !== expectedVersion) return { status: 409, error: "TEMPLATE_CHANGED" };
  const version = priorVersion + 1;
  const sha256 = templateDigest(template);
  const [created] = await db.execute(`INSERT INTO document_template_revisions
    (type_id, version, language, title, body, content_sha256, correction_reason, created_by_user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, version, template.language, template.title, template.body, sha256, reason, userId]);
  await db.execute("UPDATE document_catalog_types SET active_template_revision_id = ? WHERE type_id = ?", [created.insertId, id]);
  await appendAudit(db, { userId, ip, action: priorVersion ? "UPDATE" : "CREATE", entityType: "DOCUMENT_TEMPLATE",
    entityId: Number(created.insertId),
    description: "Administrator published a document template revision", newValues: { typeId: id,
      revisionId: Number(created.insertId), version, contentSha256: sha256.toString("hex") },
    oldValues: priorVersion ? { version: priorVersion } : null });
  return { status: 200, template: { ...template, id: Number(created.insertId), version } };
}

export async function saveDocumentTemplate(pool, input, authorize) {
  return inTransaction(pool, async db => {
    if (!await authorize(db)) return { status: 403, error: "Forbidden" };
    return insertDocumentTemplate(db, input);
  });
}
