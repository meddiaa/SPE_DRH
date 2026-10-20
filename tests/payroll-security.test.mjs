import assert from "node:assert/strict";
import test from "node:test";
import { createPayrollFeature } from "../server/features/payroll.mjs";
import { getPayrollRecord, listPayrollPeriods, listPayrollRecords, parsePayrollPeriod } from "../server/db/payroll.mjs";

function responseRecorder() {
  return {
    status: null, body: null,
    writeHead(status) { this.status = status; },
    end(body) { this.body = body ? JSON.parse(body) : null; }
  };
}

const request = (pathname, user) => ({ method: "GET", url: pathname, headers: {},
  socket: { remoteAddress: "127.0.0.1" }, user });

test("payroll period IDs are strict year-month values", () => {
  assert.deepEqual(parsePayrollPeriod("2026-08"), { year: 2026, month: 8, id: "2026-08" });
  for (const invalid of ["2026-00", "2026-13", "26-08", "0000-01", "2026-08?x=1", "2026-8"]) {
    assert.equal(parsePayrollPeriod(invalid), null, invalid);
  }
});

test("only an authenticated HR role with payroll.view can reach payroll data", async () => {
  let dbTouched = false;
  const auth = {
    async getSession(req) { return req.user ? { session: { user: req.user, userId: 7 } } : null; },
    hasPermission(session, permission) { return session.session.user.permissions.includes(permission); }
  };
  const feature = createPayrollFeature(auth, { async getConnection() { dbTouched = true; throw new Error("unexpected database access"); } });
  const cases = [
    [null, 401],
    [{ role: "admin", permissions: ["payroll.view"] }, 403],
    [{ role: "employee", permissions: ["payroll.view"] }, 403],
    [{ role: "hr", permissions: [] }, 403]
  ];
  for (const [user, status] of cases) {
    const response = responseRecorder();
    assert.equal(await feature.handle(request("/api/hr/payroll/periods", user), response, "/api/hr/payroll/periods"), true);
    assert.equal(response.status, status);
  }
  assert.equal(dbTouched, false);
});

test("payroll routes reject writes and invalid query parameters", async () => {
  let dbTouched = false;
  const auth = {
    async getSession() { return { session: { user: { role: "hr", permissions: ["payroll.view"] }, userId: 7 } }; },
    hasPermission(session, permission) { return session.session.user.permissions.includes(permission); }
  };
  const feature = createPayrollFeature(auth, { async getConnection() { dbTouched = true; throw new Error("unexpected database access"); } });
  const response = responseRecorder();
  const post = { ...request("/api/hr/payroll/periods", {}), method: "POST" };
  await feature.handle(post, response, "/api/hr/payroll/periods");
  assert.equal(response.status, 405);
  const invalid = responseRecorder();
  await feature.handle(request("/api/hr/payroll/periods/2026-13/records", {}), invalid, "/api/hr/payroll/periods/2026-13/records");
  assert.equal(invalid.status, 400);
  assert.equal(dbTouched, false);
});

test("payroll read rolls back and rejects its response when audit storage fails", async () => {
  let rolledBack = false;
  const connection = {
    async beginTransaction() {},
    async execute(sql) {
      if (sql.startsWith("SELECT payroll_period_id, year")) return [[{ payroll_period_id: 1, year: 2026, month: 8, status: "OPEN" }]];
      throw new Error("audit insert failed");
    },
    async commit() { assert.fail("must not commit an unaudited read"); },
    async rollback() { rolledBack = true; },
    release() {}
  };
  await assert.rejects(listPayrollPeriods({ async getConnection() { return connection; } }, { userId: 2 }));
  assert.equal(rolledBack, true);
});

test("payroll detail preserves BIGINT IDs and DECIMAL strings without selecting payslip paths", async () => {
  const statements = [];
  const id = "9007199254740993";
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql) {
      statements.push(sql);
      if (sql.includes("FROM payroll_records pr")) return [[{
        id, year: 2098, month: 7, periodStatus: "VALIDATED", status: "PAID",
        baseSalary: "9007199254740.11", totalAllowances: "0.03", totalDeductions: "0.01",
        grossSalary: "9007199254740.14", netSalary: "9007199254740.13",
        employeeNumber: "EMP-01", firstName: "Saved", lastName: "Person"
      }]];
      if (sql.includes("FROM payroll_elements")) return [[{ name: "Saved element", type: "OTHER", amount: "0.03" }]];
      if (sql.includes("FROM payslips")) return [[{ reference: "PAY-1", generatedAt: "2098-08-02", version: 2 }]];
      if (sql.startsWith("INSERT INTO audit_logs")) return [{ affectedRows: 1 }];
      throw new Error("unexpected query");
    }
  };
  const result = await getPayrollRecord({ async getConnection() { return connection; } }, { recordId: id }, { userId: 2 });
  assert.equal(result.status, 200);
  assert.equal(result.record.id, id);
  assert.equal(result.record.amounts.baseSalary, "9007199254740.11");
  assert.equal(result.record.elements[0].amount, "0.03");
  assert.deepEqual(result.record.payslip, [{ reference: "PAY-1", generatedAt: "2098-08-02", version: 2 }]);
  assert.equal(statements.some(sql => /file_path/u.test(sql)), false);
});

test("payroll search stays parameterized and escapes LIKE metacharacters", async () => {
  const statements = [];
  const argsSeen = [];
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql, args = []) {
      statements.push(sql);
      argsSeen.push(args);
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 1 }]];
      if (sql.startsWith("SELECT CAST(pr.payroll_record_id")) return [[{
        id: "7", employeeNumber: "EMP-7", firstName: "Saved", lastName: "Person", status: "PAID"
      }]];
      if (sql.startsWith("INSERT INTO audit_logs")) return [{ affectedRows: 1 }];
      throw new Error("unexpected query");
    }
  };
  const result = await listPayrollRecords({ async getConnection() { return connection; } },
    { period: "2098-07", query: "x%_\\' OR 1=1 --", page: 1 }, { userId: 2 });
  assert.equal(result.status, 200);
  assert.deepEqual(result.records, [{ id: "7", employeeNumber: "EMP-7", name: "Saved Person", status: "PAID" }]);
  assert.ok(statements.every(sql => !sql.includes("x%_")), "search text never becomes SQL syntax");
  assert.deepEqual(argsSeen[0].slice(2), ["%x!%!_\\' OR 1=1 --%", "%x!%!_\\' OR 1=1 --%", "%x!%!_\\' OR 1=1 --%"]);
  assert.match(statements[1], /LIMIT \? OFFSET \?/u);
  assert.deepEqual(argsSeen[1].slice(-2), [25, 0]);
});
