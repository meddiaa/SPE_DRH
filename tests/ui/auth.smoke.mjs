import assert from "node:assert/strict";

const users = {
  employee: { id: "3", username: "employee", role: "employee", roleId: "employee", permissions: ["requests.create", "requests.view_own", "documents.view_own"], displayName: "Samira Benali" },
  rh: { id: "2", username: "rh", role: "hr", roleId: "hr", permissions: ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "history.view"], displayName: "Agent RH" },
  admin: { id: "1", username: "admin", role: "admin", roleId: "admin", permissions: ["accounts.review", "users.view", "audit.view", "catalog.manage"], displayName: "Administrateur" }
};
const catalogTypes = [
  { id: "workCertificate", kind: "attestation", names: { fr: "Attestation de travail", en: "Employment certificate", ar: "شهادة عمل" } },
  { id: "salaryCertificate", kind: "attestation", names: { fr: "Attestation de salaire", en: "Salary certificate", ar: "شهادة راتب" } },
  { id: "employmentCertificate", kind: "certificat", names: { fr: "Certificat d'emploi", en: "Employment record", ar: "إثبات التوظيف" } }
];
let sessionUser = null;
let pathname = "/";
const calls = [];
const response = (status, body = null) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: () => body ? "application/json" : null },
  json: async () => body
});
globalThis.fetch = async (path, options = {}) => {
  calls.push({ path, options });
  if (path === "/api/auth/session") {
    return sessionUser ? response(200, { user: sessionUser, csrfToken: "session-csrf" }) :
      response(401, { csrfToken: "guest-csrf" });
  }
  if (path === "/api/auth/login") {
    assert.equal(options.headers["X-CSRF-Token"], "guest-csrf");
    const { username, password } = JSON.parse(options.body);
    if (password !== "test" || !users[username]) return response(401, { error: "invalid_credentials" });
    sessionUser = users[username];
    return response(200, { user: sessionUser, csrfToken: "session-csrf" });
  }
  if (path === "/api/auth/logout") {
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    sessionUser = null;
    return response(204);
  }
  if (path === "/api/admin/registration-requests") return response(200, { requests: [] });
  if (path === "/api/admin/users") return response(200, { users: [] });
  if (path === "/api/document-types") return response(200, { types: catalogTypes });
  if (path === "/api/admin/document-types") {
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const type = { id: "type-new", ...JSON.parse(options.body) };
    catalogTypes.push(type);
    return response(201, { type });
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
await new Promise(setImmediate);

function click(action, dataset = {}) {
  const target = { dataset: { action, ...dataset }, closest() { return this; } };
  listeners.click({ target });
}
function change(target) { listeners.change({ target }); }
function contains(text) { assert.ok(app.innerHTML.includes(text), `Expected rendered page to contain: ${text}`); }
async function signIn(username, password = "test") {
  await listeners.submit({
    preventDefault() {},
    target: { id: "login-form", elements: { username: { value: username }, password: { value: password } } }
  });
}
async function signOut() {
  click("sign-out");
  await new Promise(setImmediate);
}

contains("Se connecter");
assert.equal(pathname, "/");
assert.ok(!app.innerHTML.includes("role-select"));
assert.ok(!app.innerHTML.includes("demo-banner"));
await signIn("employee", "wrong");
contains("Identifiant ou mot de passe incorrect");
await signIn("employee");
assert.equal(pathname, "/employee");
contains("Bonjour, Samira");
contains('src="assets/flagpng.png"');
assert.ok(!app.innerHTML.includes("role-select"));
click("navigate", { page: "users" });
contains("Bonjour, Samira");

const catalogReadsBeforeRequest = calls.filter(call => call.path === "/api/document-types").length;
click("new-request");
await new Promise(setImmediate);
assert.ok(calls.filter(call => call.path === "/api/document-types").length > catalogReadsBeforeRequest);
change({ name: "documentType", value: "workCertificate" });
click("request-next");
click("request-submit");
contains("DEM-001044");
await signOut();
assert.equal(pathname, "/");
contains("Se connecter");

await signIn("rh");
assert.equal(pathname, "/hr");
click("requests");
click("open-request", { id: "1043" });
click("take");
contains("En cours");
click("approve");
contains("Approuvée");
click("show-issue");
click("confirm-issue");
contains("Délivrée");
await signOut();

await signIn("admin");
assert.equal(pathname, "/admin");
contains("Demandes de comptes");
contains("Utilisateurs");
click("navigate", { page: "documentCatalog" });
contains("Catalogue des documents");
await listeners.submit({ preventDefault() {}, target: {
  id: "catalog-form",
  elements: {
    kind: { value: "certificat" },
    nameFr: { value: "Certificat de stage" },
    nameEn: { value: "Internship certificate" },
    nameAr: { value: "شهادة تربص" }
  }
} });
contains("Certificat de stage");
click("history");
contains("Demande déposée");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("وزارة المحروقات والمناجم");
click("language", { lang: "en" });
assert.equal(document.documentElement.dir, "ltr");
contains("History");
await signOut();
await signIn("employee");
click("new-request");
await new Promise(setImmediate);
contains("Internship certificate");
click("navigate", { page: "documentCatalog" });
contains("Internship certificate");
assert.ok(!app.innerHTML.includes('data-page="documentCatalog"'));
assert.ok(calls.some(call => call.path === "/api/auth/logout"));

console.log("Frontend smoke test passed: login errors, server roles, employee/RH/admin routing, logout, FR/EN/AR.");
