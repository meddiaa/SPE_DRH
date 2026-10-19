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
    action_status: "SUCCESS", actor_id: 23, actor_username: "hr.agent", old_values: { nin: "sensitive" }, new_values: { salary: 1000 }, ip_address: "127.0.0.1", user_id: 23 }] });
  const feature = createActivityFeature(authFor("hr", ["history.view"]), pool);
  const response = responseRecorder();
  assert.equal(await feature.handle(request(), response, "/api/activity"), true);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { activity: [{ action: "UPDATE", entityType: "EMPLOYEE_CAREER",
    entityId: "45", timestamp: "2026-10-09T10:00:00.000Z", actor: "Agent RH", actorId: "23", outcome: "SUCCESS" }], page: 2,
  pageSize: 25, total: 61, pageCount: 3 });
  assert.doesNotMatch(response.body, /sensitive|salary|ip_address|user_id|old_values|new_values/u);
  assert.doesNotMatch(response.body, /hr\.agent/u);
  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /entity_type IN \(/u);
  assert.match(calls[1].sql, /NOT IN \('LOGIN', 'LOGOUT'\)/u);
  assert.match(calls[0].sql, /entity_type IN \(/u);
  assert.ok(calls[0].params.includes("EMPLOYEE_CAREER"));
  assert.ok(!calls[0].params.includes("ACCOUNT_APPLICATION"));
  assert.ok(!calls[0].params.includes("PAYROLL_RECORD"));
  assert.deepEqual(calls[2].params.slice(0, 4), [23, "READ", "ACTIVITY_FEED", null]);
  assert.deepEqual(operations, ["begin", "commit", "release"]);
});

test("admin activity accepts filtered audit events including authentication outcomes", async () => {
  const { pool, calls } = fakePool({ rows: [{ action_type: "LOGIN", entity_type: "USER", entity_id: 8,
    action_timestamp: "2026-10-09T10:00:00.000Z", action_status: "FAILED", actor_id: 23,
    actor_username: "admin.user", actor_display: "Admin User" }] });
  const feature = createActivityFeature(authFor("admin", ["audit.view"]), pool);
  const response = responseRecorder();
  assert.equal(await feature.handle(request("/api/activity?q=System&action=LOGIN&from=2026-10-01&to=2026-10-31&status=FAILED"), response, "/api/activity"), true);
  const body = JSON.parse(response.body);
  assert.equal(body.activity[0].outcome, "FAILED");
  assert.equal(body.activity[0].actorId, "23");
  assert.equal(body.activity[0].actorUsername, "admin.user");
  assert.match(calls[0].sql, /a.action_type = \?/u);
  assert.match(calls[0].sql, /a.action_status = \?/u);
  assert.match(calls[0].sql, /a\.action_timestamp < \?/u);
  assert.deepEqual(calls[0].params.slice(-9), ["%System%", "%System%", "%System%", "%System%", "%System%", "LOGIN", "FAILED", "2026-09-30 23:00:00", "2026-10-31 23:00:00"]);
  assert.match(calls[0].sql, /u\.username LIKE \? ESCAPE '!'/u);
});

test("admin activity search treats LIKE wildcards as literal characters", async () => {
  const { pool, calls } = fakePool();
  const feature = createActivityFeature(authFor("admin", ["audit.view"]), pool);
  const response = responseRecorder();
  assert.equal(await feature.handle(request("/api/activity?q=a%25_%21b"), response, "/api/activity"), true);
  assert.deepEqual(calls[0].params.slice(0, 5), ["%a!%!_!!b%", "%a!%!_!!b%", "%a!%!_!!b%", "%a!%!_!!b%", "%a!%!_!!b%"]);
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

test("HR retains the restricted historical view and cannot request admin audit filters", async () => {
  const { pool, operations } = fakePool();
  const feature = createActivityFeature(authFor("hr", ["history.view"]), pool);
  const response = responseRecorder();
  assert.equal(await feature.handle(request("/api/activity?q=LOGIN"), response, "/api/activity"), true);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(operations, []);
});

test("activity feed rejects invalid and unexpected query parameters", async t => {
  for (const url of ["/api/activity?page=0", "/api/activity?page=1&page=2", "/api/activity?page=1&category=all",
    "/api/activity?action=DROP", "/api/activity?status=FAILED&status=SUCCESS", "/api/activity?from=2026-02-30",
    "/api/activity?from=2026-10-20&to=2026-10-01"]) {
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
