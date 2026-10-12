import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { openDatabase } from "../server/db/mysql.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { createPayrollFeature } from "../server/features/payroll.mjs";

const requiredTestEnv = ["TEST_DB_USER", "TEST_DB_PASSWORD"];
const missing = requiredTestEnv.filter(key => process.env[key] === undefined);
const schemaPattern = /^spe_payroll_[a-f0-9]{32}$/u;
let schemaName;
let pool;
let adminConnection;

function responseRecorder() {
  return {
    status: null, headers: {}, body: null,
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; },
    end(body) { this.body = body ? JSON.parse(body) : null; }
  };
}

test("payroll API reads persisted periods, paged identities, exact amounts and payslip metadata", {
  skip: missing.length ? "set TEST_DB_USER and TEST_DB_PASSWORD (and optional TEST_DB_HOST/TEST_DB_PORT) for a disposable MySQL test server; credentials need CREATE/DROP DATABASE; no DB_NAME or app .env credentials are read" : false
}, async () => {
  const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
  schemaName = `spe_payroll_${randomUUID().replaceAll("-", "")}`;
  assert.match(schemaName, schemaPattern);
  adminConnection = await mysql.createConnection(config);
  try {
    await adminConnection.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = await openDatabase({ ...config, database: schemaName, timezone: "Z", connectionLimit: 8 });
    await migrate(pool);
    await seedDevelopment(pool);
    const [[employee]] = await pool.execute("SELECT employee_id FROM employees WHERE employee_number = ?", ["EMP-00002"]);
    const [[hr]] = await pool.execute("SELECT user_id FROM users WHERE username = ?", ["rh@example.com"]);
    const [periodInsert] = await pool.execute("INSERT INTO payroll_periods (year, month, status) VALUES (?, ?, ?)", [2098, 7, "VALIDATED"]);
    const periodId = periodInsert.insertId;
    const [recordInsert] = await pool.execute(`INSERT INTO payroll_records
      (employee_id, payroll_period_id, base_salary, total_allowances, total_deductions, gross_salary, net_salary, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [employee.employee_id, periodId, "9007199254740.11", "100.02", "0.13", "9007199254840.13", "9007199254839.99", "PAID"]);
    await pool.execute("INSERT INTO payroll_elements (payroll_record_id, element_name, element_type, amount) VALUES (?, ?, ?, ?)",
      [recordInsert.insertId, "Persisted element", "ALLOWANCE", "100.02"]);
    await pool.execute("INSERT INTO payslips (payroll_record_id, reference_number, generated_at, file_path, version) VALUES (?, ?, ?, ?, ?)",
      [recordInsert.insertId, "PAY-TEST-2098-07-01", "2098-08-02 03:04:05", "private/should-not-leak.pdf", 4]);
    await pool.execute("INSERT INTO payslips (payroll_record_id, reference_number, generated_at, file_path, version) VALUES (?, ?, ?, ?, ?)",
      [recordInsert.insertId, "PAY-TEST-2098-07-02", "2098-08-03 03:04:05", "private/also-private.pdf", 5]);

    const auth = {
      async getSession(request) { return { session: { user: { role: "hr", permissions: ["payroll.view"] }, userId: hr.user_id } }; },
      hasPermission(session, permission) { return session.session.user.permissions.includes(permission); }
    };
    const feature = createPayrollFeature(auth, pool);
    async function get(url) {
      const response = responseRecorder();
      const request = { method: "GET", url, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
      const pathname = new URL(url, "http://localhost").pathname;
      assert.equal(await feature.handle(request, response, pathname), true);
      return response;
    }

    const periods = await get("/api/hr/payroll/periods");
    assert.equal(periods.status, 200);
    assert.deepEqual(periods.body.periods, [{ id: "2098-07", year: 2098, month: 7, status: "VALIDATED" }]);

    const records = await get("/api/hr/payroll/periods/2098-07/records?page=1&q=EMP-00002");
    assert.equal(records.status, 200);
    assert.equal(records.body.records.length, 1);
    assert.deepEqual(records.body.records[0], { id: String(recordInsert.insertId), employeeNumber: "EMP-00002",
      name: "Agent RH", status: "PAID" });
    assert.equal(JSON.stringify(records.body).includes("900719925"), false, "list does not expose money");

    const detail = await get(`/api/hr/payroll/records/${recordInsert.insertId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.record.amounts.baseSalary, "9007199254740.11", "DECIMAL remains exact as a string");
    assert.equal(detail.body.record.amounts.netSalary, "9007199254839.99");
    assert.deepEqual(detail.body.record.payslip.map(item => item.reference), ["PAY-TEST-2098-07-02", "PAY-TEST-2098-07-01"]);
    assert.equal(JSON.stringify(detail.body).includes("file_path"), false);
    assert.equal(JSON.stringify(detail.body).includes("private/"), false);
    const [audits] = await pool.execute(`SELECT entity_type, action_type FROM audit_logs
      WHERE user_id = ? AND entity_type IN ('PAYROLL_PERIODS', 'PAYROLL_RECORDS', 'PAYROLL_RECORD') ORDER BY audit_id`, [hr.user_id]);
    assert.deepEqual(audits.map(row => [row.entity_type, row.action_type]), [
      ["PAYROLL_PERIODS", "READ"], ["PAYROLL_RECORDS", "READ"], ["PAYROLL_RECORD", "READ"]
    ]);
  } finally {
    try {
      if (pool) await pool.end();
    } finally {
      if (adminConnection) {
        try {
          if (schemaPattern.test(schemaName || "")) await adminConnection.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
        } finally {
          await adminConnection.end();
        }
      }
    }
  }
});
