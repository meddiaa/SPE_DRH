import assert from "node:assert/strict";
import test from "node:test";
import { cleanupObsoleteTables, parseCleanupArgs, obsoleteTableAllowlist } from "../server/db/cleanup-obsolete.mjs";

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
  assert.deepEqual(parseCleanupArgs([]), { apply: false, tables: [...obsoleteTableAllowlist] });
  assert.deepEqual(parseCleanupArgs(["--apply", "--allow=account_applications"]), { apply: true, tables: ["account_applications"] });
  for (const args of [["--apply"], ["--apply", "--allow=account_applications,account_applications"],
    ["--apply", "--allow=audit_logs"], ["--allow=schema_migrations"], ["--force"]]) {
    assert.throws(() => parseCleanupArgs(args));
  }
});

test("retired payroll cleanup understands dependencies and never deletes populated tables", async () => {
  const tables = ["payslips", "payroll_elements", "payroll_records", "payroll_periods"];
  assert.deepEqual(parseCleanupArgs([`--allow=${tables.join(",")}`]).tables, tables);
  const references = { payslips: "payroll_records", payroll_elements: "payroll_records", payroll_records: "payroll_periods" };
  for (const populated of [false, true]) {
    const remaining = new Set(tables), drops = [];
    const db = { async query(sql) {
      if (sql === "SELECT DATABASE() AS schema_name") return [[{ schema_name: "fixture" }]];
      const count = /^SELECT COUNT\(\*\) AS total FROM `([a-z_]+)`$/u.exec(sql);
      if (count) return [[{ total: populated && count[1] === "payroll_records" ? 1 : 0 }]];
      if (sql.startsWith("LOCK TABLES") || sql === "UNLOCK TABLES") return [[]];
      const drop = /^DROP TABLE `([a-z_]+)`$/u.exec(sql);
      if (drop) {
        assert.ok(!Object.entries(references).some(([child, parent]) => parent === drop[1] && remaining.has(child)));
        drops.push(drop[1]); remaining.delete(drop[1]); return [[]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }, async execute(sql, params) {
      if (sql.startsWith("INSERT INTO audit_logs")) return [{}];
      if (sql.includes("table_name = 'schema_migrations'")) return [[{ total: 1 }]];
      if (sql.includes("table_type = 'BASE TABLE'")) return [[{ total: remaining.has(params[1]) ? 1 : 0 }]];
      if (sql.includes("key_column_usage")) return [Object.entries(references)
        .filter(([child, parent]) => parent === params[1] && remaining.has(child))
        .map(([child]) => ({ table_name: child, table_schema: "fixture", constraint_name: "fixture_fk" }))];
      throw new Error(`Unexpected execute: ${sql}`);
    }, async getConnection() { return { query: db.query, execute: db.execute, release() {} }; } };
    const result = await cleanupObsoleteTables(db, { tables: [...tables].reverse(), apply: true });
    assert.deepEqual(drops, populated ? [] : tables);
    assert.deepEqual(result.applied, drops);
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
