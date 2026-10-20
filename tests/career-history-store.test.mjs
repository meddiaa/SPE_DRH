import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { getCareerHistory, getCareerHistoryRevisions, saveCareerHistory } from "../server/db/career-history.mjs";
import { workbookCareerReferences } from "../src/features/hr/career-workbook-logic.js";
import { careerReferenceFingerprint, validateCareerReferenceData } from "../server/lib/career-reference-validation.mjs";

const references = validateCareerReferenceData(workbookCareerReferences).data;
const rank = references.rankCategoryTable[0].rank;
const input = (extra = {}) => ({ employeeId: 12, kind: "rank", data: { rank, appointmentDate: "2020-01-01" },
  expectedCivilVersion: 2, userId: 9, ...extra });

function fixture() {
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  const civilPayload = protection.encrypt({ firstNameLatin: "Example", familyNameLatin: "Synthetic", birthDate: "1970-01-01" },
    { employeeId: 12, section: "civil", version: 2 });
  const state = { entries: [], revisions: [], audits: [] };
  const queries = [];
  const outcomes = [];
  let backup;
  let failAudit = false;
  let failUnique = false;
  let activeId = 4;
  const snapshots = new Map([[4, references]]);
  const db = {
    async beginTransaction() { backup = structuredClone(state); },
    async commit() { outcomes.push("commit"); },
    async rollback() { Object.assign(state, backup); outcomes.push("rollback"); },
    release() {},
    async execute(sql, params = []) {
      queries.push({ sql, params });
      const result = rows => [rows, []];
      if (failUnique && /^(?:INSERT INTO|UPDATE) employee_career_history_entries\b/u.test(sql)) {
        throw Object.assign(new Error("Private duplicate key details"), { code: "ER_DUP_ENTRY" });
      }
      if (sql.includes("FROM employees WHERE")) return result(params[0] === 12 ? [{ employee_id: 12, internal_code: "000001700123" }] : []);
      if (sql.includes("FROM employee_career_records")) return result([{ version: 2, encrypted_payload: civilPayload }]);
      if (sql.includes("FROM active_career_reference_snapshot")) return result([{ snapshot_id: activeId }]);
      const ref = snapshots.get(Number(params[0]));
      if (sql.includes("FROM career_reference_snapshots")) return result(ref ? [{ id: params[0], version: params[0], source: "supplied-workbook",
        status: "PROVISIONAL", effective_from: "2020-01-01", fingerprint: careerReferenceFingerprint(ref) }] : []);
      if (sql.includes("FROM career_reference_grade_index_rows")) return result(ref.gradeIndexTable.map(row => ({ group_name: row.group,
        category_label: String(row.category), numeric_category: Number.isInteger(row.category) ? row.category : null, minimum_index: row.minimumIndex,
        ...Object.fromEntries(row.steps.map((value, i) => [`step_${i}`, value])) })));
      if (sql.includes("FROM career_reference_seniority_headers")) return result(ref.seniorityHeaders.map(label => ({ label })));
      if (sql.includes("FROM career_reference_seniority_index_rows")) return result(ref.seniorityIndexTable.map(row => ({ category: row.category,
        ...Object.fromEntries(row.values.map((value, i) => [`value_${i}`, value])) })));
      if (sql.includes("FROM career_reference_senior_position_allowances")) return result(ref.seniorPositionAllowanceTable);
      if (sql.includes("FROM career_reference_rank_categories")) return result(ref.rankCategoryTable.map(row => ({ rank_name: row.rank, category: row.category })));
      if (sql.includes("FROM career_reference_senior_function_categories")) return result(ref.seniorFunctionCategoryTable.map(row => ({ function_name: row.function, category: row.category })));
      if (sql.startsWith("INSERT INTO employee_career_history_entries")) {
        const [employee_id, kind, version, event_date, encrypted_payload, reference_version_id, civil_version, created_by_user_id, updated_by_user_id, event_fingerprint] = params;
        const id = state.entries.length + 1;
        state.entries.push({ id, employee_id, kind, version, event_date, encrypted_payload, reference_version_id, civil_version,
          created_by_user_id, updated_by_user_id, event_fingerprint, created_at: "2026-01-01", updated_at: "2026-01-01" });
        return result({ insertId: id });
      }
      if (sql.startsWith("UPDATE employee_career_history_entries")) {
        const [version, event_date, encrypted_payload, reference_version_id, civil_version, updated_by_user_id, event_fingerprint, id, employeeId, kind, expected] = params;
        const row = state.entries.find(row => row.id === id && row.employee_id === employeeId && row.kind === kind && row.version === expected);
        if (row) Object.assign(row, { version, event_date, encrypted_payload, reference_version_id, civil_version, updated_by_user_id, event_fingerprint });
        return result({ affectedRows: row ? 1 : 0 });
      }
      if (sql.startsWith("INSERT INTO employee_career_history_revisions")) {
        const [entry_id, employee_id, kind, version, encrypted_payload, encrypted_reason, reference_version_id, civil_version, actor_user_id] = params;
        state.revisions.push({ entry_id, employee_id, kind, version, encrypted_payload, encrypted_reason, reference_version_id, civil_version, actor_user_id });
        return result({ affectedRows: 1 });
      }
      if (sql.includes("FROM employee_career_history_entries")) {
        if (sql.includes("event_fingerprint = ?")) return result(state.entries.filter(row => row.employee_id === params[0] && row.kind === params[1] &&
          Buffer.from(row.event_fingerprint).equals(params[2]) && row.id !== params[3]));
        const byId = sql.includes("WHERE id = ?");
        const rows = state.entries.filter(row => byId ? row.id === params[0] && row.employee_id === params[1] && row.kind === params[2] :
          row.employee_id === params[0] && row.kind === params[1]);
        if (sql.startsWith("SELECT COUNT")) return result([{ total: rows.length }]);
        return result([...rows].sort((a, b) => a.event_date.localeCompare(b.event_date) || a.id - b.id));
      }
      if (sql.includes("FROM employee_career_history_revisions")) {
        const rows = state.revisions.filter(row => row.entry_id === params[0] && row.employee_id === params[1] && row.kind === params[2]);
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
    failUniqueWrites() { failUnique = true; },
    publishReferences() {
      activeId = 5;
      snapshots.set(5, { ...references, rankCategoryTable: references.rankCategoryTable.map(row => row.rank === rank ? { ...row, category: row.category === 1 ? 2 : 1 } : row) });
    } };
}

test("career history adds backdated rows without changing employee or dossier, preserving encrypted revisions and safe audits", async () => {
  const f = fixture();
  const later = await saveCareerHistory(f.pool, input(), f.protection);
  const earlier = await saveCareerHistory(f.pool, input({ data: { rank, appointmentDate: "2010-01-01" } }), f.protection);
  assert.equal(later.status, 201);
  assert.equal(earlier.status, 201);
  const list = await getCareerHistory(f.pool, { employeeId: 12, kind: "rank", userId: 9 }, f.protection);
  assert.deepEqual(list.entries.map(row => row.id), [earlier.entry.id, later.entry.id]);
  assert.equal(list.civilVersion, 2);
  assert.equal(list.pageSize, 50);
  assert.equal(list.total, 2);
  assert.equal(f.state.revisions.length, 2);
  assert.ok(f.queries.some(({ sql }) => sql.includes("section = 'civil' FOR UPDATE")));
  assert.ok(!f.queries.some(({ sql }) => /^(?:UPDATE|INSERT INTO) (?:employees|employee_career_records)\b/u.test(sql)));
  assert.ok(!JSON.stringify(f.state.audits).includes(rank));
  assert.ok(!JSON.stringify(f.state.entries).includes(rank));
  assert.ok(f.queries.some(({ sql, params }) => /ORDER BY event_date ASC, id ASC LIMIT \? OFFSET \?/u.test(sql) && params.at(-2) === 50 && params.at(-1) === 0));
});

test("history corrections pin original reference snapshot and reject stale civil, entry or reference versions", async () => {
  const f = fixture();
  const saved = await saveCareerHistory(f.pool, input(), f.protection);
  const originalCategory = saved.entry.data.category;
  f.publishReferences();
  const edit = input({ entryId: saved.entry.id, expectedVersion: 1, reason: "Synthetic correction", data: { rank, appointmentDate: "2019-01-01", category: 999 } });
  assert.equal((await saveCareerHistory(f.pool, { ...edit, expectedCivilVersion: 1 }, f.protection)).status, 409);
  assert.equal((await saveCareerHistory(f.pool, { ...edit, referenceVersion: 5 }, f.protection)).status, 409);
  const corrected = await saveCareerHistory(f.pool, edit, f.protection);
  assert.equal(corrected.status, 200);
  assert.equal(corrected.entry.version, 2);
  assert.equal(corrected.entry.referenceVersionId, 4);
  assert.equal(corrected.entry.data.category, originalCategory);
  assert.equal((await saveCareerHistory(f.pool, edit, f.protection)).status, 409);
  assert.equal(f.state.revisions.length, 2);
  assert.ok(!JSON.stringify(f.state).includes(edit.reason));
  const revisions = await getCareerHistoryRevisions(f.pool, { employeeId: 12, kind: "rank", entryId: 1, userId: 9 }, f.protection);
  assert.deepEqual(revisions.revisions.map(row => row.version), [2, 1]);
  assert.equal(revisions.revisions[0].reason, edit.reason);
});

test("cross kind and cross employee entry ids cannot be edited or read as revisions", async () => {
  const f = fixture();
  await saveCareerHistory(f.pool, input(), f.protection);
  for (const change of [{ employeeId: 13 }, { kind: "senior-position" }]) {
    const result = await saveCareerHistory(f.pool, input({ ...change, entryId: 1, expectedVersion: 1, reason: "Correction attempt" }), f.protection);
    assert.equal(result.status, 404);
    assert.equal((await getCareerHistoryRevisions(f.pool, { employeeId: 12, kind: "rank", entryId: 1, ...change }, f.protection)).status, 404);
  }
  assert.equal(f.state.revisions.length, 1);
});

test("failed history write and read audits roll back and prevent protected data delivery", async () => {
  const f = fixture();
  await saveCareerHistory(f.pool, input(), f.protection);
  f.failAudits();
  await assert.rejects(saveCareerHistory(f.pool, input({ entryId: 1, expectedVersion: 1, reason: "Private correction" }), f.protection), /audit failure/u);
  assert.equal(f.state.entries[0].version, 1);
  assert.equal(f.state.revisions.length, 1);
  await assert.rejects(saveCareerHistory(f.pool, input({ data: { rank, appointmentDate: "2015-01-01" } }), f.protection), /audit failure/u);
  assert.equal(f.state.entries.length, 1);
  await assert.rejects(getCareerHistory(f.pool, { employeeId: 12, kind: "rank" }, f.protection), /audit failure/u);
  assert.deepEqual(f.outcomes.slice(-3), ["rollback", "rollback", "rollback"]);
});

test("history encryption binds employee, entry id, kind, revision and reason", () => {
  const { protection } = fixture();
  const context = { employeeId: 12, section: "career-history", kind: "rank", recordId: 1, version: 1 };
  const encrypted = protection.encrypt({ rank }, context);
  for (const change of [{ employeeId: 13 }, { recordId: 2 }, { kind: "senior-position" }, { version: 2 }, { purpose: "reason" }]) {
    assert.throws(() => protection.decrypt(encrypted, { ...context, ...change }));
  }
  assert.throws(() => protection.encrypt({}, { ...context, recordId: undefined }));
});

test("duplicate normalized events and corrections that duplicate another row are rejected before writing", async () => {
  const f = fixture();
  await saveCareerHistory(f.pool, input(), f.protection);
  f.publishReferences();
  const duplicate = await saveCareerHistory(f.pool, input({ data: { rank: ` ${rank} `, appointmentDate: "2020-01-01", category: 999 } }), f.protection);
  assert.deepEqual(duplicate, { status: 409, error: "Career history duplicate" });
  assert.equal(f.state.entries.length, 1);
  assert.equal(f.state.revisions.length, 1);
  const second = await saveCareerHistory(f.pool, input({ data: { rank, appointmentDate: "2010-01-01" } }), f.protection);
  assert.equal(second.status, 201);
  const collision = await saveCareerHistory(f.pool, input({ entryId: second.entry.id, expectedVersion: 1, reason: "Correction collision" }), f.protection);
  assert.equal(collision.status, 409);
  assert.equal(f.state.entries[1].version, 1);
  assert.equal(f.state.revisions.length, 2);
  const correction = await saveCareerHistory(f.pool, input({ entryId: second.entry.id, expectedVersion: 1, reason: "Valid correction",
    data: { rank, appointmentDate: "2011-01-01" } }), f.protection);
  assert.equal(correction.status, 200);
  assert.equal(correction.entry.version, 2);
  const audit = JSON.parse(f.state.audits.at(-1)[9]);
  assert.match(audit.workbookSha256, /^[a-f0-9]{64}$/u);
  assert.equal(audit.schemaVersion, 1);
  assert.equal(audit.event_fingerprint, undefined);
});

test("database duplicate constraints roll back corrections and return a generic conflict", async () => {
  const f = fixture();
  await saveCareerHistory(f.pool, input(), f.protection);
  f.failUniqueWrites();
  const result = await saveCareerHistory(f.pool, input({ entryId: 1, expectedVersion: 1, reason: "Synthetic correction",
    data: { rank, appointmentDate: "2015-01-01" } }), f.protection);
  assert.deepEqual(result, { status: 409, error: "Career history duplicate" });
  assert.equal(f.state.entries[0].version, 1);
  assert.equal(f.state.revisions.length, 1);
  assert.equal(f.outcomes.at(-1), "rollback");
});
