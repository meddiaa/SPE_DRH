import assert from "node:assert/strict";
import test from "node:test";
import { createCareerSupplementsFeature } from "../server/features/career-supplements.mjs";

const path = "/api/hr/employees/12/career-supplements";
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
const emptyPool = { async getConnection() { throw Error("must not access database"); }, async execute() { return [{}, []]; } };

test("career supplement API denies unauthenticated users and non-HR roles", async () => {
  for (const [options, status] of [[{ authenticated: false }, 401], [{ role: "employee" }, 403], [{ role: "admin" }, 403]]) {
    for (const [method, suffix] of [["GET", "?kind=termination"], ["POST", "/termination"], ["POST", "/termination/7"]]) {
      const feature = createCareerSupplementsFeature(auth(options), emptyPool, {});
      const res = response();
      await feature.handle(request(method, path + suffix, validData, validHeaders), res, (path + suffix).split("?")[0]);
      assert.equal(res.statusCode, status);
    }
  }
});

test("career supplement API enforces read, write and revision permissions", async () => {
  for (const [method, suffix, permissions] of [["GET", "?kind=termination", ["employees.manage"]],
    ["POST", "/termination", ["employees.view"]], ["GET", "/termination/7/revisions", ["employees.view"]]]) {
    const res = response();
    await createCareerSupplementsFeature(auth({ permissions }), emptyPool, {}).handle(request(method, path + suffix), res, (path + suffix).split("?")[0]);
    assert.equal(res.statusCode, 403);
  }
});

test("career supplement writes verify origin and CSRF before consuming the request body", async () => {
  for (const headers of [{ ...validHeaders, origin: undefined }, { ...validHeaders, origin: "https://attacker.test" },
    { ...validHeaders, "x-csrf-token": "wrong" }]) {
    const req = request("POST", `${path}/termination`, validData, headers);
    req[Symbol.asyncIterator] = async function* () { throw Error("must not consume body"); };
    const res = response();
    await createCareerSupplementsFeature(auth(), emptyPool, {}).handle(req, res, `${path}/termination`);
    assert.equal(res.statusCode, 403);
  }
});

test("routes reject deletion, invalid pagination, duplicate queries, and client ownership/version overrides", async () => {
  const feature = createCareerSupplementsFeature(auth(), emptyPool, {});
  for (const [method, suffix, body, expected] of [["DELETE", "/termination/7", null, 405], ["PATCH", "/termination/7", null, 405],
    ["GET", "?kind=termination&page=-1", null, 400], ["GET", "?kind=termination&page=100001", null, 400],
    ["GET", "?kind=termination&kind=training", null, 400], ["GET", "?kind=unknown", null, 400],
    ["GET", "?kind=termination&employeeId=1", null, 400], ["POST", "/termination", { ...validData, employeeId: 99 }, 400],
    ["POST", "/termination", { ...validData, version: 1 }, 400], ["POST", "/termination", { ...validData, reason: "Unexpected" }, 400],
    ["POST", "/termination", { data: {} }, 400], ["POST", "/termination/7", { ...validData, expectedVersion: 1, reason: "no" }, 400]]) {
    const res = response();
    await feature.handle(request(method, path + suffix, body, validHeaders), res, (path + suffix).split("?")[0]);
    assert.equal(res.statusCode, expected, suffix);
  }
});

test("record endpoints fail closed without encryption and hide internal failures", async () => {
  const privatePool = { async getConnection() { throw Error("PRIVATE employee and SQL details"); } };
  for (const [protection, expected] of [[null, 503], [{}, 500]]) {
    const feature = createCareerSupplementsFeature(auth(), privatePool, protection);
    const res = response();
    await feature.handle(request("GET", `${path}?kind=termination`), res, path);
    assert.equal(res.statusCode, expected);
    assert.doesNotMatch(res.body, /PRIVATE|SQL details/u);
  }
});

test("reference-list route is read-only and does not accept employee record operations", async () => {
  const feature = createCareerSupplementsFeature(auth(), emptyPool, null);
  for (const [method, url, expected] of [["POST", "/api/hr/career-supplements/references", 405],
    ["DELETE", "/api/hr/career-supplements/references", 405],
    ["GET", "/api/hr/career-supplements/references?page=1", 400]]) {
    const res = response();
    await feature.handle(request(method, url, validData, validHeaders), res, url.split("?")[0]);
    assert.equal(res.statusCode, expected);
  }
});
