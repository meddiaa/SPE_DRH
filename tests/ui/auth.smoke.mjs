import assert from "node:assert/strict";

const users = {
  employee: { id: "3", username: "employee@example.com", role: "employee", roleId: "employee", permissions: ["requests.create", "requests.view_own", "documents.view_own"], displayName: "Samira Benali", employeeNumber: "EMP-00128" },
  rh: { id: "2", username: "rh", role: "hr", roleId: "hr", permissions: ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "history.view"], displayName: "Agent RH" },
  admin: { id: "1", username: "admin", role: "admin", roleId: "admin", permissions: ["users.view", "audit.view", "catalog.manage", "leave_types.manage"], displayName: "Administrateur" }
};
const catalogTypes = [
  { id: "workCertificate", kind: "attestation", names: { fr: "Attestation de travail", en: "Employment certificate", ar: "شهادة عمل" } },
  { id: "salaryCertificate", kind: "attestation", names: { fr: "Attestation de salaire", en: "Salary certificate", ar: "شهادة راتب" } },
  { id: "employmentCertificate", kind: "certificat", names: { fr: "Certificat d'emploi", en: "Employment record", ar: "إثبات التوظيف" } }
];
catalogTypes.push({ id: "retiredAttestation", kind: "attestation", active: false, names: { fr: "Ancienne attestation", en: "Retired certificate", ar: "retired" } });
const leaveTypes = [];
const documentRequests = [{ id: 1043, employee: "self",
  person: { name: "Samira Benali", number: "EMP-00128", direction: "Direction des Ressources Humaines" },
  type: "workCertificate", status: "submitted", created: "2026-09-24T09:10:00Z", handler: null,
  history: [{ action: "createdAction", date: "2026-09-24T09:10:00Z", actor: "Samira Benali" }] }];
let sessionUser = null;
let pathname = "/";
let catalogMode = "ready";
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
  if (path.startsWith("/api/activity?")) {
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.method, undefined, "audit filters must load with GET");
    return response(200, { activity: [], page: 1, pageCount: 1, total: 0 });
  }
  if (path === "/api/admin/users") return response(200, { users: [] });
  if (path === "/api/employee/profile") {
    assert.equal(sessionUser?.role, "employee");
    return response(200, { profile: { name: sessionUser.displayName, number: sessionUser.employeeNumber,
      direction: "Direction des Ressources Humaines" } });
  }
  if (path === "/api/document-types") {
    if (catalogMode === "error") return response(503, { error: "catalog_unavailable" });
    return response(200, { types: catalogMode === "empty" ? [] : catalogTypes });
  }
  if (path === "/api/document-requests" && options.method === "POST") {
    assert.equal(sessionUser?.role, "employee");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const type = JSON.parse(options.body).typeId;
    const id = Math.max(...documentRequests.map(item => item.id)) + 1;
    const created = new Date().toISOString();
    const request = { id, employee: "self", person: documentRequests[0].person, type, status: "submitted",
      created, handler: null, history: [{ action: "createdAction", date: created, actor: "Samira Benali" }] };
    documentRequests.push(request);
    return response(201, { request });
  }
  if (path === "/api/document-requests") return response(200, { requests: sessionUser?.role === "employee" ?
    documentRequests.filter(item => item.employee === "self") : documentRequests });
  if (path === "/api/leave-requests") return response(200, { requests: [] });
  if (path === "/api/notifications") return response(200, { notifications: [], unreadCount: 0 });
  const detail = /^\/api\/document-requests\/(\d+)$/u.exec(path);
  if (detail) {
    const request = documentRequests.find(item => item.id === Number(detail[1]));
    return request ? response(200, { request }) : response(404, { error: "Not found" });
  }
  const transition = /^\/api\/document-requests\/(\d+)\/(take|approve|reject|issue)$/u.exec(path);
  if (transition) {
    assert.equal(sessionUser?.role, "hr");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const request = documentRequests.find(item => item.id === Number(transition[1]));
    request.status = { take: "in_progress", approve: "approved", reject: "rejected", issue: "issued" }[transition[2]];
    request.handler = "Agent RH";
    request.history.push({ action: { take: "takenAction", approve: "approvedAction", reject: "rejectedAction", issue: "issuedAction" }[transition[2]],
      date: new Date().toISOString(), actor: "Agent RH" });
    return response(200, { request });
  }
  if (path === "/api/leave-types") return response(200, { types: leaveTypes });
  if (path === "/api/admin/leave-types") {
    assert.equal(options.method, "POST");
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const type = { id: "leave-new", ...JSON.parse(options.body), active: true };
    leaveTypes.push(type);
    return response(201, { type });
  }
  if (path === "/api/admin/leave-types/leave-new") {
    assert.equal(options.method, "DELETE");
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const type = leaveTypes.find(item => item.id === "leave-new");
    type.active = false;
    return response(200, { type });
  }
  if (path === "/api/admin/document-types") {
    assert.equal(options.method, "POST");
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const type = { id: "type-new", ...JSON.parse(options.body) };
    catalogTypes.push(type);
    return response(201, { type });
  }
  if (path === "/api/admin/document-types/type-new") {
    assert.equal(options.method, "DELETE");
    assert.equal(sessionUser?.role, "admin");
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    const type = catalogTypes.find(item => item.id === "type-new");
    type.active = false;
    return response(200, { type });
  }
  throw new Error(`Unexpected request: ${path}`);
};

const listeners = {};
const app = {
  innerHTML: "",
  addEventListener(type, callback) { listeners[type] = callback; },
  querySelector(selector) { return { focus() {},
    ...(selector === "#catalog-form" ? { elements: Object.fromEntries(["kind", "nameFr", "nameEn", "nameAr"].map(key => [key, { value: state?.catalogDraft?.[key] ?? "" }])) } : {}),
    ...(selector === "#leave-form" ? { elements: Object.fromEntries(["nameFr", "nameEn", "nameAr", "defaultDays"].map(key => [key, { value: state?.leaveDraft?.[key] ?? "" }]).concat([["requiresBalance", { checked: state?.leaveDraft?.requiresBalance ?? false }]])) } : {}),
    ...(selector === ".identity-band" ? { getBoundingClientRect: () => ({ top: 0, height: 160 }) } : {}),
    ...(selector === ".workspace-layout" ? { getBoundingClientRect: () => ({ top: 280 - window.scrollY }) } : {}) }; }
};
globalThis.document = {
  documentElement: { lang: "", dir: "" },
  title: "",
  getElementById(id) { return id === "app" ? app : { innerHTML: "" }; }
};
const windowListeners = {};
globalThis.window = {
  addEventListener(type, handler) { windowListeners[type] = handler; },
  scrollY: 0,
  scrollTo({ top }) { this.scrollY = top; },
  history: { replaceState(_state, _title, path) { pathname = path; } }
};

await import("../../src/main.js");
const { state } = await import("../../src/app/state.js");
assert.equal(document.documentElement.lang, "ar", "Arabic must be the initial language");
assert.equal(document.documentElement.dir, "rtl");
// Exercise an explicit language selection before the existing French workflows.
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "fr" } }; } } });
await new Promise(setImmediate);

function dispatchClick(action, dataset = {}) {
  const target = { dataset: { action, ...dataset }, closest() { return this; } };
  listeners.click({ target });
}
function click(action, dataset = {}) {
  dispatchClick(action, dataset);
  if (action !== "action-confirm" && state.actionConfirmation) dispatchClick("action-confirm");
}
function change(target) { listeners.change({ target }); }
function contains(text) { assert.ok(app.innerHTML.includes(text), `Expected rendered page to contain: ${text}`); }
function assertFormError() { assert.match(app.innerHTML, /class="form-error" role="alert"/); }
function optionValues(id) {
  const select = app.innerHTML.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/select>`));
  assert.ok(select, `Expected select #${id}`);
  return [...select[1].matchAll(/<option\b[^>]*value="([^"]*)"/g)].map(match => match[1]);
}
async function signIn(username, password = "test") {
  await listeners.submit({
    preventDefault() {},
    target: { id: "login-form", elements: { username: { value: username }, password: { value: password } } }
  });
  await new Promise(setImmediate);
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
window.scrollY = 700;
click("navigate", { page: "profile" });
assert.equal(window.scrollY, 120, "Page navigation keeps the toolbar hidden beneath the fixed identity and starts the new content");
assert.match(app.innerHTML, /class="page-return"[^>]*>\s*<button[^>]*data-action="page-return"[^>]*data-page="dashboard"/);
window.scrollY = 60;
click("page-return", { page: "dashboard" });
assert.equal(window.scrollY, 60, "Navigation preserves a partially visible account toolbar");
window.scrollY = 0;
click("navigate", { page: "dashboard" });
assert.equal(window.scrollY, 0, "Navigation at the top does not hide the header");
contains("Bonjour, Samira");
click("navigate", { page: "users" });
contains("Bonjour, Samira");

const catalogReadsBeforeRequest = calls.filter(call => call.path === "/api/document-types").length;
click("new-request");
assert.ok(app.innerHTML.includes('data-action="dashboard"'));
await new Promise(setImmediate);
assert.ok(calls.filter(call => call.path === "/api/document-types").length > catalogReadsBeforeRequest);
click("dashboard");
catalogMode = "empty";
click("new-request");
await new Promise(setImmediate);
assert.ok(app.innerHTML.includes('data-action="dashboard"'));
assert.ok(!app.innerHTML.includes('id="request-category"'));
click("dashboard");
catalogMode = "error";
click("new-request");
await new Promise(setImmediate);
assert.ok(app.innerHTML.includes('data-action="dashboard"'));
assert.ok(app.innerHTML.includes('data-action="reload-catalog"'));
catalogMode = "ready";
click("reload-catalog");
await new Promise(setImmediate);
contains('id="request-category"');
contains('id="request-document-type"');
assert.ok(!app.innerHTML.includes('type="radio"'));
assert.ok(!app.innerHTML.includes("retiredAttestation"));
assert.ok(optionValues("request-category").includes("attestation"));
click("request-next");
assertFormError();
change({ id: "request-category", value: "attestation" });
assert.deepEqual(optionValues("request-document-type"), ["", "workCertificate", "salaryCertificate"]);
change({ name: "documentType", value: "employmentCertificate" });
click("request-next");
assertFormError();
change({ name: "documentType", value: "workCertificate" });
click("request-next");
contains("EMP-00128");
contains("Direction des Ressources Humaines");
contains("Attestation");
contains("Attestation de travail");
click("request-back");
change({ id: "request-category", value: "certificat" });
assert.deepEqual(optionValues("request-document-type"), ["", "employmentCertificate"]);
assert.ok(!app.innerHTML.includes('value="workCertificate" selected'));
click("request-next");
assertFormError();
change({ name: "documentType", value: "employmentCertificate" });
click("request-next");
contains("Certificat");
contains("Certificat d&#39;emploi");
catalogTypes.find(type => type.id === "employmentCertificate").active = false;
click("request-submit");
assertFormError();
assert.ok(!app.innerHTML.includes('value="employmentCertificate"'));
catalogTypes.find(type => type.id === "employmentCertificate").active = true;
change({ id: "request-category", value: "certificat" });
change({ name: "documentType", value: "employmentCertificate" });
click("request-next");
click("request-submit");
await new Promise(setImmediate);
contains("DEM-001044");
assert.ok(app.innerHTML.includes('data-action="dashboard"'));
assert.ok(app.innerHTML.includes('data-action="my-requests"'));
click("my-requests");
await new Promise(setImmediate);
contains("DEM-001044");
assert.ok(app.innerHTML.includes('data-action="new-request"'));
click("new-request");
await new Promise(setImmediate);
change({ id: "request-category", value: "certificat" });
change({ name: "documentType", value: "employmentCertificate" });
click("request-next");
click("request-submit");
await new Promise(setImmediate);
contains("DEM-001045");
click("dashboard");
contains("Demander un document");
const logoutCountBeforeCancel = calls.filter(call => call.path === "/api/auth/logout").length;
dispatchClick("sign-out");
assert.equal(state.actionConfirmation?.kind, "logout");
assert.equal(calls.filter(call => call.path === "/api/auth/logout").length, logoutCountBeforeCancel,
  "opening logout confirmation must not send the logout request");
dispatchClick("action-cancel");
assert.equal(state.actionConfirmation, null);
assert.equal(state.signedIn, true, "cancelling logout keeps the current session");
await signOut();
assert.equal(pathname, "/");
contains("Se connecter");

await signIn("rh");
assert.equal(pathname, "/hr");
click("requests");
click("open-request", { id: "1043" });
assert.match(app.innerHTML, /class="page-return"[^>]*>\s*<button[^>]*data-action="page-return"[^>]*data-page="requests"/);
click("page-return", { page: "requests" });
click("open-request", { id: "1043" });
state.rejectReason = "Synthetic previous employee explanation";
click("show-reject");
assert.ok(!app.innerHTML.includes("Synthetic previous employee explanation"),
  "opening a rejection must not reuse a previous employee's explanation");
listeners.input({ target: { id: "reject-reason", value: "Synthetic cancelled explanation" } });
click("cancel-confirm");
assert.equal(state.rejectReason, "", "cancelling a rejection discards its explanation");
click("show-reject");
listeners.input({ target: { id: "reject-reason", value: "Synthetic dismissed explanation" } });
listeners.keydown({ key: "Escape", preventDefault() {} });
assert.equal(state.confirmAction, null);
assert.equal(state.rejectReason, "", "Escape discards the rejection explanation");
click("show-reject");
listeners.input({ target: { id: "reject-reason", value: "Synthetic first request explanation" } });
click("requests");
click("open-request", { id: "1044" });
click("show-reject");
assert.ok(!app.innerHTML.includes("Synthetic first request explanation"),
  "a different request starts with an empty rejection explanation");
click("cancel-confirm");
click("requests");
click("open-request", { id: "1043" });
await new Promise(setImmediate);
click("take");
await new Promise(setImmediate);
contains("En cours");
click("approve");
await new Promise(setImmediate);
contains("Approuvée");
click("show-issue");
click("confirm-issue");
await new Promise(setImmediate);
contains("Délivrée");
await signOut();

await signIn("admin");
assert.equal(pathname, "/admin");
contains("Utilisateurs");
assert.doesNotMatch(app.innerHTML, /create-account|accountRequests|approve-account|reject-account/u);
click("navigate", { page: "documentCatalog" });
await new Promise(setImmediate);
contains("Catalogue des documents");
assert.match(app.innerHTML, /class="page-return"[^>]*>\s*<button[^>]*data-action="page-return"[^>]*data-page="dashboard"/);
assert.ok(app.innerHTML.includes('id="catalog-results"'));
assert.ok(!app.innerHTML.includes('id="catalog-form"'));
click("show-catalog-form");
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true"'));
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="cancel-catalog-form"[^>]*aria-label="Fermer"/);
assert.ok(app.innerHTML.indexOf('id="catalog-results"') < app.innerHTML.indexOf('id="catalog-form"'));
click("cancel-catalog-form");
assert.ok(!app.innerHTML.includes('id="catalog-form"'));
click("show-catalog-form");
await listeners.submit({ preventDefault() {}, target: {
  id: "catalog-form",
  elements: {
    kind: { value: "certificat" },
    nameFr: { value: "Certificat de stage" },
    nameEn: { value: "Internship certificate" },
    nameAr: { value: "شهادة تربص" }, templateLanguage: { value: "fr" },
    templateTitle: { value: "Certificat de stage" }, templateBody: { value: "Employé : {{employeeName}}" }
  }
} });
contains("Confirmer l’ajout");
assert.equal(calls.filter(call => call.path === "/api/admin/document-types").length, 0);
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="cancel-catalog-confirm"[^>]*aria-label="Fermer"/);
click("cancel-catalog-confirm");
assert.equal(calls.filter(call => call.path === "/api/admin/document-types").length, 0);
assert.ok(app.innerHTML.includes('id="catalog-form"'));
await listeners.submit({ preventDefault() {}, target: {
  id: "catalog-form", elements: {
    kind: { value: "certificat" }, nameFr: { value: "Certificat de stage" },
    nameEn: { value: "Internship certificate" }, nameAr: { value: "شهادة تربص" },
    templateLanguage: { value: "fr" }, templateTitle: { value: "Certificat de stage" }, templateBody: { value: "Employé : {{employeeName}}" }
  }
} });
click("confirm-catalog-action");
await new Promise(setImmediate);
contains("Certificat de stage");
assert.ok(!app.innerHTML.includes('id="catalog-form"'));
assert.equal(calls.filter(call => call.path === "/api/admin/document-types").length, 1);
listeners.input({ target: { id: "catalog-search", value: "absent" } });
click("language", { lang: "fr" });
contains("Aucun document ne correspond aux filtres.");
listeners.input({ target: { id: "catalog-search", value: "stage" } });
change({ id: "catalog-kind-filter", value: "attestation" });
click("language", { lang: "fr" });
contains("Aucun document ne correspond aux filtres.");
change({ id: "catalog-kind-filter", value: "all" });
click("language", { lang: "fr" });
contains("Certificat de stage");
click("delete-catalog-type", { id: "type-new" });
contains("Confirmer la suppression");
listeners.keydown({ key: "Escape", preventDefault() {} });
assert.ok(!app.innerHTML.includes('id="catalog-confirm-title"'));
assert.equal(calls.filter(call => call.path === "/api/admin/document-types/type-new").length, 0);
click("delete-catalog-type", { id: "type-new" });
click("confirm-catalog-action");
await new Promise(setImmediate);
assert.equal(calls.filter(call => call.path === "/api/admin/document-types/type-new").length, 1);
change({ id: "catalog-status", value: "retired" });
click("language", { lang: "fr" });
contains("Certificat de stage");
click("navigate", { page: "leaveTypes" });
await new Promise(setImmediate);
contains("Types de congés");
assert.ok(app.innerHTML.includes('id="leave-results"'));
assert.ok(!app.innerHTML.includes('id="leave-form"'));
click("confirm-leave-action");
assert.equal(calls.filter(call => call.path === "/api/admin/leave-types").length, 0);
click("show-leave-form");
assert.ok(app.innerHTML.includes('role="dialog" aria-modal="true"'));
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="cancel-leave-form"[^>]*aria-label="Fermer"/);
assert.ok(app.innerHTML.includes('id="leave-form"'));
click("cancel-leave-form");
assert.ok(!app.innerHTML.includes('id="leave-form"'));
click("show-leave-form");
await listeners.submit({ preventDefault() {}, target: {
  id: "leave-form", elements: {
    nameFr: { value: "Congé annuel" }, nameEn: { value: "Annual leave" },
    nameAr: { value: "عطلة سنوية" }, defaultDays: { value: "30" }
  }
} });
contains("Confirmer l’ajout du congé");
assert.equal(calls.filter(call => call.path === "/api/admin/leave-types").length, 0);
assert.match(app.innerHTML, /class="dialog-close"[^>]*data-action="cancel-leave-confirm"[^>]*aria-label="Fermer"/);
click("cancel-leave-confirm");
assert.ok(app.innerHTML.includes('id="leave-form"'));
await listeners.submit({ preventDefault() {}, target: {
  id: "leave-form", elements: {
    nameFr: { value: "Congé annuel" }, nameEn: { value: "Annual leave" },
    nameAr: { value: "عطلة سنوية" }, defaultDays: { value: "30" }
  }
} });
click("confirm-leave-action");
await new Promise(setImmediate);
contains("Congé annuel");
contains("30 jours");
assert.equal(calls.filter(call => call.path === "/api/admin/leave-types").length, 1);
listeners.input({ target: { id: "leave-search", value: "absent" } });
click("language", { lang: "fr" });
contains("Aucun type de congé ne correspond aux filtres.");
listeners.input({ target: { id: "leave-search", value: "annuel" } });
click("language", { lang: "fr" });
contains("Congé annuel");
click("delete-leave-type", { id: "leave-new" });
contains("Confirmer la suppression du congé");
click("cancel-leave-confirm");
assert.equal(calls.filter(call => call.path === "/api/admin/leave-types/leave-new").length, 0);
click("delete-leave-type", { id: "leave-new" });
click("confirm-leave-action");
await new Promise(setImmediate);
assert.equal(calls.filter(call => call.path === "/api/admin/leave-types/leave-new").length, 1);
change({ id: "leave-status", value: "retired" });
click("language", { lang: "fr" });
contains("Congé annuel");
contains("Ministère des Hydrocarbures");
click("history");
contains("Historique");
await new Promise(setImmediate);
const auditFilterCallsBeforeSubmit = calls.filter(call => call.path.startsWith("/api/activity?")).length;
await listeners.submit({ preventDefault() {}, target: { id: "activity-search-form", elements: {
  search: { value: "admin@example.test" }, action: { value: "LOGIN" }, from: { value: "2026-10-01" },
  to: { value: "2026-10-19" }, status: { value: "FAILED" }
} } });
await new Promise(setImmediate);
const filteredAuditCall = calls.filter(call => call.path.startsWith("/api/activity?")).at(-1);
assert.equal(calls.filter(call => call.path.startsWith("/api/activity?")).length, auditFilterCallsBeforeSubmit + 1,
  "submitting audit filters sends one filtered GET request");
const auditUrl = new URL(filteredAuditCall.path, "http://local");
assert.deepEqual(Object.fromEntries(auditUrl.searchParams), {
  page: "1", q: "admin@example.test", action: "LOGIN", from: "2026-10-01", to: "2026-10-19", status: "FAILED"
});
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("وزارة المحروقات");
click("language", { lang: "en" });
assert.equal(document.documentElement.dir, "ltr");
contains("Ministry of Hydrocarbons");
contains("History");
await signOut();
await signIn("employee");
click("new-request");
await new Promise(setImmediate);
assert.ok(!app.innerHTML.includes("Internship certificate"));
click("navigate", { page: "documentCatalog" });
assert.ok(!app.innerHTML.includes('data-page="documentCatalog"'));
click("navigate", { page: "leaveTypes" });
assert.ok(!app.innerHTML.includes('data-page="leaveTypes"'));
assert.ok(calls.some(call => call.path === "/api/auth/logout"));

const expiredEpoch = state.authEpoch;
state.civilStatusDraft = { firstNameAr: "Private synthetic draft" };
windowListeners["portal:session-expired"]();
assert.equal(state.signedIn, false);
assert.equal(state.role, null);
assert.equal(state.page, "login");
assert.equal(state.authEpoch, expiredEpoch + 1);
assert.deepEqual(state.civilStatusDraft, {});
assert.equal(state.authError, "sessionExpired");
assert.equal(state.lang, "en", "session expiry preserves the language preference");
assert.ok(!app.innerHTML.includes("Private synthetic draft"));
sessionUser = null;
state.csrfToken = "guest-csrf";
await signIn("admin");
const beforeCatalogNavigation = calls.filter(call => call.path === "/api/document-types").length;
click("navigate", { page: "documentCatalog" });
await new Promise(setImmediate);
assert.equal(calls.filter(call => call.path === "/api/document-types").length, beforeCatalogNavigation + 1,
  "opening the administrator catalog fetches current document types");
click("sign-out"); await new Promise(setImmediate);
await signIn("employee");
click("new-request"); await new Promise(setImmediate);
state.documentCatalog = [...state.documentCatalog];
state.formKind = "attestation"; state.formType = "workCertificate";
state.documentRequestDetails = { purpose: "Synthetic draft to preserve" };
catalogTypes.push({ id: "fresh-on-focus", kind: "attestation", active: true,
  names: { fr: "Document ajouté ailleurs", en: "Document added elsewhere", ar: "وثيقة مضافة حديثا" } });
const beforeCatalogFocus = calls.filter(call => call.path === "/api/document-types").length;
windowListeners.focus?.(); await new Promise(setImmediate);
assert.equal(calls.filter(call => call.path === "/api/document-types").length, beforeCatalogFocus + 1,
  "returning to the employee request window refreshes document choices");
assert.ok(state.documentCatalog.some(type => type.id === "fresh-on-focus"));
assert.equal(state.formKind, "attestation"); assert.equal(state.formType, "workCertificate");
assert.deepEqual(state.documentRequestDetails, { purpose: "Synthetic draft to preserve" });
assert.ok(app.innerHTML.includes('data-action="reload-catalog"'), "employee can refresh available documents explicitly");
for (const [key, value] of [["actionConfirmation", { action: "submit-document" }],
  ["adminManagement", { mode: "template" }], ["catalogFormOpen", true], ["documentSubmitBusy", true]]) {
  const previous = state[key];
  state[key] = value;
  const beforeGuardedFocus = calls.filter(call => call.path === "/api/document-types").length;
  windowListeners.focus?.(); await new Promise(setImmediate);
  assert.equal(calls.filter(call => call.path === "/api/document-types").length, beforeGuardedFocus,
    `focus does not interrupt ${key}`);
  state[key] = previous;
}
click("sign-out"); await new Promise(setImmediate);

console.log("Frontend smoke test passed: login errors, server roles, employee/RH/admin routing, logout, session-expiry cleanup, catalog discovery, FR/EN/AR.");
