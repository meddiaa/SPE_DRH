import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { listCareerRecords } from "../server/db/career-records.mjs";

function fixture({ count = 30, auditFails = false } = {}) {
  const calls = [], audits = [];
  const db = { async beginTransaction() { calls.push("begin"); }, async commit() { calls.push("commit"); },
    async rollback() { calls.push("rollback"); }, release() { calls.push("release"); },
    async execute(sql, params) {
      calls.push(sql);
      if (sql.startsWith("SELECT COUNT")) return [[{ total: count }], []];
      if (sql.startsWith("SELECT e.employee_id")) {
        assert.match(sql, /LIMIT \? OFFSET \?/u);
        assert.deepEqual(params.slice(-2), [1001, 0]);
        assert.ok(params.includes("0001"), "User filters are parameterized");
        return [Array.from({ length: count }, (_, i) => ({ employee_id: i + 1, first_name: "Synthetic", last_name: "Employee",
          version: 2, encrypted_payload: JSON.stringify({ nin: "000000000000000001", socialSecurityNumber: "75000000000001" }) })), []];
      }
      if (sql.startsWith("INSERT INTO audit_logs")) {
        if (auditFails) throw Error("audit failed");
        audits.push(params); return [{ affectedRows: 1 }, []];
      }
      throw Error("Unexpected query");
    } };
  return { pool: { async getConnection() { return db; } }, calls, audits };
}
const protection = { decrypt: value => JSON.parse(value) };
const args = { section: "civil", name: "0001", page: 4, userId: 9 };
test("register export includes all filtered rows, not the current UI page, and commits an output checksum audit", async () => {
  const { pool, calls, audits } = fixture();
  const result = await listCareerRecords(pool, args, protection, { lang: "ar", render: rows => Buffer.from(JSON.stringify(rows)) });
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.body).length, 30);
  const audit = JSON.parse(audits[0][9]);
  assert.equal(audit.results, 30); assert.equal(audits[0][2], "CAREER_REGISTER_EXPORT");
  assert.equal(audit.sha256, createHash("sha256").update(result.body).digest("hex"));
  assert.doesNotMatch(JSON.stringify(audit), /000000000000000001|75000000000001/u);
  assert.deepEqual(calls.slice(-2), ["commit", "release"]);
});
test("oversized filtered register is refused before decrypting or generating an incomplete file", async () => {
  const { pool, calls, audits } = fixture({ count: 1001 });
  const result = await listCareerRecords(pool, args, { decrypt() { throw Error("Must not decrypt"); } },
    { lang: "en", render() { throw Error("Must not render"); } });
  assert.deepEqual(result, { status: 409, error: "EXPORT_TOO_LARGE", limit: 1000 });
  assert.equal(audits.length, 0); assert.equal(calls.some(sql => sql.startsWith("SELECT e.employee_id")), false);
});
test("a generated export is not returned if its audit fails", async () => {
  const { pool, calls } = fixture({ auditFails: true });
  await assert.rejects(listCareerRecords(pool, args, protection, { lang: "fr", render: () => Buffer.from("private") }), /audit failed/u);
  assert.ok(calls.includes("rollback")); assert.equal(calls.includes("commit"), false);
});

test("exports include a thousand filtered rows without truncation", async () => {
  const { pool } = fixture({ count: 1000 });
  const result = await listCareerRecords(pool, args, protection, { lang: "fr", render: rows => Buffer.from(JSON.stringify(rows)) });
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.body).length, 1000);
});
