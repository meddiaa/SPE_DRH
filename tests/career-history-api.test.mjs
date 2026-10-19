import assert from "node:assert/strict";
import test from "node:test";
import { createCareerHistoryFeature } from "../server/features/career-history.mjs";

const path = "/api/hr/employees/12/career-history";
const csrfToken = "t".repeat(43);
const response = () => ({ statusCode: 0, body: "", headers: {}, writeHead(status, headers) { this.statusCode = status; this.headers = headers; }, end(body) { this.body = body; } });
const auth = ({ role = "hr", permissions = ["employees.view", "employees.manage", "history.view"], authenticated = true } = {}) => ({
  async getSession() { return authenticated ? { session: { userId: 9, csrfToken, user: { role } } } : null; },
  hasPermission(_session, permission) { return permissions.includes(permission); }
});
const request = (method, url, body, headers = {}) => ({ method, url, headers: { host: "portal.test", ...headers },
  socket: { remoteAddress: "127.0.0.1", encrypted: false }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } });
const validHeaders = { origin: "http://portal.test", "content-type": "application/json", "x-csrf-token": csrfToken };
const validData = { data: {}, expectedCivilVersion: 2 };

test("history API denies unauthenticated users, employees and admins even with accidental RH permissions", async () => {
  for (const [options, status] of [[{ authenticated: false }, 401], [{ role: "employee" }, 403], [{ role: "admin" }, 403]]) {
    for (const [method, suffix] of [["GET", "?kind=rank"], ["POST", "/rank"], ["POST", "/rank/7"]]) {
      const feature = createCareerHistoryFeature(auth(options), { async getConnection() { throw Error("must not access database"); } }, {});
      const res = response();
      await feature.handle(request(method, path + suffix, validData, validHeaders), res, (path + suffix).split("?")[0]);
      assert.equal(res.statusCode, status);
    }
  }
});

test("history API honors existing read, write and revision permissions", async () => {
  for (const [method, suffix, permissions] of [["GET", "?kind=rank", ["employees.manage"]],
    ["POST", "/rank", ["employees.view"]], ["GET", "/rank/7/revisions", ["employees.view"]]]) {
    const res = response();
    await createCareerHistoryFeature(auth({ permissions }), {}, {}).handle(request(method, path + suffix), res, (path + suffix).split("?")[0]);
    assert.equal(res.statusCode, 403);
  }
});

test("history writes verify origin and CSRF before consuming the body", async () => {
  for (const headers of [{ ...validHeaders, origin: undefined }, { ...validHeaders, origin: "https://attacker.test" },
    { ...validHeaders, "x-csrf-token": "wrong" }]) {
    const req = request("POST", `${path}/rank`, validData, headers);
    req[Symbol.asyncIterator] = async function* () { throw Error("must not consume body"); };
    const res = response();
    await createCareerHistoryFeature(auth(), {}, {}).handle(req, res, `${path}/rank`);
    assert.equal(res.statusCode, 403);
  }
});

test("history routes reject deletion, invalid pagination, duplicate queries and client ownership or version overrides", async () => {
  const feature = createCareerHistoryFeature(auth(), { async getConnection() { throw Error("must not reach database"); } }, {});
  for (const [method, suffix, body, expected] of [["DELETE", "/rank/7", null, 405], ["PATCH", "/rank/7", null, 405],
    ["GET", "?kind=rank&page=-1", null, 400], ["GET", "?kind=rank&page=100001", null, 400], ["GET", "?kind=rank&kind=senior-position", null, 400],
    ["GET", "?kind=rank&employeeId=1", null, 400], ["GET", "?kind=unknown", null, 400],
    ["POST", "/rank", { ...validData, employeeId: 99 }, 400], ["POST", "/rank", { ...validData, event_fingerprint: "client" }, 400],
    ["POST", "/rank", { ...validData, reason: "Unsolicited reason" }, 400], ["POST", "/rank", { ...validData, expectedVersion: 0 }, 400],
    ["POST", "/rank", { data: {} }, 400], ["POST", "/rank/7", { ...validData, expectedVersion: 1, reason: "no" }, 400]]) {
    const res = response();
    await feature.handle(request(method, path + suffix, body, validHeaders), res, (path + suffix).split("?")[0]);
    assert.equal(res.statusCode, expected, suffix);
  }
});

test("history API fails closed on missing key and hides internal failures", async () => {
  for (const [protection, expected] of [[null, 503], [{}, 500]]) {
    const feature = createCareerHistoryFeature(auth(), { async getConnection() { throw Error("PRIVATE employee and SQL"); } }, protection);
    const res = response();
    await feature.handle(request("GET", `${path}?kind=rank`), res, path);
    assert.equal(res.statusCode, expected);
    assert.doesNotMatch(res.body, /PRIVATE|SQL/u);
  }
});
