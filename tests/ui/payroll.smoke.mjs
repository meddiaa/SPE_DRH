import assert from "node:assert/strict";

const users = {
  hr: { id: "2", username: "hr", role: "hr", permissions: ["requests.view", "employees.view", "employees.manage", "payroll.view"], displayName: "Agent RH" },
  limitedHr: { id: "4", username: "limitedHr", role: "hr", permissions: ["requests.view", "employees.view", "employees.manage"], displayName: "Agent RH" }
};
let sessionUser = null;
const calls = [];
const response = (status, body = null) => ({
  status, ok: status >= 200 && status < 300,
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
  throw new Error(`Unexpected request: ${path}`);
};

const listeners = {};
const payrollResults = { innerHTML: "" };
const app = {
  innerHTML: "",
  addEventListener(type, callback) { listeners[type] = callback; },
  querySelector(selector) { return selector === "#payroll-results" ? payrollResults : { focus() {} }; }
};
globalThis.document = {
  documentElement: { lang: "", dir: "" },
  title: "",
  getElementById(id) { return id === "app" ? app : { innerHTML: "" }; }
};
globalThis.window = { scrollTo() {}, history: { replaceState() {} } };

await import("../../src/main.js");
assert.equal(document.documentElement.lang, "ar", "Arabic must be the initial language");
assert.equal(document.documentElement.dir, "rtl");
// Exercise an explicit language selection before the existing French workflows.
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "fr" } }; } } });
await new Promise(setImmediate);
const { state } = await import("../../src/app/state.js");

function click(action, dataset = {}) {
  const target = { dataset: { action, ...dataset }, closest() { return this; }, setAttribute() {} };
  listeners.click({ target });
}
function input(target) { listeners.input({ target }); }
function change(target) { listeners.change({ target }); }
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
contains('data-page="payroll"');
click("navigate", { page: "payroll" });
contains("Données de démonstration fictives");
contains("Période de paie");
contains("En cours");
contains("Agent exemple 01");
contains("Voir l’aperçu");
assert.ok(app.innerHTML.includes('<label for="payroll-search">'));
assert.ok(app.innerHTML.includes('<label for="payroll-period">'));
assert.ok(app.innerHTML.includes('data-action="payroll-open"'));
assert.ok(!app.innerHTML.includes("72 500"), "Amounts stay hidden in the employee list");
change({ id: "payroll-period", value: "1900-01" });
assert.equal(state.payrollPeriod, "2026-08");
contains("Agent exemple 01");
contains("Agent exemple 02");
change({ id: "payroll-period", value: "2026-07" });
assert.equal(state.payrollPeriod, "2026-07");
contains("Juillet 2026");
change({ id: "payroll-period", value: "2026-08" });
contains("Août 2026");

input({ id: "payroll-search", value: "EMP-DEMO-002" });
assert.ok(payrollResults.innerHTML.includes("Agent exemple 02"));
assert.ok(!payrollResults.innerHTML.includes("Agent exemple 01"));
click("payroll-open", { recordId: "payroll-2026-08-02" });
contains("Traitement de base");
contains("Primes et indemnités");
contains("Retenues");
contains("Brut");
contains("Net");
contains("Bulletin de paie");
contains("Aucun bulletin n'a été généré pour cet exemple.");
assert.ok(!app.innerHTML.includes("PAY-DEMO-2026-08-02"));
assert.ok(!app.innerHTML.includes("Téléchargement indisponible"));
click("payroll-back");
input({ id: "payroll-search", value: "" });
click("payroll-open", { recordId: "payroll-2026-08-01" });
contains("PAY-DEMO-2026-08-01");
assert.ok(app.innerHTML.includes("Téléchargement indisponible"));
assert.ok(app.innerHTML.includes("<button type=\"button\" class=\"button button--secondary\" disabled"));
const formatDzd = amount => new Intl.NumberFormat("fr-DZ", { style: "currency", currency: "DZD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
assert.ok(app.innerHTML.includes(formatDzd(72500)), "Base amount appears in the selected fictional record");
assert.ok(app.innerHTML.includes(formatDzd(83000)), "Gross total appears in the selected fictional record");
assert.ok(app.innerHTML.includes(formatDzd(78500)), "Net total appears in the selected fictional record");
assert.ok(!app.innerHTML.includes("file_path"));
assert.ok(!app.innerHTML.includes('data-action="download"'));
assert.ok(!calls.some(call => call.path.includes("payroll")));

click("language", { lang: "en" });
contains("Sample data only");
contains("Base salary");
contains("Payslip");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("بيانات تجريبية وهمية");
contains("المبلغ الصافي");

click("payroll-back");
change({ id: "payroll-period", value: "2026-07" });
input({ id: "payroll-search", value: "EMP-DEMO-002" });
click("payroll-open", { recordId: "payroll-2026-07-02" });
assert.equal(state.payrollSelectedRecordId, "payroll-2026-07-02");
await signOut();
assert.equal(state.payrollSearch, "");
assert.equal(state.payrollPeriod, "2026-08");
assert.equal(state.payrollSelectedRecordId, null);
await signIn("hr");
assert.equal(state.payrollSearch, "");
assert.equal(state.payrollPeriod, "2026-08");
assert.equal(state.payrollSelectedRecordId, null);
click("language", { lang: "fr" });
click("navigate", { page: "payroll" });
contains("Agent exemple 01");
contains("Agent exemple 02");
await signOut();
await signIn("limitedHr");
assert.ok(!app.innerHTML.includes('data-page="payroll"'));
click("navigate", { page: "payroll" });
assert.ok(!app.innerHTML.includes("Agent exemple 01"));
assert.ok(!app.innerHTML.includes("PAY-DEMO-2026-08-02"));

assert.equal(calls.filter(call => call.path.includes("payroll")).length, 0);
console.log("Payroll UI smoke test passed: permission gate, fictional search and detail, read-only payslip metadata, and FR/EN/AR RTL.");
