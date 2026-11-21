import { inTransaction } from "./mysql.mjs";
import { createHash } from "node:crypto";
import { appendAudit } from "./audit.mjs";
import { validateCareerRecord } from "../lib/career-record-validation.mjs";
import { careerRegisterColumns } from "../../src/features/hr/career-register-fields.js";
import { getActiveCareerReferences, getCareerReferenceSnapshot } from "./career-references.mjs";
import { getActiveFormReferenceCatalog, getFormReferenceCatalogById } from "./form-references.mjs";

const CAREER_EXPORT_LIMIT = 1000;
const SECTIONS = new Set(["civil", "initial", "current"]);
const statuses = new Set(["ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"]);
const safeDate = value => value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : null;
const contextFor = (employeeId, section, version) => ({ employeeId: Number(employeeId), section, version: Number(version) });
const versionOf = row => row ? Number(row.version) : 0;
const genericConflict = { status: 409, error: "Career record conflict" };
const registerPages = Object.freeze({ civil: "careerCivilStatus", initial: "careerInitialSituation", current: "careerCurrentSituation" });

function employeeView(row) {
  return {
    id: Number(row.employee_id), employeeNumber: row.employee_number, internalCode: row.internal_code,
    firstName: row.first_name, lastName: row.last_name, employmentStatus: row.employment_status
  };
}

function links(employeeId, internalCode, versions) {
  return { employeeId: Number(employeeId), internalCode,
    civilVersion: versionOf(versions.civil), initialVersion: versionOf(versions.initial), currentVersion: versionOf(versions.current) };
}

async function employeeRow(db, employeeId, lock = false) {
  const [rows] = await db.execute(`SELECT employee_id, employee_number, internal_code, first_name, last_name, employment_status, date_of_birth
    FROM employees WHERE employee_id = ?${lock ? " FOR UPDATE" : ""}`, [employeeId]);
  return rows[0] || null;
}

async function recordRows(db, employeeId, lock = false) {
  const [rows] = await db.execute(`SELECT section, version, encrypted_payload, updated_by_user_id, updated_at, reference_version_id,
    form_reference_version_id,
    nin_hmac, social_security_hmac, code_counter FROM employee_career_records
    WHERE employee_id = ?${lock ? " FOR UPDATE" : ""}`, [employeeId]);
  return Object.fromEntries(rows.map(row => [row.section, row]));
}

function publicRecord(row, protection, employeeId) {
  if (!row) return null;
  const data = protection.decrypt(row.encrypted_payload, contextFor(employeeId, row.section, row.version));
  return { section: row.section, version: Number(row.version), data,
    referenceVersionId: row.reference_version_id === null || row.reference_version_id === undefined ? null : Number(row.reference_version_id),
    formReferenceVersionId: row.form_reference_version_id === null || row.form_reference_version_id === undefined ? null : Number(row.form_reference_version_id),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    updatedBy: row.updated_by_user_id === null ? null : Number(row.updated_by_user_id) };
}

async function auditRead(db, { userId, ip, entityType, employeeId = null, description, details = null }) {
  await appendAudit(db, { userId, action: "READ", entityType, entityId: employeeId, ip, description,
    newValues: details });
}

async function versionsWithData(db, employeeId, protection, lock = false) {
  const rows = await recordRows(db, employeeId, lock);
  const records = Object.fromEntries(["civil", "initial", "current"].map(section => [section,
    publicRecord(rows[section], protection, employeeId)]));
  const civilData = records.civil?.data;
  if (civilData) {
    for (const section of ["initial", "current"]) {
      const record = records[section];
      if (!record) continue;
      // Identity follows civil corrections; historical calculations stay stored.
      record.data = { ...record.data, internalCode: civilData.internalCode,
        firstName: civilData.firstNameLatin, familyName: civilData.familyNameLatin };
    }
  }
  return { rows, records };
}

export async function listCareerRecords(pool, { section, q = "", name = "", internalCode = "", status = "", page = 1, userId, ip, authorize }, protection, output = null) {
  if (!SECTIONS.has(section) || !Number.isSafeInteger(page) || page < 1 || page > 100000 ||
      [q, name, internalCode, status].some(value => typeof value !== "string" || value.length > 100) ||
      (status && !statuses.has(status))) return { status: 400, error: "Invalid search" };
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const clauses = ["r.employee_id = e.employee_id", "r.section = ?"];
    const args = [section];
    if (q) { clauses.push("INSTR(LOWER(CONCAT_WS(' ', e.first_name, e.last_name, e.internal_code, e.employee_number)), LOWER(?)) > 0"); args.push(q); }
    if (name) { clauses.push("INSTR(LOWER(CONCAT_WS(' ', e.first_name, e.last_name)), LOWER(?)) > 0"); args.push(name); }
    if (internalCode) { clauses.push("INSTR(LOWER(COALESCE(e.internal_code, '')), LOWER(?)) > 0"); args.push(internalCode); }
    if (status) { clauses.push("e.employment_status = ?"); args.push(status); }
    const where = clauses.join(" AND ");
    const [countRows] = await db.execute(`SELECT COUNT(*) AS total FROM employees e JOIN employee_career_records r ON ${where}`, args);
    // Output callers are internal server adapters, never request body options.
    // One transaction covers the filtered snapshot, generated file and audit.
    if (output && Number(countRows[0].total) > CAREER_EXPORT_LIMIT) return { status: 409, error: "EXPORT_TOO_LARGE", limit: CAREER_EXPORT_LIMIT };
    const pageSize = output ? CAREER_EXPORT_LIMIT : 25;
    const rowLimit = output ? pageSize + 1 : pageSize;
    const offset = output ? 0 : (page - 1) * pageSize;
    const civilSelect = section === "civil" ? "" : ", c.encrypted_payload AS civil_payload, c.version AS civil_version, c.code_counter AS civil_counter";
    const civilJoin = section === "civil" ? "" : "LEFT JOIN employee_career_records c ON c.employee_id = e.employee_id AND c.section = 'civil'";
    const [rows] = await db.execute(`SELECT e.employee_id, e.employee_number, e.internal_code, e.first_name, e.last_name,
      e.employment_status, r.version, r.encrypted_payload, r.code_counter, r.updated_by_user_id, r.updated_at,
      r.reference_version_id, r.form_reference_version_id${civilSelect}
      FROM employees e JOIN employee_career_records r ON ${where} ${civilJoin}
      ORDER BY e.last_name, e.first_name, e.employee_id LIMIT ? OFFSET ?`, [...args, rowLimit, offset]);
    if (output && rows.length > CAREER_EXPORT_LIMIT) return { status: 409, error: "EXPORT_TOO_LARGE", limit: CAREER_EXPORT_LIMIT };
    const employees = rows.map(row => {
      const data = protection.decrypt(row.encrypted_payload, contextFor(row.employee_id, section, row.version));
      const civilData = section === "civil" ? data : row.civil_payload
        ? protection.decrypt(row.civil_payload, contextFor(row.employee_id, "civil", row.civil_version)) : {};
      const sources = { ...data, firstNameAr: civilData.firstNameAr, familyNameAr: civilData.familyNameAr,
        familyNameLatin: civilData.familyNameLatin, internalCode: row.internal_code,
        sequence: section === "civil" ? row.code_counter : row.civil_counter, recordId: Number(row.employee_id) };
      // Expose exactly the workbook's register fields, never the whole decrypted dossier.
      const safeDisplayFields = Object.fromEntries(careerRegisterColumns[registerPages[section]].map(column =>
        [column.property, sources[column.key] ?? sources[column.property] ?? null]));
      return { ...employeeView(row), ...safeDisplayFields,
        recordVersion: Number(row.version), sections: { [section]: Number(row.version) } };
    });
    if (output) {
      const body = await output.render(employees, { db, rows });
      await auditRead(db, { userId, ip, entityType: "CAREER_REGISTER_EXPORT", description: "RH career register exported",
        details: { section, lang: output.lang, format: "xlsx", results: employees.length,
          records: employees.map((employee, index) => ({ employeeId: employee.id, version: employee.recordVersion,
            civilVersion: section === "civil" ? employee.recordVersion : Number(rows[index].civil_version) || null,
            referenceVersionId: Number(rows[index].reference_version_id) || null,
            formReferenceVersionId: Number(rows[index].form_reference_version_id) || null })),
          sha256: createHash("sha256").update(body).digest("hex") } });
      return { status: 200, body };
    }
    await auditRead(db, { userId, ip, entityType: "CAREER_RECORD_LIST", description: "RH career record list read",
      details: { section, page, results: employees.length, employeeIds: employees.map(employee => employee.id) } });
    return { status: 200, employees, page, pageSize, total: Number(countRows[0].total) };
  });
}

// Caller owns authorization, transaction and read audit. Keep one projection for
// the career forms, printable dossiers and Employees detail screen.
export async function readCareerRecords(db, employeeId, protection) {
  if (!Number.isSafeInteger(employeeId) || employeeId < 1) return { status: 404, error: "Not found" };
  const employee = await employeeRow(db, employeeId);
  if (!employee) return { status: 404, error: "Not found" };
  const { rows, records } = await versionsWithData(db, employeeId, protection);
  const active = await getActiveCareerReferences(db);
  if (!active) return { status: 503, error: "Career references unavailable" };
  const activeFormReferences = await getActiveFormReferenceCatalog(db);
  if (!activeFormReferences) return { status: 503, error: "Form reference catalog unavailable" };
  const snapshots = new Map([[active.id, active]]);
  for (const section of ["initial", "current"]) {
    const id = records[section]?.referenceVersionId;
    if (id && !snapshots.has(id)) {
      const snapshot = await getCareerReferenceSnapshot(db, id);
      if (!snapshot) return { status: 503, error: "Career references unavailable" };
      snapshots.set(id, snapshot);
    }
  }
  const formSnapshots = new Map([[activeFormReferences.versionId, activeFormReferences]]);
  for (const section of ["civil", "initial", "current"]) {
    const id = records[section]?.formReferenceVersionId;
    if (id && !formSnapshots.has(id)) {
      const snapshot = await getFormReferenceCatalogById(db, id);
      if (!snapshot) return { status: 503, error: "Form reference catalog unavailable" };
      formSnapshots.set(snapshot.versionId, snapshot);
    }
  }
  return { status: 200, employee: employeeView(employee), records, references: { active, snapshots: [...snapshots.values()] },
    formReferences: { active: activeFormReferences, snapshots: [...formSnapshots.values()] },
    links: links(employeeId, employee.internal_code, rows) };
}

export async function getCareerRecords(pool, { employeeId, userId, ip, authorize }, protection, output = null) {
  if (!Number.isSafeInteger(employeeId) || employeeId < 1) return { status: 404, error: "Not found" };
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const dossier = await readCareerRecords(db, employeeId, protection);
    if (dossier.status !== 200) return dossier;
    if (output) {
      const body = await output.render(dossier);
      await auditRead(db, { userId, ip, entityType: "CAREER_DOSSIER_PRINT", employeeId, description: "RH saved career dossier prepared for printing",
        details: { lang: output.lang, format: "html", versions: { civil: dossier.links.civilVersion,
          initial: dossier.links.initialVersion, current: dossier.links.currentVersion },
          sha256: createHash("sha256").update(body).digest("hex") } });
      return { status: 200, body };
    }
    await auditRead(db, { userId, ip, entityType: "CAREER_RECORDS", employeeId, description: "RH career records read" });
    return dossier;
  });
}

async function nextCounter(db) {
  const [rows] = await db.execute(`SELECT last_counter
    FROM employee_internal_code_sequence WHERE sequence_id = 1 FOR UPDATE`);
  if (!rows.length) throw new Error("Sequence unavailable");
  const next = Number(rows[0].last_counter) + 1;
  if (!Number.isSafeInteger(next) || next > 999999) return null;
  await db.execute("UPDATE employee_internal_code_sequence SET last_counter = ? WHERE sequence_id = 1", [next]);
  return next;
}

function generatedCode(counter, data) {
  const year = String(data.birthDate).slice(2, 4);
  const nin = String(data.nin || "");
  if (!/^\d{6}$/u.test(String(counter).padStart(6, "0")) || !/^\d{4}$/u.test(nin.slice(10, 14)) || !/^\d{4}-\d{2}-\d{2}$/u.test(data.birthDate || "")) return null;
  return `${String(counter).padStart(6, "0")}${year}${nin.slice(10, 14)}`;
}

async function putRecord(db, { employeeId, section, version, data, reason, userId, protection, exists = false,
  ninHmac = null, socialHmac = null, codeCounter = null, referenceVersionId = null, formReferenceVersionId }) {
  const context = contextFor(employeeId, section, version);
  const encrypted = protection.encrypt(data, context);
  if (exists) {
    await db.execute(`UPDATE employee_career_records SET version = ?, encrypted_payload = ?, updated_by_user_id = ?,
      updated_at = UTC_TIMESTAMP(3), nin_hmac = ?, social_security_hmac = ?, code_counter = ?, reference_version_id = ?,
      form_reference_version_id = ? WHERE employee_id = ? AND section = ?`, [version, encrypted, userId, ninHmac, socialHmac, codeCounter,
      referenceVersionId, formReferenceVersionId, employeeId, section]);
  } else {
    await db.execute(`INSERT INTO employee_career_records
      (employee_id, section, version, encrypted_payload, updated_by_user_id, nin_hmac, social_security_hmac, code_counter,
       reference_version_id, form_reference_version_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
    [employeeId, section, version, encrypted, userId, ninHmac, socialHmac, codeCounter, referenceVersionId, formReferenceVersionId]);
  }
  await db.execute(`INSERT INTO employee_career_record_revisions
    (employee_id, section, version, encrypted_payload, encrypted_reason, actor_user_id, reference_version_id, form_reference_version_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`, [employeeId, section, version, encrypted,
    reason ? protection.encrypt({ reason }, { ...context, purpose: "reason" }) : null, userId, referenceVersionId, formReferenceVersionId]);
}

export async function saveCareerRecord(pool, input, protection) {
  const { section, employeeId: suppliedId, data, expectedVersion, expectedCivilVersion, reason, userId, ip } = input;
  if (!SECTIONS.has(section) || !data || typeof data !== "object" || Array.isArray(data) ||
      !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 ||
      (suppliedId !== null && (!Number.isSafeInteger(suppliedId) || suppliedId < 1)) ||
      (expectedCivilVersion !== undefined && (!Number.isSafeInteger(expectedCivilVersion) || expectedCivilVersion < 0)) ||
      (reason !== undefined && (typeof reason !== "string" || reason.length > 500 || reason !== reason.trim()))) {
    return { status: 400, error: "Invalid career record" };
  }
  if ((section !== "civil" || suppliedId !== null) && !suppliedId) return { status: 400, error: "Invalid career record" };
  if (expectedVersion > 0 && (!reason || reason.length < 5)) return { status: 400, error: "Invalid career record" };

  try {
    return await inTransaction(pool, async db => {
      if (input.authorize && !await input.authorize(db)) return { status: 403, error: "Forbidden" };
      let employeeId = suppliedId;
      let employee = employeeId ? await employeeRow(db, employeeId, true) : null;
      if (employeeId && !employee) return { status: 404, error: "Not found" };
      let prior = employeeId ? await versionsWithData(db, employeeId, protection, true) : { rows: {}, records: {} };
      const current = prior.rows[section];
      if (versionOf(current) !== expectedVersion) return genericConflict;
      const formReferences = current?.form_reference_version_id
        ? await getFormReferenceCatalogById(db, Number(current.form_reference_version_id))
        : await getActiveFormReferenceCatalog(db);
      if (!formReferences) return { status: 503, error: "Form reference catalog unavailable" };
      if (section !== "civil") {
        const civil = prior.records.civil;
        if (!civil) return { status: 409, error: "Civil status is required" };
        if (expectedCivilVersion !== versionOf(prior.rows.civil)) return genericConflict;
        const references = current ? await getCareerReferenceSnapshot(db, Number(current.reference_version_id)) : await getActiveCareerReferences(db);
        if (!references) return { status: 503, error: "Career references unavailable" };
        const validated = validateCareerRecord(section, data, { civilData: civil.data, internalCode: employee.internal_code, employeeId,
          references: references.data, formReferences });
        if (validated.fields.length) return { status: 400, error: "Invalid fields", fields: validated.fields };
        const version = expectedVersion + 1;
        await putRecord(db, { employeeId, section, version, data: validated.data, reason, userId, protection,
          exists: Boolean(current), referenceVersionId: references.id, formReferenceVersionId: formReferences.versionId });
        await appendAudit(db, { userId, action: expectedVersion ? "UPDATE" : "CREATE", entityType: "CAREER_RECORD",
          entityId: employeeId, ip, description: `RH ${section} career record ${expectedVersion ? "updated" : "created"}`,
          oldValues: expectedVersion ? { section, version: expectedVersion } : null,
          newValues: { section, version, referenceVersionId: references.id, formReferenceVersionId: formReferences.versionId } });
        const { rows, records } = await versionsWithData(db, employeeId, protection);
        return { status: expectedVersion ? 200 : 201, employee: employeeView(employee),
          record: publicRecord(rows[section], protection, employeeId), links: links(employeeId, employee.internal_code, rows), records };
      }

      const previousCivil = prior.records.civil?.data;
      const registry = input.civilRegistryRequired === true || previousCivil?.civilRegistryVerified === true;
      if (registry && (!input.verifyCivilRegistry?.(data) || (previousCivil?.nin && previousCivil.nin !== data.nin))) {
        return { status: 422, error: "CIVIL_REGISTRY_VERIFICATION_REQUIRED" };
      }
      const validated = validateCareerRecord("civil", data, { internalCode: "pending", formReferences, registry });
      if (validated.fields.length) return { status: 400, error: "Invalid fields", fields: validated.fields };
      const ninHmac = protection.blindIndex(validated.data.nin, "nin");
      const socialHmac = protection.blindIndex(validated.data.socialSecurityNumber, "socialSecurityNumber");

      if (employeeId && !current) {
        const sameNames = employee.first_name.normalize("NFC").trim().toLocaleLowerCase() === validated.data.firstNameLatin.normalize("NFC").trim().toLocaleLowerCase() &&
          employee.last_name.normalize("NFC").trim().toLocaleLowerCase() === validated.data.familyNameLatin.normalize("NFC").trim().toLocaleLowerCase();
        const sameBirthDate = safeDate(employee.date_of_birth) === validated.data.birthDate;
        if (!sameNames || !sameBirthDate) return { status: 409, error: "Career record identity conflict" };
      }

      let codeCounter = current?.code_counter ?? null;
      if (employeeId && current && codeCounter === null) return { status: 409, error: "Career record conflict" };
      if (!current) {
        codeCounter = await nextCounter(db);
        if (codeCounter === null) return { status: 409, error: "Internal code sequence exhausted" };
      }
      const code = generatedCode(codeCounter, validated.data);
      if (!code) return { status: 400, error: "Invalid fields", fields: ["nin", "birthDate"] };

      const previousInternalCode = employee?.internal_code ?? null;
      if (!employeeId) {
        const firstName = validated.data.firstNameLatin;
        const lastName = validated.data.familyNameLatin;
        const [created] = await db.execute(`INSERT INTO employees
          (employee_number, internal_code, first_name, last_name, employment_status)
          VALUES (?, ?, ?, ?, 'ACTIVE')`, [code, code, firstName, lastName]);
        employeeId = Number(created.insertId);
        employee = await employeeRow(db, employeeId, true);
      } else {
        const oldCode = employee.internal_code;
        const newFirst = validated.data.firstNameLatin;
        const newLast = validated.data.familyNameLatin;
        const number = expectedVersion > 0 && employee.employee_number === oldCode ? code : employee.employee_number;
        await db.execute(`UPDATE employees SET internal_code = ?, employee_number = ?, first_name = ?, last_name = ?
          WHERE employee_id = ?`, [code, number, newFirst, newLast, employeeId]);
        await employeeRow(db, employeeId, true);
        employee = { ...employee, internal_code: code, employee_number: number, first_name: newFirst, last_name: newLast };
      }
      const version = expectedVersion + 1;
      const civilData = { ...validated.data, internalCode: code };
      if (registry) {
        civilData.civilRegistryVerified = true;
        // Historical locations remain readable; newly verified records get the registry place and code.
        for (const key of ["birthWilaya", "birthDaira", "birthCommune"]) {
          if (typeof previousCivil?.[key] === "string") civilData[key] = previousCivil[key];
        }
      }
      await putRecord(db, { employeeId, section, version, data: civilData, reason, userId, protection,
        exists: Boolean(current), ninHmac, socialHmac, codeCounter, formReferenceVersionId: formReferences.versionId });
      await appendAudit(db, { userId, action: expectedVersion ? "UPDATE" : "CREATE", entityType: "CAREER_RECORD",
        entityId: employeeId, ip, description: `RH civil career record ${expectedVersion ? "updated" : "created"}`,
        oldValues: expectedVersion ? { section, version: expectedVersion, ...(!registry ? { internalCode: previousInternalCode } : {}) } : null,
        newValues: { section, version, ...(registry ? { identitySource: "CIVIL_REGISTRY" } : { internalCode: code }) } });
      const { rows, records } = await versionsWithData(db, employeeId, protection);
      return { status: expectedVersion ? 200 : 201, employee: employeeView(employee),
        record: publicRecord(rows[section], protection, employeeId), links: links(employeeId, employee.internal_code, rows), records };
    });
  } catch (error) {
    if (["ER_DUP_ENTRY", "ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error?.code)) return genericConflict;
    throw error;
  }
}

export async function getCareerRecordHistory(pool, { employeeId, userId, ip, page = 1 }, protection) {
  if (!Number.isSafeInteger(employeeId) || employeeId < 1) return { status: 404, error: "Not found" };
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return { status: 400, error: "Invalid history page" };
  return inTransaction(pool, async db => {
    const employee = await employeeRow(db, employeeId);
    if (!employee) return { status: 404, error: "Not found" };
    const [countRows] = await db.execute("SELECT COUNT(*) AS total FROM employee_career_record_revisions WHERE employee_id = ?", [employeeId]);
    const pageSize = 100;
    const offset = (page - 1) * pageSize;
    const [rows] = await db.execute(`SELECT section, version, encrypted_payload, encrypted_reason, actor_user_id, created_at
      FROM employee_career_record_revisions WHERE employee_id = ? ORDER BY created_at DESC, section, version DESC
      LIMIT ? OFFSET ?`, [employeeId, pageSize, offset]);
    const history = rows.map(row => {
      const context = contextFor(employeeId, row.section, row.version);
      const reason = row.encrypted_reason ? protection.decrypt(row.encrypted_reason, { ...context, purpose: "reason" })?.reason || null : null;
      return { section: row.section, version: Number(row.version), data: protection.decrypt(row.encrypted_payload, context),
        reason, updatedBy: row.actor_user_id === null ? null : Number(row.actor_user_id),
        updatedAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at };
    });
    await auditRead(db, { userId, ip, entityType: "CAREER_RECORD_HISTORY", employeeId,
      description: "RH career record history read", details: { revisions: history.length } });
    return { status: 200, history, page, pageSize, total: Number(countRows[0].total) };
  });
}
