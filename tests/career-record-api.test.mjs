import assert from "node:assert/strict";
import test from "node:test";
import { createCareerRecordsFeature } from "../server/features/career-records.mjs";

function responseRecorder() {
  return { statusCode: 0, headers: {}, body: "",
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body || ""; } };
}

const request = (method, url, overrides = {}) => ({ method, url, headers: {},
  socket: { remoteAddress: "127.0.0.1", encrypted: false }, ...overrides });
const authFor = ({ role = "hr", permissions = ["employees.view", "employees.manage", "history.view"], csrfToken = "token" } = {}) => ({
  async getSession() { return { session: { userId: 9, csrfToken, user: { role } } }; },
  hasPermission(_current, permission) { return permissions.includes(permission); }
});

test("career record API requires HR permissions for list, detail, and history", async t => {
  for (const [path, permissions] of [
    ["/api/hr/career-records?section=civil", ["employees.manage"]],
    ["/api/hr/employees/4/career-records", ["history.view"]],
    ["/api/hr/employees/4/career-records/history", ["employees.view"]]
  ]) {
    await t.test(path, async () => {
      let dbCalls = 0;
      const feature = createCareerRecordsFeature(authFor({ permissions }), { async getConnection() { dbCalls++; throw Error("unexpected"); } }, {});
      const response = responseRecorder();
      assert.equal(await feature.handle(request("GET", path), response, path.split("?")[0]), true);
      assert.equal(response.statusCode, 403);
      assert.deepEqual(JSON.parse(response.body), { error: "Forbidden" });
      assert.equal(dbCalls, 0);
    });
  }
});

test("career record writes require same origin and a matching CSRF token before reading the body", async t => {
  for (const [label, headers] of [
    ["missing origin", { "x-csrf-token": "token" }],
    ["bad origin", { origin: "https://attacker.example", host: "portal.test", "x-csrf-token": "token" }],
    ["bad token", { origin: "http://portal.test", host: "portal.test", "x-csrf-token": "wrong" }]
  ]) {
    await t.test(label, async () => {
      let dbCalls = 0;
      const feature = createCareerRecordsFeature(authFor(), { async getConnection() { dbCalls++; throw Error("unexpected"); } }, {});
      const response = responseRecorder();
      const req = request("POST", "/api/hr/career-records/civil", { headers,
        async *[Symbol.asyncIterator]() { throw new Error("body should not be consumed"); } });
      assert.equal(await feature.handle(req, response, "/api/hr/career-records/civil"), true);
      assert.equal(response.statusCode, 403);
      assert.deepEqual(JSON.parse(response.body), { error: "Request verification failed" });
      assert.equal(dbCalls, 0);
    });
  }
});

test("career record API hides database errors from HR responses", async () => {
  const pool = { async getConnection() { throw new Error("SQL with private NIN 000000000000000000"); } };
  const feature = createCareerRecordsFeature(authFor(), pool, {});
  const response = responseRecorder();
  const path = "/api/hr/career-records?section=civil";
  assert.equal(await feature.handle(request("GET", path), response, "/api/hr/career-records"), true);
  assert.equal(response.statusCode, 500);
  assert.deepEqual(JSON.parse(response.body), { error: "Internal server error", code: "UNEXPECTED_ERROR" });
  assert.doesNotMatch(response.body, /SQL|000000000000000000/u);
});

test("career record API returns 503 when encryption protection is unavailable", async () => {
  let dbCalls = 0;
  const feature = createCareerRecordsFeature(authFor(), { async getConnection() { dbCalls++; throw Error("unexpected"); } }, null);
  const response = responseRecorder();
  const path = "/api/hr/career-records?section=civil";
  assert.equal(await feature.handle(request("GET", path), response, "/api/hr/career-records"), true);
  assert.equal(response.statusCode, 503);
  assert.deepEqual(JSON.parse(response.body), { error: "Service temporarily unavailable", code: "SERVICE_UNAVAILABLE" });
  assert.equal(dbCalls, 0);
});
