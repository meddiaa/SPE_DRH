import assert from "node:assert/strict";
import test from "node:test";
import { createCareerExportController } from "../../src/features/hr/career-export-controller.js";

function setup(overrides = {}, dependencies = {}) {
  const state = {
    signedIn: true, role: "hr", user: { permissions: ["employees.view", "employees.export"] }, presentationMode: false,
    page: "careerCivilStatus", careerSectionMode: "list", authEpoch: 4, csrfToken: "csrf-token", lang: "fr",
    careerSearch: "Amina", careerNameFilter: "Amina B", careerCodeFilter: "C-7", careerStatusFilter: "active",
    careerSelectedEmployeeId: "17", careerRecordMode: "edit", careerRecordVersion: 2, careerRecords: { civil: { version: 2 } },
    civilStatusPhase: "review", careerAdministrativePhase: "review",
    careerExportAction: null, careerExportBusy: false, careerExportError: "",
    ...overrides
  };
  const calls = [];
  let resolveFetch;
  const fetch = (...args) => {
    calls.push(args);
    return new Promise(resolve => { resolveFetch = resolve; });
  };
  const draw = () => calls.push("draw");
  const downloads = [];
  const urls = { createObjectURL: blob => { downloads.push(blob); return "blob:export"; }, revokeObjectURL: url => calls.push(["revoke", url]) };
  const anchors = { download: (url, filename) => calls.push(["download", url, filename]) };
  const printWindow = { opener: {}, location: { href: "about:blank" }, document: { readyState: "complete", fonts: { ready: Promise.resolve() } }, close() { this.closed = true; }, focus() {}, print() { this.printed = true; }, addEventListener(name, callback) { this[name] = callback; } };
  const openPrintWindow = () => { calls.push("open-window"); return printWindow; };
  const controller = createCareerExportController({ state, draw, fetch, urls, anchors, openPrintWindow,
    waitForPrint: async (_window, isCurrent) => isCurrent(), schedule: callback => callback(), ...dependencies });
  return { state, calls, downloads, printWindow, controller, get resolveFetch() { return resolveFetch; } };
}

test("export confirmation posts current filters with CSRF and downloads an attachment", async () => {
  const f = setup({ page: "careerCurrentSituation" });
  f.controller.requestExport();
  assert.equal(f.state.careerExportAction, "export");
  const operation = f.controller.confirm();
  await new Promise(resolve => setImmediate(resolve));
  const [url, options] = f.calls.find(Array.isArray);
  assert.equal(url, "/api/hr/career-records/export");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.headers["x-csrf-token"], "csrf-token");
  assert.deepEqual(JSON.parse(options.body), { section: "current", lang: "fr", q: "Amina", name: "Amina B", internalCode: "C-7", status: "active" });
  f.resolveFetch({ ok: true, status: 200, blob: async () => new Blob(["xlsx"]) });
  await operation;
  assert.ok(f.calls.some(call => Array.isArray(call) && call[0] === "download" && call[2] === "career-register.xlsx"));
  assert.equal(f.state.careerExportBusy, false);
});

test("request and cancel do not fetch; authorization and list mode are rechecked before confirm", async () => {
  for (const patch of [
    { signedIn: false }, { role: "admin" }, { user: { permissions: [] } }, { presentationMode: true },
    { page: "careerCivilStatus", careerSectionMode: "form" }
  ]) {
    const f = setup(patch);
    f.controller.requestExport();
    assert.equal(f.state.careerExportAction, null);
    assert.equal(f.calls.filter(Array.isArray).length, 0);
  }
  const f = setup();
  f.controller.requestExport();
  f.controller.cancel();
  const operation = f.controller.confirm();
  assert.equal(f.calls.filter(Array.isArray).length, 0);
});

test("print requires a saved review and opens a protected window synchronously after confirmation", async () => {
  const f = setup({ careerSectionMode: "form", careerRecordVersion: 0, careerRecords: { civil: { version: 0 } } });
  f.controller.requestPrint();
  assert.equal(f.state.careerExportAction, null);
  Object.assign(f.state, { careerRecordVersion: 2, careerRecords: { civil: { version: 2 } } });
  f.controller.requestPrint();
  const operation = f.controller.confirm();
  assert.ok(f.calls.includes("open-window"));
  assert.equal(f.printWindow.opener, null);
  await new Promise(resolve => setImmediate(resolve));
  const [url, options] = f.calls.find(Array.isArray);
  assert.equal(url, "/api/hr/employees/17/career-records/print");
  assert.equal(options.headers["x-csrf-token"], "csrf-token");
  f.resolveFetch({ ok: true, status: 200, text: async () => "<html><body>saved</body></html>" });
  await operation;
  assert.equal(f.printWindow.location.href, "blob:export");
  assert.equal(f.printWindow.printed, true);
  f.printWindow.afterprint();
  assert.equal(f.printWindow.closed, true, "The temporary document closes after printing");
  assert.ok(f.calls.some(call => Array.isArray(call) && call[0] === "revoke"));
});

test("an obsolete print response cannot close the next authorized print window", async () => {
  const windows = [];
  const f = setup({ careerSectionMode: "form" }, { openPrintWindow() {
    const child = { closed: false, location: { href: "about:blank" },
      document: { fonts: { ready: Promise.resolve() } }, close() { this.closed = true; },
      addEventListener() {}, focus() {}, print() { this.printed = true; } };
    windows.push(child); return child;
  } });
  f.controller.requestPrint();
  const oldOperation = f.controller.confirm();
  const oldResolve = f.resolveFetch;
  f.controller.reset();
  f.controller.requestPrint();
  const newOperation = f.controller.confirm();
  const newResolve = f.resolveFetch;
  oldResolve({ ok: true, text: async () => "old response" });
  await oldOperation;
  assert.equal(windows[0].closed, true);
  assert.equal(windows[1].closed, false);
  newResolve({ ok: true, text: async () => "new saved record" });
  await newOperation;
  assert.equal(windows[1].printed, true);
});

test("a stale authentication epoch discards a response and closes its print window", async () => {
  const f = setup({ careerSectionMode: "form" });
  f.controller.requestPrint();
  const operation = f.controller.confirm();
  await new Promise(resolve => setImmediate(resolve));
  f.state.authEpoch += 1;
  f.resolveFetch({ ok: true, status: 200, text: async () => "sensitive saved values" });
  await operation;
  assert.equal(f.printWindow.closed, true);
  assert.equal(f.printWindow.location.href, "about:blank");
  assert.equal(f.downloads.length, 0);
});

test("server failures map to localized generic feedback without exposing response details", async () => {
  for (const [status, expected] of [[409, "careerExportTooLarge"], [413, "careerExportTooLarge"], [500, "careerExportUnavailable"]]) {
    const f = setup();
    f.controller.requestExport();
    const operation = f.controller.confirm();
    await new Promise(resolve => setImmediate(resolve));
    f.resolveFetch({ ok: false, status, json: async () => ({ error: "SQL_SECRET" }) });
    await operation;
    assert.equal(f.state.careerExportError, expected);
    assert.equal(f.state.careerExportBusy, false);
    assert.equal(f.state.careerExportAction, null);
  }
});
