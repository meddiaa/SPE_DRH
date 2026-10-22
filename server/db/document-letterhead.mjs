import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { letterheadErrors } from "../../src/shared/document-letterhead.js";
import { readMinistryLetterhead, defaultLetterheadContent, letterheadDigest } from "../lib/ministry-letterhead.mjs";
import { unzipSync, zipSync } from "fflate";
import { extractLetterheadDocx, uploadedLetterheadDigest, docxDigest } from "../lib/letterhead-upload.mjs";

// The caller owns the transaction. The shared state lock serializes publication
// with issuance's final fingerprint check and commit.
export async function readActiveLetterhead(db) {
  const [states] = await db.execute("SELECT active_revision_id FROM ministry_letterhead_state WHERE state_id = 1 LOCK IN SHARE MODE");
  if (states.length !== 1) throw new Error("Letterhead state unavailable");
  if (!states[0].active_revision_id) return null;
  const [rows] = await db.execute("SELECT * FROM ministry_letterhead_revisions WHERE revision_id = ? LOCK IN SHARE MODE", [states[0].active_revision_id]);
  const row = rows[0];
  if (!row) throw new Error("Letterhead revision unavailable");
  const content = typeof row.content === "string" ? JSON.parse(row.content) : row.content;
  if (row.uploaded_docx) {
    if (!Buffer.isBuffer(row.uploaded_docx) || !Buffer.isBuffer(row.content_sha256) ||
        !uploadedLetterheadDigest(row.uploaded_docx, row.uploaded_file_name, row.source_sha256, content).equals(row.content_sha256)) throw new Error("Letterhead integrity failure");
    return { id: Number(row.revision_id), version: Number(row.version), format: "docx", docx: row.uploaded_docx,
      fileName: row.uploaded_file_name, content, sourceSha256: row.source_sha256, contentSha256: row.content_sha256.toString("hex") };
  }
  if (letterheadErrors(content).length || !Buffer.isBuffer(row.content_sha256) ||
      !letterheadDigest(content, row.source_sha256).equals(row.content_sha256)) throw new Error("Letterhead integrity failure");
  return { id: Number(row.revision_id), version: Number(row.version), content,
    sourceSha256: row.source_sha256, contentSha256: row.content_sha256.toString("hex") };
}

export async function getSharedLetterhead(pool, actor, authorize) {
  return inTransaction(pool, async db => {
    if (!await authorize(db)) return { status: 403, error: "Forbidden" };
    const active = await readActiveLetterhead(db);
    const source = await readMinistryLetterhead(active);
    const letterhead = active?.format === "docx" ? { id: active.id, version: active.version, format: "docx",
      fileName: active.fileName, summary: active.content.summary } : active || { version: 0, content: defaultLetterheadContent(source) };
    await appendAudit(db, { ...actor, action: "READ", entityType: "MINISTRY_LETTERHEAD",
      description: "Administrator read shared document letterhead", newValues: { version: letterhead.version } });
    return { status: 200, letterhead };
  });
}

export async function getSharedLetterheadSource(pool, actor, authorize) {
  return inTransaction(pool, async db => {
    if (!await authorize(db)) return { status: 403, error: "Forbidden" };
    const active = await readActiveLetterhead(db);
    let docx = active?.docx;
    if (!docx) {
      const source = await readMinistryLetterhead(active), archive = unzipSync(source.original);
      archive["word/header1.xml"] = source.header;
      docx = Buffer.from(zipSync(archive, { level: 6 }));
    }
    await appendAudit(db, { ...actor, action: "READ", entityType: "MINISTRY_LETTERHEAD",
      description: "Administrator downloaded shared letterhead source", newValues: { version: active?.version || 0 } });
    return { status: 200, docx };
  });
}

export async function saveUploadedLetterhead(pool, { docx, fileName, expectedVersion, reason, ...actor }, authorize) {
  if (typeof fileName !== "string" || !/\.docx$/iu.test(fileName) || fileName.length > 180 || /[\\/\p{Cc}\p{Cf}]/u.test(fileName) ||
      !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || typeof reason !== "string" || reason !== reason.trim() ||
      reason.length < 5 || reason.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason)) return { status: 400, error: "INVALID_LETTERHEAD_DOCX" };
  // Extraction happens only after fresh authority, before the short publication
  // transaction; authority is checked again on the connection that commits it.
  const permitted = await inTransaction(pool, authorize);
  if (!permitted) return { status: 403, error: "Forbidden" };
  let extracted;
  try { extracted = extractLetterheadDocx(docx); }
  catch { return { status: 400, error: "INVALID_LETTERHEAD_DOCX" }; }
  const sourceSha256 = docxDigest(docx).toString("hex"), content = { format: "docx", summary: extracted.summary };
  const checksum = uploadedLetterheadDigest(extracted.docx, fileName, sourceSha256, content);
  return inTransaction(pool, async db => {
    if (!await authorize(db)) return { status: 403, error: "Forbidden" };
    await db.execute("SELECT state_id FROM ministry_letterhead_state WHERE state_id = 1 FOR UPDATE");
    const prior = await readActiveLetterhead(db);
    if ((prior?.version || 0) !== expectedVersion) return { status: 409, error: "LETTERHEAD_CHANGED" };
    const version = expectedVersion + 1;
    const [created] = await db.execute(`INSERT INTO ministry_letterhead_revisions
      (version, content, source_sha256, content_sha256, correction_reason, created_by_user_id, uploaded_docx, uploaded_file_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [version, JSON.stringify(content), sourceSha256, checksum, reason, actor.userId, extracted.docx, fileName]);
    await db.execute("UPDATE ministry_letterhead_state SET active_revision_id = ? WHERE state_id = 1", [created.insertId]);
    await appendAudit(db, { ...actor, action: prior ? "UPDATE" : "CREATE", entityType: "MINISTRY_LETTERHEAD", entityId: Number(created.insertId),
      description: "Administrator published uploaded DOCX letterhead", oldValues: prior ? { version: prior.version } : null,
      newValues: { revisionId: Number(created.insertId), version, sourceSha256, contentSha256: checksum.toString("hex"), format: "docx" } });
    return { status: 200, letterhead: { id: Number(created.insertId), version, format: "docx", fileName, summary: extracted.summary } };
  });
}

export async function saveSharedLetterhead(pool, { content, expectedVersion, reason, ...actor }, authorize) {
  const fields = letterheadErrors(content);
  if (typeof reason !== "string" || reason !== reason.trim() || reason.length < 5 || reason.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason)) fields.push("reason");
  if (fields.length || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) return { status: 400, error: "INVALID_FIELDS", fields };
  return inTransaction(pool, async db => {
    if (!await authorize(db)) return { status: 403, error: "Forbidden" };
    await db.execute("SELECT state_id FROM ministry_letterhead_state WHERE state_id = 1 FOR UPDATE");
    const prior = await readActiveLetterhead(db);
    if ((prior?.version || 0) !== expectedVersion) return { status: 409, error: "LETTERHEAD_CHANGED" };
    const source = await readMinistryLetterhead(prior?.format === "docx" ? null : prior);
    const sourceSha256 = source.metadata.letterheadSha256, checksum = letterheadDigest(content, sourceSha256);
    const version = expectedVersion + 1;
    const [created] = await db.execute(`INSERT INTO ministry_letterhead_revisions
      (version, content, source_sha256, content_sha256, correction_reason, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [version, JSON.stringify(content), sourceSha256, checksum, reason, actor.userId]);
    await db.execute("UPDATE ministry_letterhead_state SET active_revision_id = ? WHERE state_id = 1", [created.insertId]);
    await appendAudit(db, { ...actor, action: prior ? "UPDATE" : "CREATE", entityType: "MINISTRY_LETTERHEAD",
      entityId: Number(created.insertId), description: "Administrator published shared document letterhead",
      oldValues: prior ? { version: prior.version } : null,
      newValues: { revisionId: Number(created.insertId), version, contentSha256: checksum.toString("hex") } });
    return { status: 200, letterhead: { id: Number(created.insertId), version, content } };
  });
}
