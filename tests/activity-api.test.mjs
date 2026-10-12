import assert from "node:assert/strict";
import test from "node:test";
import { createActivityFeature } from "../server/features/activity.mjs";

function responseRecorder() {
  return { statusCode: 0, headers: {}, body: "",
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body || ""; } };
}

const request = (url = "/api/activity?page=2", method = "GET") => ({ method, url,
  socket: { remoteAddress: "127.0.0.1" } });
const authFor = (role, permissions = []) => ({
  async getSession() { return { session: { userId: 23, user: { role } } }; },
  hasPermission(_current, permission) { return permissions.includes(permission); }
});

function fakePool({ auditError = null, rows = [] } = {}) {
  const calls = [];
  const operations = [];
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 61 }]];
      if (sql.startsWith("SELECT a.action_type")) return [rows];
      if (sql.startsWith("INSERT INTO audit_logs")) {
        if (auditError) throw auditError;
        return [{ affectedRows: 1 }];
      }
      throw new Error("unexpected query");
    }
  };
  return { calls, operations, pool: { async getConnection() { return connection; } } };
}

test("activity feed returns a minimized page and records its read in the same transaction", async () => {
  const { pool, calls, operations } = fakePool({ rows: [{ action_type: "UPDATE", entity_type: "EMPLOYEE_CAREER",
    entity_id: 45, action_timestamp: new Date("2026-10-09T10:00:00Z"), actor_display: "Agent RH",
    old_values: { nin: "sensitive" }, new_values: { salary: 1000 }, ip_address: "127.0.0.1", user_id: 23 }] });
  const feature = createActivityFeature(authFor("hr", ["history.view"]), pool);
  const response = responseRecorder();
  assert.equal(await feature.handle(request(), response, "/api/activity"), true);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { activity: [{ action: "UPDATE", entityType: "EMPLOYEE_CAREER",
    entityId: "45", timestamp: "2026-10-09T10:00:00.000Z", actor: "Agent RH" }], page: 2,
  pageSize: 25, total: 61, pageCount: 3 });
  assert.doesNotMatch(response.body, /sensitive|salary|ip_address|user_id|old_values|new_values/u);
  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /NOT IN \('ACTIVITY_FEED', 'USER', 'ACCOUNT_APPLICATION'\)/u);
  assert.match(calls[1].sql, /NOT IN \('LOGIN', 'LOGOUT'\)/u);
  assert.match(calls[0].sql, /entity_type IN \(/u);
  assert.ok(calls[0].params.includes("EMPLOYEE_CAREER"));
  assert.ok(!calls[0].params.includes("ACCOUNT_APPLICATION"));
  assert.ok(!calls[0].params.includes("PAYROLL_RECORD"));
  assert.deepEqual(calls[2].params.slice(0, 4), [23, "READ", "ACTIVITY_FEED", null]);
  assert.deepEqual(operations, ["begin", "commit", "release"]);
});

test("activity feed requires the role's exact permission and denies employees with forged audit permission", async t => {
  for (const [role, permissions] of [["employee", ["history.view", "audit.view"]], ["hr", ["audit.view"]], ["admin", ["history.view"]]]) {
    await t.test(`${role}: ${permissions.join(",")}`, async () => {
      const { pool, operations } = fakePool();
      const feature = createActivityFeature(authFor(role, permissions), pool);
      const response = responseRecorder();
      assert.equal(await feature.handle(request(), response, "/api/activity"), true);
      assert.equal(response.statusCode, 403);
      assert.deepEqual(operations, []);
    });
  }
});

test("activity feed rejects invalid and unexpected query parameters", async t => {
  for (const url of ["/api/activity?page=0", "/api/activity?page=1&page=2", "/api/activity?page=1&category=all"]) {
    await t.test(url, async () => {
      const { pool, operations } = fakePool();
      const feature = createActivityFeature(authFor("admin", ["audit.view"]), pool);
      const response = responseRecorder();
      assert.equal(await feature.handle(request(url), response, "/api/activity"), true);
      assert.equal(response.statusCode, 400);
      assert.deepEqual(operations, []);
    });
  }
});

test("activity read fails closed if its audit insert fails", async () => {
  const { pool, operations } = fakePool({ auditError: new Error("audit unavailable") });
  const feature = createActivityFeature(authFor("admin", ["audit.view"]), pool);
  await assert.rejects(() => feature.handle(request("/api/activity"), responseRecorder(), "/api/activity"), /audit unavailable/u);
  assert.deepEqual(operations, ["begin", "rollback", "release"]);
});
