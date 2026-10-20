import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { getCareerSupplementReferences, getCareerSupplementRevisions, getCareerSupplements, saveCareerSupplement } from "../server/db/career-supplements.mjs";
import { careerSupplementReferenceData, careerSupplementsWorkbook, supplementFields, supplementReferenceOptions,
  validateCareerSupplement } from "../src/shared/career-supplements.js";

const references = careerSupplementReferenceData;
const optionFor = (kind, name) => supplementReferenceOptions(kind, name, references)[0]?.value || "";
const validData = kind => Object.fromEntries(supplementFields(kind).map(field => [field.name,
  field.type === "select" ? optionFor(kind, field.name) : field.type === "date" ? "2020-01-01" : "Synthetic value"]));
const input = (kind = "termination", extra = {}) => ({ employeeId: 12, kind, data: validData(kind),
  expectedCivilVersion: 2, userId: 9, ...extra });

function fixture() {
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  const civilPayload = protection.encrypt({ firstNameLatin: "Synthetic", familyNameLatin: "Employee", firstNameAr: "Ø§Ø³Ù…",
    familyNameAr: "Ø¹Ø§Ø¦Ù„Ø©", birthDate: "1970-01-01" }, { employeeId: 12, section: "civil", version: 2 });
  const state = { entries: [], revisions: [], audits: [], snapshots: [
    { id: 4, version: 1, source_sha256: careerSupplementsWorkbook.sha256, options_json: JSON.stringify(references) }
  ], activeId: 4 };
  const queries = [];
  const outcomes = [];
  let backup;
  let failAudit = false;
  const db = {
    async beginTransaction() { backup = structuredClone(state); },
    async commit() { outcomes.push("commit"); },
    async rollback() { Object.assign(state, backup); outcomes.push("rollback"); },
    release() {},
    async execute(sql, params = []) {
      queries.push({ sql, params });
      const result = rows => [rows, []];
      if (/FROM employees\s+WHERE/u.test(sql)) return result(params[0] === 12 ? [{ employee_id: 12, employee_number: "EMP-12", internal_code: "000012700101" }] : []);
      if (sql.includes("FROM employee_career_records")) return result([{ version: 2, encrypted_payload: civilPayload }]);
      if (sql.includes("FROM active_career_supplement_reference_snapshot a")) {
        const row = state.snapshots.find(item => item.id === state.activeId);
        return result(row ? [row] : []);
      }
      if (sql.includes("FROM career_supplement_reference_snapshots")) return result(state.snapshots.filter(row => row.id === Number(params[0])));
      if (sql.startsWith("SELECT id FROM employee_career_supplement_entries") && sql.includes("event_fingerprint = ?")) return result(state.entries.filter(row => row.employee_id === params[0] && row.kind === params[1] &&
        Buffer.from(row.event_fingerprint).equals(params[2]) && row.id !== params[3]));
      if (sql.startsWith("INSERT INTO employee_career_supplement_entries")) {
        const [employee_id, kind, version, event_date, encrypted_payload, event_fingerprint, reference_version_id, civil_version, created_by_user_id, updated_by_user_id] = params;
        const id = state.entries.length + 1;
        state.entries.push({ id, employee_id, kind, version, event_date, encrypted_payload, event_fingerprint, reference_version_id, civil_version,
          created_by_user_id, updated_by_user_id, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" });
        return result({ insertId: id });
      }
      if (sql.startsWith("UPDATE employee_career_supplement_entries")) {
        const [version, event_date, encrypted_payload, event_fingerprint, reference_version_id, civil_version, updated_by_user_id, id, employeeId, kind, expected] = params;
        const row = state.entries.find(row => row.id === id && row.employee_id === employeeId && row.kind === kind && row.version === expected);
        if (row) Object.assign(row, { version, event_date, encrypted_payload, event_fingerprint, reference_version_id, civil_version, updated_by_user_id,
          updated_at: "2026-02-01T00:00:00.000Z" });
        return result({ affectedRows: row ? 1 : 0 });
      }
      if (sql.startsWith("INSERT INTO employee_career_supplement_revisions")) {
        const [entry_id, employee_id, kind, version, event_date, encrypted_payload, encrypted_reason, reference_version_id, civil_version, actor_user_id] = params;
        state.revisions.push({ entry_id, employee_id, kind, version, event_date, encrypted_payload, encrypted_reason,
          reference_version_id, civil_version, actor_user_id, created_at: `2026-0${version}-01T00:00:00.000Z` });
        return result({ affectedRows: 1 });
      }
      if (sql.includes("FROM employee_career_supplement_entries")) {
        const rows = sql.includes("WHERE id = ?")
          ? state.entries.filter(row => row.id === Number(params[0]) && row.employee_id === Number(params[1]) && row.kind === params[2])
          : state.entries.filter(row => row.employee_id === Number(params[0]) && row.kind === params[1]);
        if (sql.startsWith("SELECT COUNT")) return result([{ total: rows.length }]);
        return result([...rows].sort((a, b) => Number(a.event_date === null) - Number(b.event_date === null) ||
          String(a.event_date || "").localeCompare(String(b.event_date || "")) || a.id - b.id));
      }
      if (sql.includes("FROM employee_career_supplement_revisions")) {
        const rows = state.revisions.filter(row => row.entry_id === Number(params[0]) && row.employee_id === Number(params[1]) && row.kind === params[2]);
        return result(sql.startsWith("SELECT COUNT") ? [{ total: rows.length }] : [...rows].reverse());
      }
      if (sql.startsWith("INSERT INTO audit_logs")) {
        if (failAudit) throw new Error("forced private audit failure");
        state.audits.push(params); return result({ affectedRows: 1 });
      }
      throw new Error(`Unexpected query ${sql}`);
    }
  };
  return { state, queries, outcomes, protection, pool: { async getConnection() { return db; } },
    failAudits() { failAudit = true; },
    publishReferences() {
      state.activeId = 5;
      state.snapshots.push({ id: 5, version: 2, source_sha256: "a".repeat(64), options_json: JSON.stringify(references) });
    } };
}

test("supplement saves retain workbook-shaped data, encrypted revisions, and civil identity without changing other records", async () => {
  const f = fixture();
  const saved = await saveCareerSupplement(f.pool, input("termination", { data: { ...validData("termination"), decisionNo: "DECISION-1" } }), f.protection);
  assert.equal(saved.status, 201);
  assert.equal(saved.entry.data.decisionNo, "DECISION-1");
  assert.equal(saved.entry.civilVersion, 2);
  const list = await getCareerSupplements(f.pool, { employeeId: 12, kind: "termination", userId: 9 }, f.protection);
  assert.equal(list.employee.id, 12);
  assert.equal(list.employee.firstName, "Synthetic");
  assert.equal(list.civilVersion, 2);
  assert.equal(list.entries.length, 1);
  assert.equal(list.pageSize, 50);
  assert.equal(list.total, 1);
  assert.equal(list.references.active.id, 4);
  assert.equal(f.state.revisions.length, 1);
  assert.ok(f.queries.some(({ sql }) => sql.includes("section = 'civil' FOR UPDATE")));
  assert.ok(!f.queries.some(({ sql }) => /^(?:UPDATE|INSERT INTO) (?:employees|employee_career_records)\b/u.test(sql)));
  assert.ok(!JSON.stringify(f.state.audits).includes("DECISION-1"));
  assert.ok(!JSON.stringify(f.state.entries).includes("DECISION-1"));
  assert.ok(f.queries.some(({ sql, params }) => /ORDER BY event_date IS NULL, event_date ASC, id ASC LIMIT \? OFFSET \?/u.test(sql) &&
    params.at(-2) === 50 && params.at(-1) === 0));
});

test("corrections pin their source snapshot and reject stale civil, entry, and reference versions", async () => {
  const f = fixture();
  const saved = await saveCareerSupplement(f.pool, input(), f.protection);
  f.publishReferences();
  const edit = input("termination", { entryId: saved.entry.id, expectedVersion: 1, reason: "Verified archival decision",
    data: { ...validData("termination"), decisionNo: "CORRECTED" } });
  assert.deepEqual(await saveCareerSupplement(f.pool, { ...edit, expectedCivilVersion: 1 }, f.protection),
    { status: 409, error: "CAREER_SUPPLEMENT_CIVIL_VERSION_CONFLICT" });
  assert.deepEqual(await saveCareerSupplement(f.pool, { ...edit, referenceVersion: 5 }, f.protection),
    { status: 409, error: "CAREER_SUPPLEMENT_REFERENCE_CONFLICT" });
  const corrected = await saveCareerSupplement(f.pool, edit, f.protection);
  assert.equal(corrected.status, 200);
  assert.equal(corrected.entry.version, 2);
  assert.equal(corrected.entry.referenceVersionId, 4);
  assert.equal((await saveCareerSupplement(f.pool, edit, f.protection)).error, "CAREER_SUPPLEMENT_ENTRY_VERSION_CONFLICT");
  assert.equal(f.state.revisions.length, 2);
  assert.ok(!JSON.stringify(f.state).includes(edit.reason));
  const revisions = await getCareerSupplementRevisions(f.pool,
    { employeeId: 12, kind: "termination", entryId: saved.entry.id, userId: 9 }, f.protection);
  assert.deepEqual(revisions.revisions.map(row => row.version), [2, 1]);
  assert.equal(revisions.revisions[0].reason, edit.reason);
});

test("entry ids remain bound to their employee and kind", async () => {
  const f = fixture();
  await saveCareerSupplement(f.pool, input("termination"), f.protection);
  for (const change of [{ employeeId: 13 }, { kind: "training" }]) {
    assert.equal((await saveCareerSupplement(f.pool, input("termination", { ...change, entryId: 1, expectedVersion: 1,
      reason: "Cross record correction" }), f.protection)).status, 404);
    assert.equal((await getCareerSupplementRevisions(f.pool, { employeeId: 12, kind: "termination", entryId: 1, ...change }, f.protection)).status, 404);
  }
  assert.equal(f.state.revisions.length, 1);
});

test("normalized exact duplicate events are rejected without leaking their content", async () => {
  const f = fixture();
  const firstData = { ...validData("termination"), decisionNo: "DECISION-1" };
  await saveCareerSupplement(f.pool, input("termination", { data: firstData }), f.protection);
  const duplicate = await saveCareerSupplement(f.pool, input("termination", { data: firstData }), f.protection);
  assert.deepEqual(duplicate, { status: 409, error: "CAREER_SUPPLEMENT_DUPLICATE" });
  const second = await saveCareerSupplement(f.pool, input("termination", { data: { ...firstData, startDate: "2021-01-01" } }), f.protection);
  assert.equal(second.status, 201);
  const collision = await saveCareerSupplement(f.pool, input("termination", { entryId: second.entry.id, expectedVersion: 1,
    reason: "Duplicate archival correction", data: firstData }), f.protection);
  assert.deepEqual(collision, { status: 409, error: "CAREER_SUPPLEMENT_DUPLICATE" });
  assert.equal(f.state.entries[1].version, 1);
  assert.equal(f.state.revisions.length, 2);
  assert.ok(!JSON.stringify(f.state).includes("DECISION-1"));
});

test("each employee supplement kind validates and persists only its extracted fields", async () => {
  const f = fixture();
  for (const kind of ["termination", "special-case", "training", "qualification"]) {
    const data = validData(kind);
    const checked = validateCareerSupplement(kind, data, { references, birthDate: "1970-01-01", today: "2026-10-20" });
    assert.equal(checked.valid, true, `${kind}: ${JSON.stringify(checked.errors)}`);
    const result = await saveCareerSupplement(f.pool, input(kind, { data }), f.protection);
    assert.equal(result.status, 201, kind);
    assert.deepEqual(Object.keys(result.entry.data), supplementFields(kind).map(field => field.name));
  }
  assert.equal(f.state.entries.length, 4);
});

test("audit failure rolls back new entries and corrections and prevents protected data delivery", async () => {
  const f = fixture();
  await saveCareerSupplement(f.pool, input(), f.protection);
  f.failAudits();
  await assert.rejects(saveCareerSupplement(f.pool, input("termination", { entryId: 1, expectedVersion: 1, reason: "Private correction" }), f.protection),
    /audit failure/u);
  assert.equal(f.state.entries[0].version, 1);
  assert.equal(f.state.revisions.length, 1);
  await assert.rejects(saveCareerSupplement(f.pool, input("training"), f.protection), /audit failure/u);
  assert.equal(f.state.entries.length, 1);
  await assert.rejects(getCareerSupplements(f.pool, { employeeId: 12, kind: "termination" }, f.protection), /audit failure/u);
  assert.deepEqual(f.outcomes.slice(-3), ["rollback", "rollback", "rollback"]);
});

test("supplement encryption binds employee, entry id, kind, revision, and correction reason", () => {
  const f = fixture();
  const context = { employeeId: 12, section: "career-supplement", kind: "termination", recordId: 1, version: 1 };
  const encrypted = f.protection.encrypt({ reason: optionFor("termination", "reason") }, context);
  for (const change of [{ employeeId: 13 }, { recordId: 2 }, { kind: "training" }, { version: 2 }, { purpose: "reason" }]) {
    assert.throws(() => f.protection.decrypt(encrypted, { ...context, ...change }));
  }
  assert.throws(() => f.protection.encrypt({}, { ...context, recordId: undefined }));
});

test("the persisted reference endpoint exposes the immutable workbook lists and audits the read", async () => {
  const f = fixture();
  const result = await getCareerSupplementReferences(f.pool, { userId: 9 }, f.protection);
  assert.equal(result.status, 200);
  assert.equal(result.referenceVersionId, 4);
  assert.equal(result.references.terminationReasons.length, 7);
  assert.equal(result.workbook.sha256, careerSupplementsWorkbook.sha256);
  assert.equal(f.state.audits.length, 1);
  assert.equal(validateCareerSupplement("termination", { ...validData("termination"), reason: result.references.terminationReasons[0].value },
    { references: result.references }).valid, true);
});
