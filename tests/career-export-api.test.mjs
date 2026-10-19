import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";
import { createCareerExportsFeature } from "../server/features/career-exports.mjs";

const paths = ["/api/hr/career-records/export", "/api/hr/employees/12/career-records/print"];
function response() {
  return { headers: {}, status: 0, body: "", setHeader(key, value) { this.headers[key] = value; },
    writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); }, end(body) { this.body = body; } };
}
function req(path, data = {}, headers = {}, method = "POST") {
  const request = Readable.from([Buffer.from(JSON.stringify(data))]);
  Object.assign(request, { url: path, method, socket: { remoteAddress: "127.0.0.1" },
    headers: { host: "portal.test", origin: "http://portal.test", "content-type": "application/json", "x-csrf-token": "a".repeat(43), ...headers } });
  return request;
}
function auth(role = "hr", permission = true) {
  return { async getSession() { return role ? { session: { userId: 9, csrfToken: "a".repeat(43), user: { role } } } : null; },
    hasPermission() { return permission; } };
}
const exportBody = { section: "civil", lang: "ar", q: "", name: "", internalCode: "", status: "" };
test("ordinary personnel consultation alone does not permit bulk export or printing", async () => {
  const viewer = auth(); viewer.hasPermission = (_current, code) => code === "employees.view";
  const feature = createCareerExportsFeature(viewer, {}, {}, {
    exportRegister() { throw Error("must not read"); }, printDossier() { throw Error("must not read"); } });
  for (const path of paths) {
    const res = response(); await feature.handle(req(path), res, path); assert.equal(res.status, 403);
  }
});
test("export and print deny anonymous, employee, admin and missing permission before data access", async () => {
  for (const path of paths) for (const [role, permission, status] of [[null, true, 401], ["employee", true, 403], ["admin", true, 403], ["hr", false, 403]]) {
    const feature = createCareerExportsFeature(auth(role, permission), {}, {}, {
      exportRegister() { throw Error("must not read"); }, printDossier() { throw Error("must not read"); } });
    const res = response();
    assert.equal(await feature.handle(req(path), res, path), true);
    assert.equal(res.status, status);
  }
});
test("outputs require POST, CSRF, same origin and strict input", async () => {
  const feature = createCareerExportsFeature(auth(), {}, {}, { exportRegister() { throw Error("must not read"); }, printDossier() { throw Error("must not read"); } });
  for (const path of paths) {
    for (const headers of [{ origin: "https://attacker.test" }, { "x-csrf-token": "bad" }, { origin: undefined }]) {
      const res = response(); await feature.handle(req(path, {}, headers), res, path); assert.equal(res.status, 403);
    }
    const res = response(); await feature.handle(req(path, {}, {}, "GET"), res, path); assert.equal(res.status, 405);
  }
  for (const [path, body] of [[paths[0], { ...exportBody, section: "unknown" }], [paths[0], { ...exportBody, name: "x".repeat(101) }],
    [paths[0], { ...exportBody, employeeId: 12 }], [paths[1], { lang: "xx" }], [paths[1], { lang: "fr", data: { nin: "fake" } }]]) {
    const res = response(); await feature.handle(req(path, body), res, path); assert.equal(res.status, 400);
  }
});
test("authorized outputs pass only validated filters and server actor, with private response headers", async () => {
  let captured;
  const feature = createCareerExportsFeature(auth(), {}, {}, {
    exportRegister(_pool, args) { captured = args; return { status: 200, body: Buffer.from("xlsx") }; },
    printDossier(_pool, args) { captured = args; return { status: 200, body: "<!doctype html><html></html>" }; } });
  const excel = response(); await feature.handle(req(paths[0], exportBody), excel, paths[0]);
  assert.equal(excel.status, 200); assert.equal(captured.userId, 9); assert.equal(captured.section, "civil");
  assert.match(excel.headers["Content-Type"], /spreadsheetml/u); assert.match(excel.headers["Content-Disposition"], /attachment/u);
  assert.equal(excel.headers["Cache-Control"], "no-store");
  const print = response(); await feature.handle(req(paths[1], { lang: "fr" }), print, paths[1]);
  assert.equal(print.status, 200); assert.equal(captured.employeeId, 12); assert.equal(captured.lang, "fr");
  assert.match(print.headers["Content-Security-Policy"], /default-src 'none'/u);
  assert.match(print.headers["Content-Security-Policy"], /script-src 'none'/u);
});
test("unavailable protection, audit failure and oversized export never deliver personnel bytes", async () => {
  for (const protection of [null, {}]) {
    const feature = createCareerExportsFeature(auth(), {}, protection, { exportRegister() { throw Error("private database error"); } });
    const res = response(); await feature.handle(req(paths[0], exportBody), res, paths[0]);
    assert.equal(res.status, protection ? 500 : 503); assert.doesNotMatch(String(res.body), /private database/u);
  }
  const feature = createCareerExportsFeature(auth(), {}, {}, { exportRegister() { return { status: 409, error: "EXPORT_TOO_LARGE", limit: 500 }; } });
  const res = response(); await feature.handle(req(paths[0], exportBody), res, paths[0]);
  assert.equal(res.status, 409); assert.equal(JSON.parse(res.body).limit, 500);
});
