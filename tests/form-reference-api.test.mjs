import assert from "node:assert/strict";
import test from "node:test";
import { createFormReferencesFeature } from "../server/features/form-references.mjs";

function responseRecorder() {
  return { statusCode: 0, headers: {}, body: "",
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body || ""; } };
}
const request = (method = "GET") => ({ method, url: "/api/hr/form-references", headers: {},
  socket: { remoteAddress: "127.0.0.1" } });
const authFor = ({ user = { role: "hr" }, permissions = ["employees.manage"] } = {}) => ({
  async getSession() { return user ? { session: { userId: 14, user } } : null; },
  hasPermission(_current, permission) { return permissions.includes(permission); }
});

test("form reference endpoint is limited to HR with employees.manage", async () => {
  for (const [auth, expected] of [
    [authFor({ user: null }), 401],
    [authFor({ user: { role: "admin" } }), 403],
    [authFor({ permissions: [] }), 403]
  ]) {
    let dbCalls = 0;
    const feature = createFormReferencesFeature(auth, { async getConnection() { dbCalls++; throw Error("unexpected"); } });
    const response = responseRecorder();
    assert.equal(await feature.handle(request(), response, "/api/hr/form-references"), true);
    assert.equal(response.statusCode, expected);
    assert.equal(dbCalls, 0);
  }
});

test("form references fail closed when the active database catalog cannot be read", async () => {
  const feature = createFormReferencesFeature(authFor(), { async getConnection() { throw new Error("private database detail"); } });
  const response = responseRecorder();
  assert.equal(await feature.handle(request(), response, "/api/hr/form-references"), true);
  assert.equal(response.statusCode, 503);
  assert.deepEqual(JSON.parse(response.body), { error: "Service temporarily unavailable", code: "SERVICE_UNAVAILABLE" });
  assert.doesNotMatch(response.body, /private database/u);
});

test("form reference endpoint rejects other paths and methods", async () => {
  const feature = createFormReferencesFeature(authFor(), {});
  assert.equal(await feature.handle(request(), responseRecorder(), "/api/hr/form-references/1"), false);
  const response = responseRecorder();
  assert.equal(await feature.handle(request("POST"), response, "/api/hr/form-references"), true);
  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.Allow, "GET");
});
