import assert from "node:assert/strict";

const users = {
  hr: { id: "2", username: "hr", role: "hr", permissions: ["requests.view", "employees.view"], displayName: "Agent RH" },
  employee: { id: "3", username: "employee", role: "employee", permissions: ["requests.create", "requests.view_own"], displayName: "Samira Benali", employeeNumber: "EMP-00128" }
};
let sessionUser = null;
const calls = [];
let employeeListFailure = false;
let employeeDetailFailure = false;
const employees = [{ id: 18, employeeNumber: "EMP-00128", firstName: "Samira", lastName: "Benali", employmentStatus: "ACTIVE",
  direction: { id: 4, name: "Direction des ressources humaines", type: "direction", parentId: null },
  position: { id: 3, title: "Attachée principale" }, grade: { id: 2, name: "Administrateur", level: 12 } }];
const detail = { ...employees[0], dateOfBirth: "1991-02-03", placeOfBirth: "Alger", email: "samira@example.test", phone: "0550000000", recruitmentDate: "2015-04-12",
  careerEvents: [{ id: 1, type: "RECRUITMENT", effectiveDate: "2015-04-12", decisionNumber: "DEC-15", decisionDate: "2015-04-10", description: "Recrutement",
    previousDirection: null, newDirection: "Direction des ressources humaines", previousPosition: null, newPosition: "Attachée principale", previousGrade: null, newGrade: "Administrateur" }] };
const response = (status, body = null) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => body ? "application/json" : null }, json: async () => body });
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
  if (path.startsWith("/api/hr/employees?")) {
    if (employeeListFailure) return response(503, { error: "unavailable" });
    const url = new URL(path, "http://local");
    const query = url.searchParams.get("q") || "";
    const page = Number(url.searchParams.get("page")) || 1;
    return response(200, { employees: query === "absent" ? [] : employees, page, pageSize: 25, total: query === "absent" ? 0 : 26 });
  }
  if (path === "/api/hr/employees/18") return employeeDetailFailure ? response(503, { error: "unavailable" }) : response(200, { employee: detail });
  throw new Error(`Unexpected request: ${path}`);
};

const listeners = {};
const results = { innerHTML: "" };
const app = { innerHTML: "", addEventListener(type, callback) { listeners[type] = callback; },
  querySelector(selector) { return selector === "#employee-results" ? results : { focus() {} }; } };
globalThis.document = { documentElement: { lang: "", dir: "" }, title: "", getElementById(id) { return id === "app" ? app : { innerHTML: "" }; } };
globalThis.window = { scrollTo() {}, history: { replaceState() {} } };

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
function input(target) { listeners.input({ target }); }
async function submit(id) {
  await listeners.submit({ preventDefault() {}, target: { id } });
  await new Promise(setImmediate);
}
function contains(text) { assert.ok(app.innerHTML.includes(text), `Expected rendered page to contain: ${text}`); }
async function signIn(username) {
  await listeners.submit({ preventDefault() {}, target: { id: "login-form", elements: { username: { value: username }, password: { value: "test" } } } });
  await new Promise(setImmediate);
}
async function signOut() {
  click("sign-out");
  await new Promise(setImmediate);
}

await signIn("hr");
click("navigate", { page: "employees" });
contains("Chargement du répertoire des employés");
await new Promise(setImmediate);
contains("Employés");
contains("Samira Benali");
assert.ok(!app.innerHTML.includes("samira@example.test"));
assert.deepEqual(calls.filter(call => call.path.startsWith("/api/hr/employees")).map(call => call.path), ["/api/hr/employees?q=&page=1"]);

input({ id: "employee-search", value: "absent" });
assert.equal(state.employeeSearch, "absent");
await submit("employee-search-form");
assert.ok(app.innerHTML.includes("Aucun agent ne correspond"));
input({ id: "employee-search", value: "EMP-00128" });
await submit("employee-search-form");
assert.ok(app.innerHTML.includes("Samira Benali"));
click("employee-page", { page: "2" });
await new Promise(setImmediate);
assert.equal(state.employeePage, 2);
assert.ok(calls.some(call => call.path.endsWith("q=EMP-00128&page=2")));

click("employee-open", { employeeId: "18" });
await new Promise(setImmediate);
contains("Dossier administratif de l’employé");
contains("samira@example.test");
contains("DEC-15");
assert.equal(calls.filter(call => call.path === "/api/hr/employees/18").length, 1);
click("employee-back");
contains("Employés");
assert.equal(state.employeeSelectedId, null);
employeeListFailure = true;
click("reload-employees");
await new Promise(setImmediate);
contains("Le répertoire des employés est indisponible");
employeeListFailure = false;
click("reload-employees");
await new Promise(setImmediate);
contains("Samira Benali");
employeeDetailFailure = true;
click("employee-open", { employeeId: "18" });
await new Promise(setImmediate);
contains("Le dossier de cet employé est indisponible");
employeeDetailFailure = false;
click("reload-employees");
await new Promise(setImmediate);
contains("samira@example.test");

click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("الموظفون");

click("employee-open", { employeeId: "18" });
await new Promise(setImmediate);
contains("samira@example.test");
await signOut();
assert.equal(state.hrEmployees.length, 0);
assert.equal(state.employeeDetail, null);
assert.equal(state.employeeSelectedId, null);
assert.ok(!app.innerHTML.includes("samira@example.test"));
await signIn("employee");
assert.equal(state.role, "employee");
assert.equal(state.hrEmployees.length, 0);
assert.equal(state.employeeDetail, null);
assert.ok(!app.innerHTML.includes("samira@example.test"));
assert.ok(!app.innerHTML.includes('data-page="employees"'));
click("navigate", { page: "employees" });
assert.ok(!app.innerHTML.includes("Répertoire des employés"));

console.log("Personnel dossier UI smoke test passed: limited directory data, search, explicit detail loading, translations, and permission gating.");
