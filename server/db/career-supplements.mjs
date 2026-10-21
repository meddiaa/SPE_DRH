import { inTransaction } from "./mysql.mjs";
import { createHash } from "node:crypto";
import { appendAudit } from "./audit.mjs";
import * as supplementSchema from "../../src/shared/career-supplements.js";

const kinds = new Set(supplementSchema.careerSupplementKinds || []);
const positive = value => Number.isSafeInteger(value) && value > 0;
const duplicate = () => ({ status: 409, error: "CAREER_SUPPLEMENT_DUPLICATE" });
const civilConflict = () => ({ status: 409, error: "CAREER_SUPPLEMENT_CIVIL_VERSION_CONFLICT" });
const entryConflict = () => ({ status: 409, error: "CAREER_SUPPLEMENT_ENTRY_VERSION_CONFLICT" });
const referenceConflict = () => ({ status: 409, error: "CAREER_SUPPLEMENT_REFERENCE_CONFLICT" });
const iso = value => value instanceof Date ? value.toISOString() : value;
const safeDate = value => value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : null;
const contextFor = (employeeId, kind, recordId, version, purpose = "payload") =>
  ({ employeeId: Number(employeeId), section: "career-supplement", kind, recordId: Number(recordId), version: Number(version), purpose });

function parseJson(value) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { throw new Error("Career supplement reference data is invalid"); }
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

function publicReferences(row) {
  return { id: Number(row.id), version: Number(row.version), sourceSha256: row.source_sha256,
    data: parseJson(row.options_json) };
}

async function referenceSnapshot(db, id = null) {
  const query = id === null
    ? `SELECT s.id, s.version, s.source_sha256, s.options_json
      FROM active_career_supplement_reference_snapshot a
      JOIN career_supplement_reference_snapshots s ON s.id = a.snapshot_id WHERE a.singleton_id = 1`
    : `SELECT id, version, source_sha256, options_json FROM career_supplement_reference_snapshots WHERE id = ?`;
  const [rows] = id === null ? await db.execute(query) : await db.execute(query, [id]);
  return rows[0] || null;
}

async function civilEmployee(db, employeeId, protection, lock = false) {
  const [employees] = await db.execute(`SELECT employee_id, employee_number, internal_code FROM employees
    WHERE employee_id = ?${lock ? " FOR UPDATE" : ""}`, [employeeId]);
  if (!employees.length) return null;
  const [records] = await db.execute(`SELECT version, encrypted_payload FROM employee_career_records
    WHERE employee_id = ? AND section = 'civil'${lock ? " FOR UPDATE" : ""}`, [employeeId]);
  if (!records.length) return null;
  const row = employees[0];
  const civilVersion = Number(records[0].version);
  const data = protection.decrypt(records[0].encrypted_payload, { employeeId, section: "civil", version: civilVersion });
  return { civilVersion, employee: { id: Number(employeeId), employeeNumber: row.employee_number, internalCode: row.internal_code,
    firstName: data.firstNameLatin, lastName: data.familyNameLatin, firstNameAr: data.firstNameAr,
    familyNameAr: data.familyNameAr, birthDate: data.birthDate } };
}

function publicEntry(row, protection, employeeId, kind) {
  const id = Number(row.id ?? row.entry_id);
  return { id, kind, version: Number(row.version),
    data: protection.decrypt(row.encrypted_payload, contextFor(employeeId, kind, id, row.version)),
    referenceVersionId: Number(row.reference_version_id), civilVersion: Number(row.civil_version),
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at ?? row.created_at),
    updatedBy: Number(row.updated_by_user_id ?? row.actor_user_id) };
}

function eventFingerprint(protection, employeeId, kind, data) {
  const fields = supplementSchema.supplementFields(kind).filter(field => !field.calculated && !field.readonly).map(field => field.name);
  const digest = createHash("sha256").update(JSON.stringify([employeeId, kind, fields.map(name => [name, data[name] ?? ""])]))
    .digest("hex");
  return protection.blindIndex(digest, "career-supplement");
}

async function referenceBundle(db, rows) {
  const activeRow = await referenceSnapshot(db);
  if (!activeRow) return null;
  const snapshots = new Map([[Number(activeRow.id), publicReferences(activeRow)]]);
  for (const row of rows) {
    const id = Number(row.reference_version_id);
    if (!snapshots.has(id)) {
      const snapshot = await referenceSnapshot(db, id);
      if (!snapshot) return null;
      snapshots.set(id, publicReferences(snapshot));
    }
  }
  return { active: snapshots.get(Number(activeRow.id)), snapshots: [...snapshots.values()] };
}

export async function getCareerSupplementReferences(pool, { userId, ip }, protection) {
  return inTransaction(pool, async db => {
    const row = await referenceSnapshot(db);
    if (!row) return { status: 503, error: "Career supplement references unavailable" };
    const references = publicReferences(row);
    await appendAudit(db, { userId, ip, action: "READ", entityType: "CAREER_SUPPLEMENT_REFERENCES",
      description: "RH career supplement reference lists read",
      newValues: { referenceVersionId: references.id, workbookSha256: supplementSchema.careerSupplementsWorkbook.sha256 } });
    return { status: 200, referenceVersionId: references.id, references: references.data,
      referenceVersion: references.version, workbook: supplementSchema.careerSupplementsWorkbook };
  });
}

export async function ensureInitialCareerSupplementReferences(pool) {
  const sourceSha256 = supplementSchema.careerSupplementsWorkbook?.sha256;
  const sourceData = supplementSchema.careerSupplementReferenceData;
  if (!/^[a-f0-9]{64}$/u.test(sourceSha256 || "") || !sourceData || typeof sourceData !== "object" || Array.isArray(sourceData)) {
    throw new Error("Bundled career supplement references are invalid");
  }
  const optionsJson = JSON.stringify(sourceData);
  for (let attempt = 0; ; attempt++) {
    try {
      return await inTransaction(pool, async db => {
        const [activeRows] = await db.execute(`SELECT s.id, s.version, s.source_sha256, s.options_json
          FROM active_career_supplement_reference_snapshot a
          JOIN career_supplement_reference_snapshots s ON s.id = a.snapshot_id WHERE a.singleton_id = 1 FOR UPDATE`);
        const active = activeRows[0];
        if (active?.source_sha256 === sourceSha256) {
          if (stableJson(parseJson(active.options_json)) !== stableJson(sourceData)) throw new Error("Career supplement reference source hash mismatch");
          return publicReferences(active);
        }
        if (active) throw new Error("Career supplement reference update requires approval");
        const [versions] = await db.execute("SELECT COALESCE(MAX(version), 0) AS version FROM career_supplement_reference_snapshots");
        if (Number(versions[0].version) !== 0) throw new Error("Career supplement reference activation requires approval");
        const [created] = await db.execute(`INSERT INTO career_supplement_reference_snapshots
          (version, source_sha256, options_json) VALUES (1, ?, ?)`, [sourceSha256, optionsJson]);
        const row = { id: Number(created.insertId), version: 1, source_sha256: sourceSha256, options_json: optionsJson };
        await db.execute(`INSERT INTO active_career_supplement_reference_snapshot (singleton_id, snapshot_id) VALUES (1, ?)
          ON DUPLICATE KEY UPDATE snapshot_id = VALUES(snapshot_id)`, [row.id]);
        await appendAudit(db, { action: "CREATE", entityType: "CAREER_SUPPLEMENT_REFERENCES", entityId: row.id,
          description: "System published workbook career supplement references",
          newValues: { referenceVersionId: Number(row.id), version: Number(row.version), workbookSha256: sourceSha256,
            optionLists: Object.keys(sourceData) } });
        return publicReferences(row);
      });
    } catch (error) {
      if (attempt < 1 && ["ER_LOCK_DEADLOCK", "ER_DUP_ENTRY"].includes(error?.code)) continue;
      throw error;
    }
  }
}

export async function getCareerSupplements(pool, { employeeId, kind, page = 1, userId, ip }, protection) {
  if (!positive(employeeId) || !kinds.has(kind) || !positive(page) || page > 100000) return { status: 400, error: "Invalid career supplement" };
  return inTransaction(pool, async db => {
    const civil = await civilEmployee(db, employeeId, protection);
    if (!civil) return { status: 404, error: "Civil employee not found" };
    const [counts] = await db.execute(`SELECT COUNT(*) AS total FROM employee_career_supplement_entries WHERE employee_id = ? AND kind = ?`, [employeeId, kind]);
    const pageSize = 50;
    const [rows] = await db.execute(`SELECT id, version, encrypted_payload, reference_version_id, civil_version,
      created_at, updated_at, updated_by_user_id FROM employee_career_supplement_entries
      WHERE employee_id = ? AND kind = ? ORDER BY event_date IS NULL, event_date ASC, id ASC LIMIT ? OFFSET ?`,
    [employeeId, kind, pageSize, (page - 1) * pageSize]);
    const references = await referenceBundle(db, rows);
    if (!references) return { status: 503, error: "Career supplement references unavailable" };
    const entries = rows.map(row => publicEntry(row, protection, employeeId, kind));
    await appendAudit(db, { userId, ip, action: "READ", entityType: "CAREER_SUPPLEMENT_LIST",
      entityId: employeeId, description: "RH career supplement records read",
      newValues: { kind, page, entries: entries.map(entry => ({ id: entry.id, version: entry.version })) } });
    return { status: 200, ...civil, entries, references, page, pageSize, total: Number(counts[0].total) };
  });
}

export async function getCareerSupplementRevisions(pool, { employeeId, kind, entryId, page = 1, userId, ip }, protection) {
  if (!positive(employeeId) || !positive(entryId) || !kinds.has(kind) || !positive(page) || page > 100000) return { status: 400, error: "Invalid career supplement" };
  return inTransaction(pool, async db => {
    const [entries] = await db.execute(`SELECT id FROM employee_career_supplement_entries
      WHERE id = ? AND employee_id = ? AND kind = ?`, [entryId, employeeId, kind]);
    if (!entries.length) return { status: 404, error: "Not found" };
    const [counts] = await db.execute(`SELECT COUNT(*) AS total FROM employee_career_supplement_revisions
      WHERE entry_id = ? AND employee_id = ? AND kind = ?`, [entryId, employeeId, kind]);
    const pageSize = 50;
    const [rows] = await db.execute(`SELECT entry_id, version, encrypted_payload, encrypted_reason, reference_version_id,
      civil_version, actor_user_id, created_at FROM employee_career_supplement_revisions
      WHERE entry_id = ? AND employee_id = ? AND kind = ? ORDER BY version DESC LIMIT ? OFFSET ?`,
    [entryId, employeeId, kind, pageSize, (page - 1) * pageSize]);
    const revisions = rows.map(row => ({ ...publicEntry(row, protection, employeeId, kind),
      reason: row.encrypted_reason ? protection.decrypt(row.encrypted_reason,
        contextFor(employeeId, kind, entryId, row.version, "reason")).reason : null }));
    await appendAudit(db, { userId, ip, action: "READ", entityType: "CAREER_SUPPLEMENT_REVISIONS",
      entityId: employeeId, description: "RH career supplement revisions read",
      newValues: { kind, entryId, page, versions: revisions.map(row => row.version) } });
    return { status: 200, revisions, page, pageSize, total: Number(counts[0].total) };
  });
}

function validReason(reason) {
  return typeof reason === "string" && reason === reason.trim() && reason.length >= 5 && reason.length <= 500 &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason);
}

export async function saveCareerSupplement(pool, input, protection) {
  const { employeeId, kind, entryId = null, data, expectedVersion, expectedCivilVersion,
    referenceVersion, reason, userId, ip } = input;
  const editing = entryId !== null;
  if (!positive(employeeId) || !kinds.has(kind) || (editing && (!positive(entryId) || !positive(expectedVersion))) ||
      (!editing && expectedVersion !== undefined) || !positive(expectedCivilVersion) ||
      (referenceVersion !== undefined && !positive(referenceVersion)) || !data || typeof data !== "object" || Array.isArray(data) ||
      (reason !== undefined && !validReason(reason)) || (editing && !validReason(reason))) {
    return { status: 400, error: "Invalid career supplement" };
  }
  try {
    return await inTransaction(pool, async db => {
      if (input.authorize && !await input.authorize(db)) return { status: 403, error: "Forbidden" };
      const civil = await civilEmployee(db, employeeId, protection, true);
      if (!civil) return { status: 404, error: "Civil employee not found" };
      if (civil.civilVersion !== expectedCivilVersion) return civilConflict();
      let prior = null;
      if (editing) {
        const [rows] = await db.execute(`SELECT id, version, reference_version_id FROM employee_career_supplement_entries
          WHERE id = ? AND employee_id = ? AND kind = ? FOR UPDATE`, [entryId, employeeId, kind]);
        prior = rows[0];
        if (!prior) return { status: 404, error: "Not found" };
        if (Number(prior.version) !== expectedVersion) return entryConflict();
      }
      const referenceRow = await referenceSnapshot(db, prior ? Number(prior.reference_version_id) : null);
      if (!referenceRow) return { status: 503, error: "Career supplement references unavailable" };
      const references = publicReferences(referenceRow);
      if (referenceVersion !== undefined && referenceVersion !== references.id) return referenceConflict();
      const validation = supplementSchema.validateCareerSupplement(kind, data,
        { references: references.data, birthDate: civil.employee.birthDate });
      if (!validation?.valid) return { status: 400, error: "INVALID_FIELDS", fields: Object.keys(validation?.errors || {}),
        errors: validation?.errors || { data: "INVALID_DATA" } };
      const eventDateValue = typeof supplementSchema.supplementEventDate === "function"
        ? supplementSchema.supplementEventDate(kind, validation.data) : null;
      const eventDate = eventDateValue ? safeDate(eventDateValue) : null;
      const fingerprint = eventFingerprint(protection, employeeId, kind, validation.data);
      const [duplicates] = await db.execute(`SELECT id FROM employee_career_supplement_entries
        WHERE employee_id = ? AND kind = ? AND event_fingerprint = ? AND id <> ? LIMIT 1 FOR UPDATE`,
      [employeeId, kind, fingerprint, entryId ?? 0]);
      if (duplicates.length) return duplicate();
      const version = prior ? Number(prior.version) + 1 : 1;
      let id = entryId;
      if (!prior) {
        const [created] = await db.execute(`INSERT INTO employee_career_supplement_entries
          (employee_id, kind, version, event_date, encrypted_payload, event_fingerprint, reference_version_id, civil_version,
           created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [employeeId, kind, version, eventDate, "", fingerprint, references.id, civil.civilVersion, userId, userId]);
        id = Number(created.insertId);
      }
      const context = contextFor(employeeId, kind, id, version);
      const encrypted = protection.encrypt(validation.data, context);
      const [updated] = await db.execute(`UPDATE employee_career_supplement_entries SET version = ?, event_date = ?, encrypted_payload = ?,
        event_fingerprint = ?, reference_version_id = ?, civil_version = ?, updated_by_user_id = ?, updated_at = UTC_TIMESTAMP(3)
        WHERE id = ? AND employee_id = ? AND kind = ? AND version = ?`,
      [version, eventDate, encrypted, fingerprint, references.id, civil.civilVersion, userId, id, employeeId, kind, prior ? expectedVersion : 1]);
      if (updated.affectedRows !== 1) throw new Error("Career supplement write conflict");
      await db.execute(`INSERT INTO employee_career_supplement_revisions
        (entry_id, employee_id, kind, version, event_date, encrypted_payload, encrypted_reason, reference_version_id,
         civil_version, actor_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, employeeId, kind, version, eventDate, encrypted,
        reason ? protection.encrypt({ reason }, { ...context, purpose: "reason" }) : null,
        references.id, civil.civilVersion, userId]);
      await appendAudit(db, { userId, ip, action: editing ? "UPDATE" : "CREATE", entityType: "CAREER_SUPPLEMENT",
        entityId: employeeId, description: editing ? "RH career supplement corrected" : "RH career supplement created",
        oldValues: prior ? { entryId: id, kind, version: Number(prior.version) } : null,
        newValues: { entryId: id, kind, version, referenceVersionId: references.id, civilVersion: civil.civilVersion,
          workbookSha256: supplementSchema.careerSupplementsWorkbook.sha256, schemaVersion: 1 } });
      const [rows] = await db.execute(`SELECT id, version, encrypted_payload, reference_version_id, civil_version,
        created_at, updated_at, updated_by_user_id FROM employee_career_supplement_entries
        WHERE id = ? AND employee_id = ? AND kind = ?`, [id, employeeId, kind]);
      return { status: editing ? 200 : 201, entry: publicEntry(rows[0], protection, employeeId, kind), civilVersion: civil.civilVersion };
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return duplicate();
    throw error;
  }
}
