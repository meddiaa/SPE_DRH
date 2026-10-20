import assert from "node:assert/strict";
import test from "node:test";
import { ensureInitialCareerSupplementReferences } from "../server/db/career-supplements.mjs";
import { careerSupplementReferenceData, careerSupplementsWorkbook } from "../src/shared/career-supplements.js";

function poolFixture(active = null, version = 0) {
  const state = { active, version, snapshots: [], writes: [] };
  const db = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql, params = []) {
      state.writes.push({ sql, params });
      if (sql.includes("FROM active_career_supplement_reference_snapshot a")) return [state.active ? [state.active] : [], []];
      if (sql.includes("SELECT COALESCE(MAX(version), 0)")) return [[{ version: state.version }], []];
      if (sql.startsWith("INSERT INTO career_supplement_reference_snapshots")) {
        const row = { id: state.snapshots.length + 1, version: params[0], source_sha256: params[1], options_json: params[2] };
        state.snapshots.push(row); state.version = Number(params[0]);
        return [{ insertId: row.id }, []];
      }
      if (sql.startsWith("INSERT INTO active_career_supplement_reference_snapshot")) {
        const row = state.snapshots.find(item => item.id === Number(params[0]));
        state.active = { ...row }; return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("INSERT INTO audit_logs")) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected query ${sql}`);
    }
  };
  return { state, pool: { async getConnection() { return db; } } };
}

test("reference initialization seeds version one only when no active snapshot exists", async () => {
  const f = poolFixture();
  const result = await ensureInitialCareerSupplementReferences(f.pool);
  assert.equal(result.id, 1);
  assert.equal(result.version, 1);
  assert.equal(result.sourceSha256, careerSupplementsWorkbook.sha256);
  assert.equal(result.data.terminationReasons.length, 7);
  assert.equal(f.state.active.id, 1);
  assert.equal(f.state.snapshots.length, 1);
  assert.ok(f.state.writes.some(({ sql }) => sql.startsWith("INSERT INTO audit_logs")));
});

test("existing active reference snapshots remain pinned and an unapproved workbook change fails closed", async () => {
  const active = { id: 2, version: 2, source_sha256: careerSupplementsWorkbook.sha256,
    options_json: JSON.stringify(Object.fromEntries(Object.entries(careerSupplementReferenceData).reverse())) };
  const same = poolFixture(active, 2);
  const result = await ensureInitialCareerSupplementReferences(same.pool);
  assert.equal(result.id, active.id);
  assert.equal(same.state.writes.some(({ sql }) => /INSERT INTO (?:career_supplement_reference_snapshots|active_career_supplement_reference_snapshot|audit_logs)/u.test(sql)), false);

  const changed = poolFixture({ ...active, source_sha256: "a".repeat(64) }, 2);
  await assert.rejects(ensureInitialCareerSupplementReferences(changed.pool), /requires approval/u);
  assert.equal(changed.state.writes.some(({ sql }) => /INSERT INTO (?:career_supplement_reference_snapshots|active_career_supplement_reference_snapshot)/u.test(sql)), false);
});
