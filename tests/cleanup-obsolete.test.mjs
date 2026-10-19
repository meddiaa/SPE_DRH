import assert from "node:assert/strict";
import test from "node:test";
import { cleanupObsoleteTables, parseCleanupArgs } from "../server/db/cleanup-obsolete.mjs";

function fakeDb({ exists = true, rows = 0, rowsAfterLock = rows, foreignKeys = [] } = {}) {
  const calls = [];
  let tableExists = exists;
  let locked = false;
  const db = { calls, async query(sql) {
    calls.push({ sql });
    if (sql === "SELECT DATABASE() AS schema_name") return [[{ schema_name: "fixture" }]];
    if (sql === "SELECT COUNT(*) AS total FROM `account_applications`") return [[{ total: locked ? rowsAfterLock : rows }]];
    if (sql === "LOCK TABLES `account_applications` WRITE") { locked = true; return [{}]; }
    if (sql === "UNLOCK TABLES") { locked = false; return [{}]; }
    if (sql === "DROP TABLE `account_applications`") { tableExists = false; return [{}]; }
    throw new Error(`Unexpected query: ${sql}`);
  }, async execute(sql, params) {
    calls.push({ sql, params });
    if (sql.startsWith("INSERT INTO audit_logs")) return [{ affectedRows: 1 }];
    if (sql.includes("table_name = 'schema_migrations'")) return [[{ total: 1 }]];
    if (sql.includes("table_type = 'BASE TABLE'")) return [[{ total: tableExists ? 1 : 0 }]];
    if (sql.includes("key_column_usage")) return [foreignKeys];
    throw new Error(`Unexpected execute: ${sql}`);
  }, async getConnection() {
    return { query: async (sql, params) => db.query(sql, params),
      execute: async (sql, params) => db.execute(sql, params), release() { calls.push({ sql: "RELEASE CONNECTION" }); } };
  } };
  return db;
}

test("cleanup CLI defaults to dry run and apply requires the exact allowlist", () => {
  assert.deepEqual(parseCleanupArgs([]), { apply: false, tables: ["account_applications"] });
  assert.deepEqual(parseCleanupArgs(["--apply", "--allow=account_applications"]), { apply: true, tables: ["account_applications"] });
  for (const args of [["--apply"], ["--apply", "--allow=account_applications,account_applications"],
    ["--apply", "--allow=audit_logs"], ["--allow=schema_migrations"], ["--force"]]) {
    assert.throws(() => parseCleanupArgs(args));
  }
});

test("dry run inspects the candidate and performs no DDL", async () => {
  const db = fakeDb();
  const result = await cleanupObsoleteTables(db, { tables: ["account_applications"] });
  assert.deepEqual(result.applied, []);
  assert.equal(result.inspected[0].rows, 0);
  assert.ok(!db.calls.some(call => call.sql.startsWith("DROP TABLE")));
});

test("cleanup refuses populated or FK-referenced tables without dropping them", async t => {
  for (const options of [{ rows: 1 }, { foreignKeys: [{ table_name: "employee_profiles", constraint_name: "fk_test" }] }]) {
    await t.test(JSON.stringify(options), async () => {
      const db = fakeDb(options);
      const result = await cleanupObsoleteTables(db, { tables: ["account_applications"], apply: true });
      assert.equal(result.blocked.length, 1);
      assert.ok(!db.calls.some(call => call.sql.startsWith("DROP TABLE")));
    });
  }
});

test("locked recount catches a concurrent insert and preserves its row", async () => {
  const db = fakeDb({ rows: 0, rowsAfterLock: 2 });
  const result = await cleanupObsoleteTables(db, { tables: ["account_applications"], apply: true });
  assert.equal(result.blocked[0].rows, 2);
  assert.ok(!db.calls.some(call => call.sql === "DROP TABLE `account_applications`"));
  assert.ok(db.calls.some(call => call.sql === "LOCK TABLES `account_applications` WRITE"));
  assert.ok(db.calls.some(call => call.sql === "UNLOCK TABLES"));
  assert.equal(db.calls.filter(call => call.sql.startsWith("INSERT INTO audit_logs")).length, 2);
});

test("apply drops only an empty unreferenced allowlisted table and verifies the result", async () => {
  const db = fakeDb();
  const trace = [];
  const result = await cleanupObsoleteTables(db, { tables: ["account_applications"], apply: true, log: event => trace.push(event.event) });
  assert.deepEqual(result.applied, ["account_applications"]);
  assert.deepEqual(trace, ["obsolete_table_drop_started", "obsolete_table_drop_completed"]);
  assert.equal(db.calls.filter(call => call.sql.startsWith("INSERT INTO audit_logs")).length, 2);
  assert.ok(db.calls.some(call => call.sql === "LOCK TABLES `account_applications` WRITE"));
  assert.ok(db.calls.some(call => call.sql === "DROP TABLE `account_applications`"));
});

test("cleanup never permits protected migration or audit history tables", async () => {
  const db = fakeDb();
  await assert.rejects(() => cleanupObsoleteTables(db, { tables: ["audit_logs"], apply: true }), /allowlisted/u);
  assert.ok(!db.calls.some(call => call.sql.startsWith("DROP TABLE")));
});
