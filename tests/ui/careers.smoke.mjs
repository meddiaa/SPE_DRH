import assert from "node:assert/strict";

const users = {
  hr: { id: "2", username: "hr", role: "hr", permissions: ["requests.view", "employees.view", "employees.manage"], displayName: "Agent RH" },
  employee: { id: "3", username: "employee", role: "employee", permissions: ["requests.create", "requests.view_own"], displayName: "Samira Benali", employeeNumber: "EMP-00128" }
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
const careerResults = { innerHTML: "" };
const app = {
  innerHTML: "",
  addEventListener(type, callback) { listeners[type] = callback; },
  querySelector(selector) { return selector === "#career-results" ? careerResults : { focus() {} }; }
};
globalThis.document = {
  documentElement: { lang: "", dir: "" },
  title: "",
  getElementById(id) { return id === "app" ? app : { innerHTML: "" }; }
};
globalThis.window = { scrollTo() {}, history: { replaceState() {} } };

await import("../../src/main.js");
await new Promise(setImmediate);
const { state } = await import("../../src/app/state.js");

function click(action, dataset = {}) {
  const target = { dataset: { action, ...dataset }, closest() { return this; } };
  listeners.click({ target });
}
function input(target) { listeners.input({ target }); }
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
contains('data-page="careers"');
click("navigate", { page: "careers" });
contains("Rechercher un agent");
contains("Données de démonstration fictives");
contains("Samira Benali");
assert.ok(!app.innerHTML.includes("Échelon"));

input({ id: "career-search", value: "Yacine" });
assert.equal(state.careerSearch, "Yacine");
assert.ok(careerResults.innerHTML.includes("Yacine Amrani"));
assert.ok(!careerResults.innerHTML.includes("Samira Benali"));
click("career-open", { employeeId: "emp-00128" });
contains("Grade actuel");
contains("Référence de décision");
contains("Date d’effet");
assert.ok(app.innerHTML.includes('aria-describedby="career-decision-note"'));
assert.ok(app.innerHTML.includes('data-action="career-back"'));
click("language", { lang: "en" });
contains("Current grade");
contains("Add a decision");
contains("Sample grade B");
contains("Human Resources Directorate");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("الرتبة الحالية");
contains("إضافة قرار");
contains("رتبة تجريبية ب");
contains("مديرية الموارد البشرية");
click("career-back");
contains("بيانات تجريبية وهمية");
click("career-open", { employeeId: "emp-00094" });
const timeline = app.innerHTML.split('<ol class="timeline">')[1].split("</ol>")[0];
assert.equal((timeline.match(/<dt>الرتبة<\/dt>/gu) || []).length, 1);
assert.ok(timeline.includes("الوضعية السابقة:"));
assert.ok(timeline.includes("الوضعية الجديدة:"));
assert.ok(!timeline.includes("→"));
assert.deepEqual([...timeline.matchAll(/<time class="career-effective-date" datetime="([^"]+)"/gu)].map(([, date]) => date), ["2017-02-06", "2021-03-01", "2024-06-15"]);
click("navigate", { page: "careers" });
contains("البحث عن موظف");
assert.ok(!app.innerHTML.includes("الرتبة الحالية"));
assert.equal(calls.filter(call => call.path.startsWith("/api/career")).length, 0);

await signOut();
await signIn("employee");
assert.ok(!app.innerHTML.includes('data-page="careers"'));
click("navigate", { page: "careers" });
assert.ok(!app.innerHTML.includes("Dossier administratif"));

console.log("Career dossier UI smoke test passed: RH navigation, searchable fictional records, read-only dossier, translations, and permission gating.");
