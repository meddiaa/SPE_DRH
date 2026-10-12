import assert from "node:assert/strict";
import test from "node:test";
import { createEmployeeProfileFeature } from "../server/features/profile.mjs";

function responseRecorder() {
  return { statusCode: 0, headers: {}, body: "",
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body || ""; } };
}

const request = (method = "GET", url = "/api/employee/profile") => ({ method, url, headers: {},
  socket: { remoteAddress: "127.0.0.1" } });
const authFor = (role = "employee", employeeId = 17) => ({
  async getSession() { return { session: { userId: 9, employeeId, user: { role } } }; }
});

function fakePool({ rows = [], auditError = null } = {}) {
  const calls = [];
  const operations = [];
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT e.first_name")) return [rows];
      if (sql.startsWith("INSERT INTO audit_logs")) {
        if (auditError) throw auditError;
        return [{ affectedRows: 1 }];
      }
      throw new Error("unexpected query");
    }
  };
  return { calls, operations, pool: { async getConnection() { return connection; } } };
}

test("employee profile returns only the authenticated employee's public profile fields and audits the read", async () => {
  const { pool, calls, operations } = fakePool({ rows: [{ first_name: "Nadia", last_name: "Example",
    employee_number: "EMP-0017", direction: "Operations", password_hash: "should not leak", nin: "sensitive" }] });
  const feature = createEmployeeProfileFeature(authFor(), pool);
  const response = responseRecorder();
  assert.equal(await feature.handle(request(), response, "/api/employee/profile"), true);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { profile: { name: "Nadia Example", number: "EMP-0017", direction: "Operations" } });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].params, [17]);
  assert.match(calls[0].sql, /SELECT e\.first_name, e\.last_name, e\.employee_number, d\.name AS direction/u);
  assert.doesNotMatch(calls[0].sql, /password|nin|salary|encrypted_payload|\*/iu);
  assert.deepEqual(calls[1].params.slice(0, 4), [9, "READ", "EMPLOYEE_PROFILE", 17]);
  assert.deepEqual(operations, ["begin", "commit", "release"]);
});

test("profile denies non-employees before database access and rejects caller-supplied identity", async t => {
  for (const [label, role, url, status] of [
    ["non-employee", "hr", "/api/employee/profile", 403],
    ["caller-supplied id", "employee", "/api/employee/profile?employeeId=18", 400]
  ]) {
    await t.test(label, async () => {
      const { pool, operations } = fakePool();
      const feature = createEmployeeProfileFeature(authFor(role), pool);
      const response = responseRecorder();
      assert.equal(await feature.handle(request("GET", url), response, "/api/employee/profile"), true);
      assert.equal(response.statusCode, status);
      assert.deepEqual(operations, []);
    });
  }
});

test("profile audit failure rolls back and rejects the read", async () => {
  const { pool, operations } = fakePool({ rows: [{ first_name: "Nadia", last_name: "Example",
    employee_number: "EMP-0017", direction: "Operations" }], auditError: new Error("audit unavailable") });
  const feature = createEmployeeProfileFeature(authFor(), pool);
  await assert.rejects(() => feature.handle(request(), responseRecorder(), "/api/employee/profile"), /audit unavailable/u);
  assert.deepEqual(operations, ["begin", "rollback", "release"]);
});
