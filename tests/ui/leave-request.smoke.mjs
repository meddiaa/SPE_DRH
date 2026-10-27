import assert from "node:assert/strict";

const users = {
  employee: { id: "3", username: "employee@example.com", role: "employee", permissions: ["requests.create", "requests.view_own", "documents.view_own"], displayName: "Samira Benali", employeeNumber: "EMP-00128" },
  rh: { id: "2", username: "rh@example.com", role: "hr", permissions: ["requests.view", "requests.process", "employees.manage"], displayName: "Agent RH" },
  admin: { id: "1", username: "admin", role: "admin", permissions: ["accounts.review", "users.view", "audit.view", "catalog.manage", "leave_types.manage"], displayName: "Administrateur" }
};
const leaveTypes = [
  { id: "annual", names: { fr: "Congé <annuel>", en: "Annual leave", ar: "إجازة سنوية" }, defaultDays: 30,
    maxDays: 30, requestable: true, requiresBalance: true, balanceGroup: "annual", active: true },
  { id: "retired", names: { fr: "Ancien congé", en: "Retired leave", ar: "إجازة قديمة" }, defaultDays: 12, active: false }
];
const leaveRequests = [];
let sessionUser = null;
let pathname = "/";
let leaveCatalogMode = "ready";
let deferLeaveCatalog = false;
const pendingLeaveCatalogResponses = [];
const calls = [];
const response = (status, body = null) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: () => body ? "application/json" : null },
  json: async () => body
});
globalThis.fetch = async (path, options = {}) => {
  calls.push({ path, options });
  if (path === "/api/auth/session") return sessionUser ? response(200, { user: sessionUser, csrfToken: "session-csrf" }) : response(401, { csrfToken: "guest-csrf" });
  if (path === "/api/auth/login") {
    const { username, password } = JSON.parse(options.body);
    if (password !== "test" || !users[username]) return response(401, { error: "invalid_credentials" });
    sessionUser = users[username];
    return response(200, { user: sessionUser, csrfToken: "session-csrf" });
  }
  if (path === "/api/auth/logout") { sessionUser = null; return response(204); }
  if (path === "/api/document-types") return response(200, { types: [] });
  if (path === "/api/document-requests") return response(200, { requests: [] });
  if (path === "/api/leave-balances") {
    const request = leaveRequests.find(item => item.typeId === "annual");
    const usedDays = request?.status === "approved" ? request.days : 0;
    const reservedDays = request?.status === "submitted" ? request.days : 0;
    const allocatedDays = request?.charges?.[0]?.allocatedDays ?? 50;
    return response(200, { balances: [{ typeId: "annual", year: 2027, allocatedDays, usedDays, reservedDays,
      availableDays: allocatedDays - usedDays - reservedDays }] });
  }
  if (path === "/api/leave-requests" && options.method === "POST") {
    assert.equal(sessionUser?.role, "employee");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const details = JSON.parse(options.body);
    const id = leaveRequests.length + 1;
    const request = { id, reference: `CONGE-${String(id).padStart(6, "0")}`,
      employeeName: "Samira Benali", employeeNumber: "EMP-00128",
      typeId: details.typeId, typeNames: leaveTypes.find(type => type.id === details.typeId).names,
      startDate: details.startDate, endDate: details.endDate, reason: details.reason,
      submittedAt: new Date().toISOString(), status: "submitted", days: 30,
      requiresBalance: true, balanceGroup: "annual", charges: [{ year: 2027, days: 30, allocatedDays: 50, usedDays: 0,
        reservedDays: 30, availableDays: 20 }],
      history: [{ action: "SUBMITTED", actor: "Samira Benali", date: new Date().toISOString() }] };
    leaveRequests.push(request);
    return response(201, { request });
  }
  if (path === "/api/leave-requests") return response(200, { requests: leaveRequests });
  if (path === "/api/hr/leave-balances") {
    assert.equal(sessionUser?.role, "hr");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const allocation = JSON.parse(options.body);
    const request = leaveRequests[0];
    request.charges[0].allocatedDays = allocation.allocatedDays;
    request.charges[0].usedDays = 0;
    request.charges[0].reservedDays = request.status === "submitted" ? request.days : 0;
    request.charges[0].availableDays = allocation.allocatedDays - request.charges[0].reservedDays;
    return response(200, { balance: { typeId: request.typeId, year: allocation.year,
      allocatedDays: allocation.allocatedDays, usedDays: 0, availableDays: allocation.allocatedDays } });
  }
  if (path === "/api/leave-requests/1/approve") {
    assert.equal(sessionUser?.role, "hr");
    const request = leaveRequests[0];
    request.status = "approved";
    request.charges[0].usedDays = request.days;
    request.charges[0].reservedDays = 0;
    request.charges[0].availableDays = request.charges[0].allocatedDays - request.days;
    request.history.push({ action: "APPROVED", actor: "Agent RH", date: new Date().toISOString() });
    return response(200, { request });
  }
  const leaveDetail = /^\/api\/leave-requests\/(\d+)$/u.exec(path);
  if (leaveDetail) return response(200, { request: leaveRequests.find(item => item.id === Number(leaveDetail[1])) });
  if (path === "/api/leave-types") {
    if (deferLeaveCatalog) return new Promise(resolve => pendingLeaveCatalogResponses.push(resolve));
    return response(200, { types: leaveCatalogMode === "empty" ? [] : leaveTypes });
  }
  throw new Error(`Unexpected request: ${path}`);
};

const listeners = {};
const app = {
  innerHTML: "",
  addEventListener(type, callback) { listeners[type] = callback; },
  querySelector() { return { focus() {} }; }
};
globalThis.document = {
  documentElement: { lang: "", dir: "" },
  title: "",
  getElementById(id) { return id === "app" ? app : { innerHTML: "" }; }
};
globalThis.window = {
  scrollTo() {},
  history: { replaceState(_state, _title, path) { pathname = path; } }
};

await import("../../src/main.js");
assert.equal(document.documentElement.lang, "ar", "Arabic must be the initial language");
assert.equal(document.documentElement.dir, "rtl");
// Exercise an explicit language selection before the existing French workflows.
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "fr" } }; } } });
await new Promise(setImmediate);
const { state } = await import("../../src/app/state.js");

function dispatchClick(action, dataset = {}) {
  const target = { dataset: { action, ...dataset }, closest() { return this; } };
  listeners.click({ target });
}
function click(action, dataset = {}) {
  dispatchClick(action, dataset);
  if (action !== "action-confirm" && state.actionConfirmation) dispatchClick("action-confirm");
}
function change(target) { listeners.change({ target }); }
function input(target) { listeners.input({ target }); }
function contains(text) { assert.ok(app.innerHTML.includes(text), `Expected rendered page to contain: ${text}`); }
function optionValues(id) {
  const select = app.innerHTML.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/select>`));
  assert.ok(select, `Expected select #${id}`);
  return [...select[1].matchAll(/<option\b[^>]*value="([^"]*)"/g)].map(match => match[1]);
}
async function signIn(username) {
  await listeners.submit({ preventDefault() {}, target: { id: "login-form", elements: { username: { value: username }, password: { value: "test" } } } });
  await new Promise(setImmediate);
}
async function signOut() {
  click("sign-out");
  await new Promise(setImmediate);
}

await signIn("employee");
contains('data-page="leaveRequest"');
click("navigate", { page: "leaveRequest" });
await new Promise(setImmediate);
assert.deepEqual(optionValues("leave-type"), ["", "annual"]);
contains("Congé &lt;annuel&gt;");
assert.ok(!app.innerHTML.includes("Ancien congé"));

change({ id: "leave-type", value: "annual" });
assert.match(app.innerHTML, /id="leave-type"[^>]*aria-describedby="leave-duration-help"/);
assert.match(app.innerHTML, /id="leave-duration-help"/);
contains("30 jours");
assert.ok(!app.innerHTML.includes("indicatif"));
change({ id: "leave-start-date", value: "2026-02-30" });
change({ id: "leave-end-date", value: "2026-03-04" });
click("leave-next");
assert.match(app.innerHTML, /class="form-error" role="alert"/);

change({ id: "leave-start-date", value: "2026-03-05" });
change({ id: "leave-end-date", value: "2026-03-04" });
click("leave-next");
assert.match(app.innerHTML, /class="form-error" role="alert"/);

change({ id: "leave-end-date", value: "2026-03-06" });
input({ id: "leave-reason", value: "x".repeat(1001) });
click("leave-next");
assert.match(app.innerHTML, /class="form-error" role="alert"/);
contains("Le motif ne peut pas dépasser 1 000 caractères.");
assert.ok(app.innerHTML.includes('maxlength="1000"'));

change({ id: "leave-start-date", value: "2027-01-01" });
change({ id: "leave-end-date", value: "2027-02-09" });
input({ id: "leave-reason", value: "Motif & ampersand" });
click("leave-next");
await new Promise(setImmediate);
contains("dépasse la durée maximale");
change({ id: "leave-end-date", value: "2027-01-31" });
click("leave-next");
await new Promise(setImmediate);
contains("dépasse la durée maximale");
change({ id: "leave-end-date", value: "2027-01-30" });
click("leave-next");
await new Promise(setImmediate);
contains("Vérifier");
contains("Congé &lt;annuel&gt;");
contains("Motif &amp; ampersand");
contains("Samira Benali");
contains("EMP-00128");
contains("2027-01-01");
contains("2027-01-30");

const leavePostsBeforeCancel = calls.filter(call => call.path === "/api/leave-requests" && call.options.method === "POST").length;
dispatchClick("leave-submit");
assert.equal(state.actionConfirmation?.kind, "submit");
assert.equal(calls.filter(call => call.path === "/api/leave-requests" && call.options.method === "POST").length, leavePostsBeforeCancel,
  "opening submit confirmation must not send the leave request");
dispatchClick("action-cancel");
assert.equal(state.actionConfirmation, null);
assert.ok(app.innerHTML.includes("Motif &amp; ampersand"), "cancelling preserves the reviewed request");

leaveTypes[0].active = false;
click("leave-submit");
await new Promise(setImmediate);
assert.match(app.innerHTML, /class="form-error" role="alert"/);
assert.ok(!app.innerHTML.includes("Étape 3"));
leaveTypes[0].active = true;
click("dashboard");
click("navigate", { page: "leaveRequest" });
await new Promise(setImmediate);
change({ id: "leave-type", value: "annual" });
change({ id: "leave-start-date", value: "2027-01-01" });
change({ id: "leave-end-date", value: "2027-01-30" });
click("leave-next");
await new Promise(setImmediate);
click("leave-submit");
await new Promise(setImmediate);
contains("Demande enregistrée");
contains("CONGE-000001");
assert.ok(app.innerHTML.includes('datetime="2027-01-01"'));
assert.ok(app.innerHTML.includes('datetime="2027-01-30"'));
contains("Congé &lt;annuel&gt;");
contains("Aucun motif indiqué");
contains("Samira Benali");
contains("EMP-00128");
assert.ok(calls.some(call => call.path === "/api/leave-requests" && call.options.method === "POST"));
click("language", { lang: "en" });
contains("Request leave");
contains("Your request is recorded");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("طلب إجازة");
contains("تم تسجيل طلبك");
click("language", { lang: "fr" });

await signOut();
assert.deepEqual(state.employeeLeaveRequests, []);
assert.deepEqual(state.employeeLeaveDraft, { typeId: "", startDate: "", endDate: "", reason: "", details: {} });
deferLeaveCatalog = true;
await signIn("employee");
click("navigate", { page: "leaveRequest" });
await new Promise(setImmediate);
assert.equal(pendingLeaveCatalogResponses.length, 1);
input({ id: "leave-reason", value: "temporary draft" });
await signOut();
assert.deepEqual(state.employeeLeaveRequests, []);
assert.deepEqual(state.employeeLeaveDraft, { typeId: "", startDate: "", endDate: "", reason: "", details: {} });
assert.deepEqual(state.employeeLeaveCatalog, []);
await signIn("employee");
click("navigate", { page: "leaveRequest" });
await new Promise(setImmediate);
assert.equal(pendingLeaveCatalogResponses.length, 2);
pendingLeaveCatalogResponses[1](response(200, { types: leaveTypes }));
await new Promise(setImmediate);
pendingLeaveCatalogResponses[0](response(200, { types: [{ id: "stale", names: { fr: "Ancien chargement", en: "Stale", ar: "قديم" }, active: true }] }));
await new Promise(setImmediate);
assert.deepEqual(state.employeeLeaveCatalog.map(type => type.id), ["annual"]);
assert.ok(!app.innerHTML.includes("Ancien chargement"));

deferLeaveCatalog = false;
leaveCatalogMode = "empty";
click("dashboard");
click("navigate", { page: "leaveRequest" });
await new Promise(setImmediate);
contains("Aucun type de congé actif");
assert.ok(app.innerHTML.includes('data-action="dashboard"'));

await signOut();
await signIn("admin");
assert.ok(!app.innerHTML.includes('data-page="leaveRequest"'));
click("navigate", { page: "leaveRequest" });
assert.ok(!app.innerHTML.includes('id="leave-type"'));

await signOut();
await signIn("employee");
click("navigate", { page: "myLeaves" });
await new Promise(setImmediate);
contains("CONGE-000001");
click("open-leave-request", { id: "1" });
contains("Détail du congé");
contains("Demande déposée");
click("page-return", { page: "myLeaves" });
contains("Demandes de congé");

await signOut();
await signIn("rh");
click("navigate", { page: "leave" });
await new Promise(setImmediate);
contains("CONGE-000001");
click("open-leave-request", { id: "1" });
click("show-leave-allocate");
contains("Définir le solde");
input({ id: "leave-allocation-days", value: "50" });
input({ id: "leave-allocation-reason", value: "Droits vérifiés au dossier RH" });
click("confirm-leave-allocation");
await new Promise(setImmediate);
assert.ok(calls.some(call => call.path === "/api/hr/leave-balances"));
click("show-leave-approve");
contains("Confirmer l’approbation");
click("confirm-leave-decision");
await new Promise(setImmediate);
contains("Approuvée");
await signOut();
await signIn("employee");
click("navigate", { page: "myLeaves" });
await new Promise(setImmediate);
contains("Approuvée");

console.log("Leave request UI smoke test passed: submission, tracking, RH allocation and approval, translations, and session reset.");
