import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import mysql from "mysql2/promise";
import { migrate, assertMigrated } from "../server/db/migrate.mjs";
import { cleanupObsoleteTables } from "../server/db/cleanup-obsolete.mjs";
import { createPortalServer } from "../server/server.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";

test("retired module cleanup preserves data, dependencies and audits on real MySQL", {
  skip: process.env.TEST_DB_PASSWORD === undefined || !process.env.TEST_DB_USER ? "Set isolated TEST_DB credentials" : false
}, async t => {
  const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
  assert.ok(["127.0.0.1", "localhost"].includes(config.host) && config.port !== 3306, "Use a separate local test instance");
  const schema = `spe_retirement_${randomBytes(10).toString("hex")}`;
  const external = `${schema}_external`;
  const admin = await mysql.createConnection(config);
  let db, server;
  const tables = ["payslips", "payroll_elements", "payroll_records", "payroll_periods"];
  try {
    await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4`);
    await admin.query(`CREATE DATABASE \`${external}\` CHARACTER SET utf8mb4`);
    db = mysql.createPool({ ...config, database: schema, timezone: "Z" });
    await migrate(db);
    assert.equal((await db.query("SELECT COUNT(*) AS n FROM permissions WHERE permission_code='payroll.view'"))[0][0].n, 0);
    const auditCount = async () => (await db.query("SELECT COUNT(*) AS n FROM audit_logs"))[0][0].n;
    await t.test("populated group is retained before any DDL", async () => {
      await db.query("INSERT INTO payroll_periods (year, month) VALUES (2025, 1)");
      const result = await cleanupObsoleteTables(db, { tables, apply: true });
      assert.equal(result.applied.length, 0);
      assert.equal(result.blocked[0].table, "payroll_periods");
      assert.equal((await db.query("SELECT COUNT(*) AS n FROM payroll_periods"))[0][0].n, 1);
      await db.query("DELETE FROM payroll_periods");
    });
    await t.test("cross-schema dependencies block cleanup, even for an empty table", async () => {
      await admin.query(`CREATE TABLE \`${external}\`.payroll_elements (id BIGINT, FOREIGN KEY (id) REFERENCES \`${schema}\`.payslips(payslip_id))`);
      const result = await cleanupObsoleteTables(db, { tables, apply: true });
      assert.equal(result.applied.length, 0);
      assert.equal(result.blocked[0].inboundForeignKeys[0].schema, external);
      await admin.query(`DROP TABLE \`${external}\`.payroll_elements`);
    });
    await t.test("locked recount preserves a concurrent insert while empty children retire", async () => {
      const guarded = { query: (...args) => db.query(...args), execute: (...args) => db.execute(...args),
        async getConnection() {
          const connection = await db.getConnection();
          return { execute: (...args) => connection.execute(...args), release: () => connection.release(),
            async query(sql, ...args) {
              if (sql === "LOCK TABLES `payroll_periods` WRITE") await db.query("INSERT INTO payroll_periods (year, month) VALUES (2025, 2)");
              return connection.query(sql, ...args);
            } };
        } };
      const result = await cleanupObsoleteTables(guarded, { tables: [...tables].reverse(), apply: true });
      assert.deepEqual(result.applied, tables.slice(0, 3));
      assert.equal(result.blocked[0].rows, 1);
      assert.equal((await db.query("SELECT month FROM payroll_periods"))[0][0].month, 2);
      await db.query("DELETE FROM payroll_periods");
    });
    const before = await auditCount();
    assert.deepEqual((await cleanupObsoleteTables(db, { tables, apply: true })).applied, ["payroll_periods"]);
    assert.equal(await auditCount(), before + 2);
    await assertMigrated(db);
    await t.test("the portal starts without legacy tables and retired endpoints/files return 404", async () => {
      server = await createPortalServer({ database: db, seedDemo: false, logger() {}, personnelProtection:
        createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") }) });
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      const base = `http://127.0.0.1:${server.address().port}`;
      for (const path of ["/api/hr/payroll/periods", "/api/hr/payroll/records/1", "/api/hr/payroll/periods/2025-01/records",
        "/src/features/hr/payroll-controller.js", "/src/demo/payroll.js"]) {
        assert.equal((await fetch(`${base}${path}`)).status, 404, path);
      }
      assert.equal((await fetch(base)).status, 200);
    });
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    if (db) await db.end();
    await admin.query(`DROP DATABASE IF EXISTS \`${external}\``);
    await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``);
    await admin.end();
  }
});
