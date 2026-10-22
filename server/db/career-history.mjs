import { inTransaction } from "./mysql.mjs";
import { createHash } from "node:crypto";
import { appendAudit } from "./audit.mjs";
import { getActiveCareerReferences, getCareerReferenceSnapshot } from "./career-references.mjs";
import { careerHistoryKinds, careerHistoryWorkbook, historyFields, historyEventDate, validateCareerHistory } from "../../src/shared/career-history.js";

const kinds = new Set(careerHistoryKinds);
const positive = value => Number.isSafeInteger(value) && value > 0;
const conflict = () => ({ status: 409, error: "Career history conflict" });
const duplicate = () => ({ status: 409, error: "Career history duplicate" });
const iso = value => value instanceof Date ? value.toISOString() : value;
const contextFor = (employeeId, kind, recordId, version, purpose = "payload") =>
  ({ employeeId: Number(employeeId), section: "career-history", kind, recordId: Number(recordId), version: Number(version), purpose });

function eventFingerprint(protection, employeeId, kind, data) {
  // Keep event identity stable for existing entries: classification corrections
  // belong to the same appointment and must not bypass duplicate detection.
  const values = historyFields(kind).filter(field => !field.calculated && !(kind === "senior-function" && field.name === "category")).map(field => field.name).sort()
    .map(name => [name, data[name] ?? ""]);
  const digest = createHash("sha256").update(JSON.stringify([employeeId, kind, values])).digest("hex");
  return protection.blindIndex(digest, "career-history");
}

async function civilEmployee(db, employeeId, protection, lock = false) {
  // Use the same employee -> civil lock order as the existing dossier saves.
  const [employees] = await db.execute(`SELECT employee_id, employee_number, internal_code, first_name, last_name
    FROM employees WHERE employee_id = ?${lock ? " FOR UPDATE" : ""}`, [employeeId]);
  if (!employees.length) return null;
  const [records] = await db.execute(`SELECT version, encrypted_payload FROM employee_career_records
    WHERE employee_id = ? AND section = 'civil'${lock ? " FOR UPDATE" : ""}`, [employeeId]);
  if (!records.length) return null;
  const row = employees[0];
  const civilVersion = Number(records[0].version);
  const data = protection.decrypt(records[0].encrypted_payload, { employeeId, section: "civil", version: civilVersion });
  return { civilVersion, employee: { id: employeeId, employeeNumber: row.employee_number, internalCode: row.internal_code,
    firstName: data.firstNameLatin, lastName: data.familyNameLatin, firstNameAr: data.firstNameAr,
    familyNameAr: data.familyNameAr, birthDate: data.birthDate } };
}

function publicEntry(row, protection, employeeId, kind) {
  return { id: Number(row.id ?? row.entry_id), kind, version: Number(row.version),
    data: protection.decrypt(row.encrypted_payload, contextFor(employeeId, kind, row.id ?? row.entry_id, row.version)),
    referenceVersionId: Number(row.reference_version_id), civilVersion: Number(row.civil_version),
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at ?? row.created_at),
    updatedBy: Number(row.updated_by_user_id ?? row.actor_user_id) };
}

async function referenceBundle(db, rows, existing = null) {
  const active = existing?.active || await getActiveCareerReferences(db);
  if (!active) return null;
  const snapshots = new Map((existing?.snapshots || []).map(snapshot => [snapshot.id, snapshot]));
  snapshots.set(active.id, active);
  for (const row of rows) {
    const id = Number(row.reference_version_id);
    if (!snapshots.has(id)) {
      const snapshot = await getCareerReferenceSnapshot(db, id);
      if (!snapshot) return null;
      snapshots.set(id, snapshot);
    }
  }
  return { active, snapshots: [...snapshots.values()] };
}

// The authorized caller owns the surrounding transaction and read audit.
export async function readCareerHistoryPage(db, { employeeId, kind, page = 1 }, protection, existingReferences = null) {
  if (!positive(employeeId) || !kinds.has(kind) || !positive(page) || page > 100000) return { status: 400, error: "Invalid career history" };
  const [counts] = await db.execute(`SELECT COUNT(*) AS total FROM employee_career_history_entries WHERE employee_id = ? AND kind = ?`, [employeeId, kind]);
  const pageSize = 50;
  const [rows] = await db.execute(`SELECT id, version, encrypted_payload, reference_version_id, civil_version,
    created_at, updated_at, updated_by_user_id FROM employee_career_history_entries
    WHERE employee_id = ? AND kind = ? ORDER BY event_date ASC, id ASC LIMIT ? OFFSET ?`, [employeeId, kind, pageSize, (page - 1) * pageSize]);
  const references = await referenceBundle(db, rows, existingReferences);
  if (!references) return { status: 503, error: "Career references unavailable" };
  const entries = rows.map(row => publicEntry(row, protection, employeeId, kind));
  return { status: 200, entries, references, page, pageSize, total: Number(counts[0].total) };
}

export async function getCareerHistory(pool, { employeeId, kind, page = 1, userId, ip }, protection) {
  if (!positive(employeeId) || !kinds.has(kind) || !positive(page) || page > 100000) return { status: 400, error: "Invalid career history" };
  return inTransaction(pool, async db => {
    const civil = await civilEmployee(db, employeeId, protection);
    if (!civil) return { status: 404, error: "Civil employee not found" };
    const history = await readCareerHistoryPage(db, { employeeId, kind, page }, protection);
    if (history.status !== 200) return history;
    await appendAudit(db, { userId, ip, action: "READ", entityType: "CAREER_HISTORY", entityId: employeeId,
      description: "RH career history read", newValues: { kind, page, entries: history.entries.map(entry => ({ id: entry.id, version: entry.version })) } });
    return { ...history, ...civil };
  });
}

export async function getCareerHistoryRevisions(pool, { employeeId, kind, entryId, page = 1, userId, ip }, protection) {
  if (!positive(employeeId) || !positive(entryId) || !kinds.has(kind) || !positive(page) || page > 100000) return { status: 400, error: "Invalid career history" };
  return inTransaction(pool, async db => {
    const [entries] = await db.execute(`SELECT id FROM employee_career_history_entries WHERE id = ? AND employee_id = ? AND kind = ?`, [entryId, employeeId, kind]);
    if (!entries.length) return { status: 404, error: "Not found" };
    const [counts] = await db.execute(`SELECT COUNT(*) AS total FROM employee_career_history_revisions WHERE entry_id = ? AND employee_id = ? AND kind = ?`, [entryId, employeeId, kind]);
    const pageSize = 50;
    const [rows] = await db.execute(`SELECT entry_id, version, encrypted_payload, encrypted_reason, reference_version_id,
      civil_version, actor_user_id, created_at FROM employee_career_history_revisions
      WHERE entry_id = ? AND employee_id = ? AND kind = ? ORDER BY version DESC LIMIT ? OFFSET ?`, [entryId, employeeId, kind, pageSize, (page - 1) * pageSize]);
    const revisions = rows.map(row => ({ ...publicEntry(row, protection, employeeId, kind),
      reason: row.encrypted_reason ? protection.decrypt(row.encrypted_reason, contextFor(employeeId, kind, entryId, row.version, "reason")).reason : null }));
    await appendAudit(db, { userId, ip, action: "READ", entityType: "CAREER_HISTORY_REVISIONS", entityId: employeeId,
      description: "RH career history revisions read", newValues: { kind, entryId, page, versions: revisions.map(row => row.version) } });
    return { status: 200, revisions, page, pageSize, total: Number(counts[0].total) };
  });
}

export async function saveCareerHistory(pool, input, protection) {
  const { employeeId, kind, entryId = null, data, expectedVersion, expectedCivilVersion, referenceVersion, reason, userId, ip } = input;
  const editing = entryId !== null;
  if (!positive(employeeId) || !kinds.has(kind) || (editing && (!positive(entryId) || !positive(expectedVersion))) ||
      (!editing && expectedVersion !== undefined) || !positive(expectedCivilVersion) ||
      (referenceVersion !== undefined && !positive(referenceVersion)) || !data || typeof data !== "object" || Array.isArray(data) ||
      (reason !== undefined && (typeof reason !== "string" || reason !== reason.trim() || reason.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason))) ||
      (editing && (!reason || reason.length < 5))) return { status: 400, error: "Invalid career history" };
  return inTransaction(pool, async db => {
    if (input.authorize && !await input.authorize(db)) return { status: 403, error: "Forbidden" };
    const civil = await civilEmployee(db, employeeId, protection, true);
    if (!civil) return { status: 404, error: "Civil employee not found" };
    if (civil.civilVersion !== expectedCivilVersion) return conflict();
    let prior = null;
    if (editing) {
      const [rows] = await db.execute(`SELECT id, version, encrypted_payload, reference_version_id, civil_version,
        created_at, updated_at, updated_by_user_id FROM employee_career_history_entries
        WHERE id = ? AND employee_id = ? AND kind = ? FOR UPDATE`, [entryId, employeeId, kind]);
      prior = rows[0];
      if (!prior) return { status: 404, error: "Not found" };
      if (Number(prior.version) !== expectedVersion) return conflict();
    }
    // Corrections always retain the entry's original reference snapshot.
    const snapshot = prior ? await getCareerReferenceSnapshot(db, Number(prior.reference_version_id)) : await getActiveCareerReferences(db);
    if (!snapshot) return { status: 503, error: "Career references unavailable" };
    if (referenceVersion !== undefined && referenceVersion !== snapshot.id) return conflict();
    const validation = validateCareerHistory(kind, data, { references: snapshot.data, birthDate: civil.employee.birthDate });
    if (!validation.valid) return { status: 400, error: "INVALID_FIELDS", fields: Object.keys(validation.errors), errors: validation.errors };
    const fingerprint = eventFingerprint(protection, employeeId, kind, validation.data);
    const [duplicates] = await db.execute(`SELECT id FROM employee_career_history_entries
      WHERE employee_id = ? AND kind = ? AND event_fingerprint = ? AND id <> ? LIMIT 1 FOR UPDATE`,
    [employeeId, kind, fingerprint, entryId ?? 0]);
    if (duplicates.length) return duplicate();
    const eventDate = historyEventDate(kind, validation.data);
    const version = prior ? Number(prior.version) + 1 : 1;
    let id = entryId;
    if (!prior) {
      // Reserve the row id for authenticated encryption inside this transaction.
      const [created] = await db.execute(`INSERT INTO employee_career_history_entries
        (employee_id, kind, version, event_date, encrypted_payload, reference_version_id, civil_version,
         created_by_user_id, updated_by_user_id, event_fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [employeeId, kind, version, eventDate, "", snapshot.id, civil.civilVersion, userId, userId, fingerprint]);
      id = Number(created.insertId);
    }
    const context = contextFor(employeeId, kind, id, version);
    const encrypted = protection.encrypt(validation.data, context);
    const [updated] = await db.execute(`UPDATE employee_career_history_entries SET version = ?, event_date = ?, encrypted_payload = ?,
      reference_version_id = ?, civil_version = ?, updated_by_user_id = ?, event_fingerprint = ?, updated_at = UTC_TIMESTAMP(3)
      WHERE id = ? AND employee_id = ? AND kind = ? AND version = ?`,
    [version, eventDate, encrypted, snapshot.id, civil.civilVersion, userId, fingerprint, id, employeeId, kind, prior ? expectedVersion : 1]);
    if (updated.affectedRows !== 1) throw new Error("Career history write conflict");
    await db.execute(`INSERT INTO employee_career_history_revisions
      (entry_id, employee_id, kind, version, encrypted_payload, encrypted_reason, reference_version_id, civil_version, actor_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, employeeId, kind, version, encrypted,
      reason ? protection.encrypt({ reason }, { ...context, purpose: "reason" }) : null, snapshot.id, civil.civilVersion, userId]);
    await appendAudit(db, { userId, ip, action: editing ? "UPDATE" : "CREATE", entityType: "CAREER_HISTORY", entityId: employeeId,
      description: editing ? "RH career history corrected" : "RH career history created",
      oldValues: prior ? { entryId: id, kind, version: Number(prior.version) } : null,
      newValues: { entryId: id, kind, version, referenceVersionId: snapshot.id, civilVersion: civil.civilVersion,
        workbookSha256: careerHistoryWorkbook.sha256, schemaVersion: 1 } });
    const [rows] = await db.execute(`SELECT id, version, encrypted_payload, reference_version_id, civil_version,
      created_at, updated_at, updated_by_user_id FROM employee_career_history_entries
      WHERE id = ? AND employee_id = ? AND kind = ?`, [id, employeeId, kind]);
    return { status: editing ? 200 : 201, entry: publicEntry(rows[0], protection, employeeId, kind), civilVersion: civil.civilVersion };
  }).catch(error => {
    if (error.code === "ER_DUP_ENTRY") return duplicate();
    throw error;
  });
}
