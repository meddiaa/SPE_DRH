import assert from "node:assert/strict";

const users = {
  hr: { id: "2", username: "hr", role: "hr", permissions: ["requests.view", "employees.view", "employees.manage", "payroll.view"], displayName: "Agent RH" },
  limitedHr: { id: "4", username: "limitedHr", role: "hr", permissions: ["requests.view", "employees.view", "employees.manage"], displayName: "Agent RH" }
};
const savedRecords = [
  { id: "81", employeeNumber: "EMP-018", name: "Meriem Test", status: "PAID" },
  { id: "82", employeeNumber: "EMP-019", name: "Nadir Test", status: "VALIDATED" }
];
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
  if (path === "/api/hr/payroll/periods") return response(200, { periods: [
    { id: "2098-07", year: 2098, month: 7, status: "VALIDATED" },
    { id: "2098-06", year: 2098, month: 6, status: "CLOSED" }
  ] });
  if (path.startsWith("/api/hr/payroll/periods/") && path.includes("/records?")) {
    const url = new URL(path, "http://localhost");
    const records = url.pathname.includes("2098-07") ? savedRecords : [
      { id: "83", employeeNumber: "EMP-018", name: "Meriem Test", status: "PAID" }
    ];
    const query = url.searchParams.get("q")?.toLocaleLowerCase() || "";
    return response(200, { records: records.filter(record => !query || `${record.name} ${record.employeeNumber}`.toLocaleLowerCase().includes(query)),
      page: Number(url.searchParams.get("page")) || 1, pageSize: 25, total: records.length });
  }
  if (path === "/api/hr/payroll/records/81") return response(200, { record: {
    id: "81", period: { id: "2098-07", year: 2098, month: 7, status: "VALIDATED" },
    employee: { number: "EMP-018", name: "Meriem Test" }, status: "PAID",
    amounts: { baseSalary: "72500.11", totalAllowances: "10500.00", totalDeductions: "4500.00", grossSalary: "83000.11", netSalary: "78500.11" },
    elements: [{ name: "Persisted allowance", type: "ALLOWANCE", amount: "10500.00" }],
    payslip: [{ reference: "PAY-DB-2098-07-81", generatedAt: "2098-08-02", version: 1 }]
  } });
  if (path === "/api/hr/payroll/records/82") return response(200, { record: {
    id: "82", period: { id: "2098-07", year: 2098, month: 7, status: "VALIDATED" },
    employee: { number: "EMP-019", name: "Nadir Test" }, status: "VALIDATED",
    amounts: { baseSalary: "64500.00", totalAllowances: "8000.00", totalDeductions: "5500.00", grossSalary: "72500.00", netSalary: "67000.00" },
    elements: [], payslip: []
  } });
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
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "en" } }; } } });
await new Promise(setImmediate);
const { state } = await import("../../src/app/state.js");

function dispatchClick(action, dataset = {}) {
  const target = { dataset: { action, ...dataset }, closest() { return this; }, setAttribute() {} };
  listeners.click({ target });
}
function click(action, dataset = {}) {
  dispatchClick(action, dataset);
  if (action !== "action-confirm" && state.actionConfirmation) dispatchClick("action-confirm");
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
click("navigate", { page: "payroll" });
await new Promise(setImmediate);
contains("Payroll period");
contains("Meriem Test");
assert.ok(app.innerHTML.includes('data-action="payroll-open"'));
assert.ok(!app.innerHTML.includes("Sample data only"), "normal mode uses persisted API data");
assert.ok(!app.innerHTML.includes("72500.11"), "amounts stay hidden in the employee list");
assert.ok(calls.some(call => call.path === "/api/hr/payroll/periods"));
assert.ok(calls.some(call => call.path.startsWith("/api/hr/payroll/periods/2098-07/records")));
change({ id: "payroll-period", value: "2098-06" });
await new Promise(setImmediate);
assert.equal(state.payrollPeriod, "2098-06");
contains("2098-06");
change({ id: "payroll-period", value: "2098-07" });
await new Promise(setImmediate);
input({ id: "payroll-search", value: "EMP-019" });
await new Promise(resolve => setTimeout(resolve, 350));
assert.ok(app.innerHTML.includes("Nadir Test"));
assert.ok(!app.innerHTML.includes("Meriem Test"));
input({ id: "payroll-search", value: "" });
await new Promise(resolve => setTimeout(resolve, 350));
click("payroll-open", { recordId: "81" });
await new Promise(setImmediate);
contains("Base salary");
contains("Gross");
contains("Net");
contains("PAY-DB-2098-07-81");
assert.ok(!app.innerHTML.includes("file_path"));
assert.ok(!app.innerHTML.includes('data-action="download"'));
assert.ok(calls.some(call => call.path === "/api/hr/payroll/records/81"));
click("payroll-back");
await new Promise(setImmediate);
await signOut();
assert.deepEqual(state.payrollRecords, []);
assert.equal(state.payrollDetail, null);
const payrollCallsBeforeUnauthorized = calls.filter(call => call.path.includes("/api/hr/payroll/")).length;
await signIn("limitedHr");
click("navigate", { page: "payroll" });
assert.ok(!app.innerHTML.includes('data-page="payroll"'), "limited HR cannot open payroll without payroll.view");
assert.equal(calls.filter(call => call.path.includes("/api/hr/payroll/")).length, payrollCallsBeforeUnauthorized,
  "unauthorized staff never call payroll endpoints");
console.log("Payroll persisted-data smoke passed.");
