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
  if (url === "/api/employee/profile") {
    assert.equal(sessionUser?.role, "employee");
    return makeResponse(200, { profile: { name: sessionUser.displayName, number: sessionUser.employeeNumber, direction: "Test direction" } });
  }
  if (url === "/api/document-types") return makeResponse(200, { types: [
    { id: "workCertificate", kind: "attestation", names: { fr: "Attestation de travail", en: "Employment certificate", ar: "شهادة عمل" } },
    { id: "salaryCertificate", kind: "attestation", names: { fr: "Attestation de salaire", en: "Salary certificate", ar: "شهادة راتب" } },
    { id: "employmentCertificate", kind: "certificat", names: { fr: "Certificat d'emploi", en: "Employment record", ar: "إثبات التوظيف" } }
  ] });
  if (url === "/api/document-requests") return makeResponse(200, { requests: [] });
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
    assert.deepEqual(JSON.parse(options.body), { reason: "Dossier RH incomplet" });
    const application = applications.find(item => item.requestId === "opaque-rejection-id");
    application.status = "rejected";
    application.rejectionReason = "Dossier RH incomplet";
    return makeResponse(200, { requestId: application.requestId, status: "rejected" });
  }
  if (url === "/api/auth/login") {
    assert.equal(options.headers["X-CSRF-Token"], "guest-csrf");
    const { username, password } = JSON.parse(options.body);
    const account = accounts.get(username);
    if (!account || account.password !== password) {
      const application = [...applications].reverse().find(item => item.email === username);
      if (application?.password === password) return application.status === "pending" ? makeResponse(403, { error: "account_pending" }) :
        makeResponse(403, { error: "account_rejected", reason: application.rejectionReason });
      return makeResponse(401, { error: "Invalid username or password" });
    }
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
const passwordInputs = new Map([
  ["#password", { type: "password", value: "login-secret" }],
  ["#reg-password", { type: "password", value: "registration-secret" }],
  ["#reg-confirmPassword", { type: "password", value: "registration-secret" }]
]);
const app = {
  innerHTML: "",
  addEventListener(type, handler) { listeners[type] = handler; },
  querySelector(selector) {
    if (passwordInputs.has(selector)) return passwordInputs.get(selector);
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
assert.equal(document.documentElement.lang, "ar", "Arabic must be the initial language");
assert.equal(document.documentElement.dir, "rtl");
// Exercise an explicit language selection before the existing French workflows.
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "fr" } }; } } });
await new Promise(setImmediate);

const contains = value => assert.ok(app.innerHTML.includes(value), `Expected: ${value}`);
const click = (action, dataset = {}) => {
  const target = {
    dataset: { action, ...dataset }, attributes: {},
    closest() { return this; },
    setAttribute(name, value) { this.attributes[name] = value; }
  };
  listeners.click({ target });
  return target;
};
const form = (id, values) => ({
  id,
  elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]))
});
const submit = target => listeners.submit({ preventDefault() {}, target });
const flush = () => new Promise(setImmediate);

contains("Créer un compte");
contains('data-action="toggle-password" data-field="password"');
contains('aria-controls="password" aria-pressed="false"');
contains('class="password-toggle__slash"');
const shownLogin = click("toggle-password", { field: "password" });
assert.equal(passwordInputs.get("#password").type, "text");
assert.equal(passwordInputs.get("#password").value, "login-secret");
assert.equal(shownLogin.attributes["aria-pressed"], "true");
assert.equal(shownLogin.attributes["aria-label"], "Masquer le mot de passe");
click("toggle-password", { field: "password" });
assert.equal(passwordInputs.get("#password").type, "password");
click("language", { lang: "en" });
contains('aria-label="Show password"');
click("language", { lang: "fr" });
click("create-account");
contains("Matricule");
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true"'));
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="login"[^>]*aria-label="Fermer"/);
assert.ok(app.innerHTML.includes('id="registration-form"'));
contains('data-action="toggle-password" data-field="reg-password"');
contains('data-action="toggle-password" data-field="reg-confirmPassword"');
const shownRegistration = click("toggle-password", { field: "reg-password" });
assert.equal(passwordInputs.get("#reg-password").type, "text");
assert.equal(passwordInputs.get("#reg-confirmPassword").type, "password");
assert.equal(passwordInputs.get("#reg-password").value, "registration-secret");
assert.equal(shownRegistration.attributes["aria-pressed"], "true");
click("toggle-password", { field: "reg-confirmPassword" });
assert.equal(passwordInputs.get("#reg-confirmPassword").type, "text");
click("toggle-password", { field: "reg-password" });
click("toggle-password", { field: "reg-confirmPassword" });
assert.equal(passwordInputs.get("#reg-password").type, "password");
assert.equal(passwordInputs.get("#reg-confirmPassword").type, "password");
await submit(form("login-form", { username: "admin", password: "test-only" }));
assert.equal(path, "/");
listeners.keydown({ key: "Escape", preventDefault() {} });
assert.ok(!app.innerHTML.includes('id="registration-form"'));
click("create-account");
click("language", { lang: "ar" });
contains("إنشاء حساب");
contains('aria-label="إظهار كلمة المرور"');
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
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true" aria-labelledby="registration-submitted-title"'));
contains("Revenez sur la page de connexion plus tard");
contains("motif du refus");
click("language", { lang: "en" });
contains("Return to the sign-in page later");
click("language", { lang: "ar" });
contains("عد إلى صفحة تسجيل الدخول لاحقاً");
click("language", { lang: "fr" });
assert.ok(!app.innerHTML.includes("opaque-application-id"));
assert.equal(registration.elements.password.value, "");
click("login");
assert.ok(!app.innerHTML.includes('id="registration-submitted-title"'));
await submit(form("login-form", { username: "nadia.test@example.com", password: "strong-password-123" }));
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true" aria-labelledby="account-status-title"'));
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="dismiss-account-status"[^>]*aria-label="Fermer"/);
contains('id="account-status-title"');
contains("Demande en attente");
contains("Votre demande de compte attend encore la validation");
assert.ok(!app.innerHTML.includes("Motif communiqué par l’administrateur"));
click("create-account");
assert.ok(app.innerHTML.includes('id="account-status-title"'));
click("dismiss-account-status");
assert.ok(!app.innerHTML.includes('id="account-status-title"'));
await submit(form("login-form", { username: "nadia.test@example.com", password: "wrong-password" }));
contains("Identifiant ou mot de passe incorrect");
assert.ok(!app.innerHTML.includes('id="account-status-title"'));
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
assert.match(app.innerHTML, /class="page-return"[^>]*>\s*<button[^>]*data-action="page-return"[^>]*data-page="accountRequests"/);
click("page-return", { page: "accountRequests" });
click("open-account-request", { id: "opaque-application-id" });
assert.ok(app.innerHTML.includes('data-page="accountRequests" aria-current="page"'));
click("show-approve-account");
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true"'));
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="cancel-account-review"[^>]*aria-label="Fermer"/);
click("cancel-account-review");
assert.ok(!app.innerHTML.includes('role="dialog" aria-modal="true"'));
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
await flush();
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
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true"'));
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="cancel-account-review"[^>]*aria-label="Fermer"/);
assert.ok(app.innerHTML.includes('id="account-reject-form"'));
await submit(form("account-reject-form", { reason: "" }));
contains("Indiquez un motif de 5 à 500 caractères");
await submit(form("account-reject-form", { reason: "Dossier RH incomplet" }));
await flush();
contains("Refusée");
contains("Dossier RH incomplet");
click("sign-out");
await flush();
await submit(form("login-form", { username: "rejected@example.com", password: "another-strong-password" }));
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true" aria-labelledby="account-status-title"'));
contains("Demande refusée");
contains("Votre demande de compte a été refusée");
contains("Dossier RH incomplet");
listeners.keydown({ key: "Escape", preventDefault() {} });
assert.ok(!app.innerHTML.includes("Dossier RH incomplet"));
await submit(form("login-form", { username: "rejected@example.com", password: "wrong-password" }));
contains("Identifiant ou mot de passe incorrect");
assert.ok(!app.innerHTML.includes('id="account-status-title"'));

console.log("Registration UI smoke test passed: request, pending login denial, admin verification, approval, rejection, new employee identity.");
