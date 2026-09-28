import assert from "node:assert/strict";

const users = {
  employee: { id: "3", username: "employee", role: "employee", roleId: "employee", permissions: ["requests.create", "requests.view_own", "documents.view_own"], displayName: "Samira Benali" },
  rh: { id: "2", username: "rh", role: "hr", roleId: "hr", permissions: ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "history.view"], displayName: "Agent RH" },
  admin: { id: "1", username: "admin", role: "admin", roleId: "admin", permissions: ["accounts.review", "roles.manage", "users.view", "audit.view"], displayName: "Administrateur" }
};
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
  if (path === "/api/admin/access") return response(200, { roles: [], permissions: [] });
  if (path === "/api/admin/users") return response(200, { users: [] });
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

click("new-request");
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
contains("Gestion des accès");
click("history");
contains("Demande déposée");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("وزارة المحروقات والمناجم");
click("language", { lang: "en" });
assert.equal(document.documentElement.dir, "ltr");
contains("History");
assert.ok(calls.some(call => call.path === "/api/auth/logout"));

console.log("Frontend smoke test passed: login errors, server roles, employee/RH/admin routing, logout, FR/EN/AR.");
