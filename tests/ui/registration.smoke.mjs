import assert from "node:assert/strict";

let sessionUser = null;
let path = "/";
let verified = false;
let selectedRole = "";
const applications = [];
const accounts = new Map([
  ["admin", { password: "test-only", user: { id: "admin", username: "admin", role: "admin", roleId: "admin", permissions: ["accounts.review", "users.view", "audit.view", "catalog.manage"], displayName: "Administrator" } }]
]);
const makeResponse = (status, body = null) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: () => body ? "application/json" : null },
  json: async () => body
});
globalThis.fetch = async (url, options = {}) => {
  if (url === "/api/auth/session") {
    return sessionUser ? makeResponse(200, { user: sessionUser, csrfToken: "session-csrf" }) :
      makeResponse(401, { csrfToken: "guest-csrf" });
  }
  if (url === "/api/registration-requests") {
    assert.equal(options.headers["X-CSRF-Token"], "guest-csrf");
    const body = JSON.parse(options.body);
    const requestId = body.email === "rejected@example.com" ? "opaque-rejection-id" : "opaque-application-id";
    applications.push({ ...body, requestId, status: "pending", submittedAt: new Date().toISOString() });
    return makeResponse(202, { requestId, status: "pending" });
  }
  if (url === "/api/admin/registration-requests") {
    assert.equal(sessionUser?.role, "admin");
    const requests = applications.map(({ password, ...publicFields }) => publicFields);
    assert.ok(!JSON.stringify(requests).includes("strong-password-123"));
    return makeResponse(200, { requests });
  }
  if (url === "/api/admin/users") return makeResponse(200, { users: [...accounts.values()].map(item => item.user) });
  if (url === "/api/document-types") return makeResponse(200, { types: [
    { id: "workCertificate", kind: "attestation", names: { fr: "Attestation de travail", en: "Employment certificate", ar: "شهادة عمل" } },
    { id: "salaryCertificate", kind: "attestation", names: { fr: "Attestation de salaire", en: "Salary certificate", ar: "شهادة راتب" } },
    { id: "employmentCertificate", kind: "certificat", names: { fr: "Certificat d'emploi", en: "Employment record", ar: "إثبات التوظيف" } }
  ] });
  if (url === "/api/admin/registration-requests/opaque-application-id/approve") {
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    assert.deepEqual(JSON.parse(options.body), { verifiedAgainstHrRecord: true, roleId: "employee" });
    const application = applications[0];
    application.status = "approved";
    accounts.set(application.email, {
      password: application.password,
      user: {
        id: "new-employee", username: application.email, role: "employee", roleId: "employee",
        permissions: ["requests.create", "requests.view_own", "documents.view_own"],
        displayName: `${application.firstName} ${application.lastName}`,
        employeeNumber: application.employeeNumber
      }
    });
    return makeResponse(200, { requestId: application.requestId, status: "approved" });
  }
  if (url === "/api/admin/registration-requests/opaque-rejection-id/reject") {
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const application = applications.find(item => item.requestId === "opaque-rejection-id");
    application.status = "rejected";
    return makeResponse(200, { requestId: application.requestId, status: "rejected" });
  }
  if (url === "/api/auth/login") {
    assert.equal(options.headers["X-CSRF-Token"], "guest-csrf");
    const { username, password } = JSON.parse(options.body);
    const account = accounts.get(username);
    if (!account || account.password !== password) return makeResponse(401, { error: "Invalid username or password" });
    sessionUser = account.user;
    return makeResponse(200, { user: sessionUser, csrfToken: "session-csrf" });
  }
  if (url === "/api/auth/logout") {
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    sessionUser = null;
    return makeResponse(204);
  }
  throw new Error(`Unexpected API call: ${url}`);
};

const listeners = {};
const resultNodes = new Map([
  ["account-request-results", { innerHTML: "" }],
  ["user-results", { innerHTML: "" }]
]);
const app = {
  innerHTML: "",
  addEventListener(type, handler) { listeners[type] = handler; },
  querySelector(selector) {
    if (selector === "#identity-verified") return { checked: verified };
    if (selector === "#account-role") return { value: selectedRole };
    return { focus() {} };
  }
};
globalThis.document = {
  documentElement: { lang: "", dir: "" },
  title: "",
  getElementById(id) { return id === "app" ? app : resultNodes.get(id) || { innerHTML: "" }; }
};
globalThis.window = {
  scrollTo() {},
  history: { replaceState(_state, _title, destination) { path = destination; } }
};

await import("../../src/main.js");
await new Promise(setImmediate);

const contains = value => assert.ok(app.innerHTML.includes(value), `Expected: ${value}`);
const click = (action, dataset = {}) => listeners.click({
  target: { dataset: { action, ...dataset }, closest() { return this; } }
});
const form = (id, values) => ({
  id,
  elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]))
});
const submit = target => listeners.submit({ preventDefault() {}, target });
const flush = () => new Promise(setImmediate);

contains("Créer un compte");
click("create-account");
contains("Matricule");
click("language", { lang: "ar" });
contains("إنشاء حساب");
assert.equal(document.documentElement.dir, "rtl");
click("language", { lang: "fr" });
const registration = form("registration-form", {
  employeeNumber: "EMP-00888", firstName: "Nadia", lastName: "Test",
  dateOfBirth: "1994-03-12", email: "nadia.test@example.com",
  phone: "+213555123456", password: "strong-password-123",
  confirmPassword: "strong-password-123"
});
await submit(registration);
contains("Demande de compte envoyée");
assert.ok(!app.innerHTML.includes("opaque-application-id"));
assert.equal(registration.elements.password.value, "");
click("login");
await submit(form("login-form", { username: "nadia.test@example.com", password: "strong-password-123" }));
contains("Identifiant ou mot de passe incorrect");
await submit(form("login-form", { username: "admin", password: "test-only" }));
await flush();
assert.equal(path, "/admin");
click("account-requests");
contains("Nadia");
assert.ok(app.innerHTML.includes('data-page="accountRequests" aria-current="page"'));
assert.ok(app.innerHTML.includes('data-page="users"'));
assert.ok(!app.innerHTML.includes('data-page="access"'));
listeners.change({ target: { id: "account-request-status", value: "approved" } });
assert.ok(!resultNodes.get("account-request-results").innerHTML.includes("Nadia"));
listeners.change({ target: { id: "account-request-status", value: "pending" } });
assert.ok(resultNodes.get("account-request-results").innerHTML.includes("Nadia"));
listeners.input({ target: { id: "account-request-search", value: "nomatch" } });
assert.ok(!resultNodes.get("account-request-results").innerHTML.includes("Nadia"));
listeners.input({ target: { id: "account-request-search", value: "NÁDIA" } });
assert.ok(resultNodes.get("account-request-results").innerHTML.includes("Nadia"));
click("navigate", { page: "users" });
contains("Utilisateurs");
assert.ok(app.innerHTML.includes('data-page="users" aria-current="page"'));
assert.ok(!app.innerHTML.includes('id="role-form"'));
listeners.change({ target: { id: "user-role", value: "employee" } });
assert.ok(!resultNodes.get("user-results").innerHTML.includes("Administrator"));
listeners.change({ target: { id: "user-role", value: "admin" } });
assert.ok(resultNodes.get("user-results").innerHTML.includes("Administrator"));
listeners.input({ target: { id: "user-search", value: "nomatch" } });
assert.ok(!resultNodes.get("user-results").innerHTML.includes("Administrator"));
listeners.input({ target: { id: "user-search", value: "ADMIN" } });
assert.ok(resultNodes.get("user-results").innerHTML.includes("Administrator"));
click("language", { lang: "en" });
contains("Users");
click("language", { lang: "ar" });
contains("المستخدمون");
click("language", { lang: "fr" });
click("account-requests");
click("language", { lang: "ar" });
contains("طلبات الحسابات");
click("language", { lang: "fr" });
click("open-account-request", { id: "opaque-application-id" });
contains("EMP-00888");
assert.ok(app.innerHTML.includes('data-page="accountRequests" aria-current="page"'));
click("show-approve-account");
contains('<option value="employee"');
contains('<option value="hr"');
contains('<option value="admin"');
click("confirm-approve-account");
contains("Choisissez un rôle avant");
selectedRole = "employee";
click("confirm-approve-account");
contains("Confirmez la vérification");
verified = true;
click("confirm-approve-account");
await flush();
contains("Approuvée");

click("sign-out");
await flush();
await submit(form("login-form", { username: "nadia.test@example.com", password: "strong-password-123" }));
assert.equal(path, "/employee");
contains("Bonjour, Nadia Test");
assert.ok(app.innerHTML.includes('data-action="new-request"'));
click("my-requests");
assert.ok(!app.innerHTML.includes("DEM-001043"));
click("navigate", { page: "profile" });
contains("Nadia Test");
contains("EMP-00888");
assert.ok(!app.innerHTML.includes("Samira Benali"));

click("sign-out");
await flush();
click("create-account");
await submit(form("registration-form", {
  employeeNumber: "EMP-00999", firstName: "<img src=x onerror=alert(1)>", lastName: "Test",
  dateOfBirth: "1992-05-14", email: "rejected@example.com",
  phone: "", password: "another-strong-password", confirmPassword: "another-strong-password"
}));
contains("Demande de compte envoyée");
click("login");
await submit(form("login-form", { username: "admin", password: "test-only" }));
await flush();
click("account-requests");
contains("&lt;img src=x onerror=alert(1)&gt;");
assert.ok(!app.innerHTML.includes("<img src=x onerror=alert(1)>"));
click("open-account-request", { id: "opaque-rejection-id" });
click("show-reject-account");
click("confirm-reject-account");
await flush();
contains("Refusée");
click("sign-out");
await flush();
await submit(form("login-form", { username: "rejected@example.com", password: "another-strong-password" }));
contains("Identifiant ou mot de passe incorrect");

console.log("Registration UI smoke test passed: request, pending login denial, admin verification, approval, rejection, new employee identity.");
