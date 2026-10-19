import assert from "node:assert/strict";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { getInitialFormReferenceCatalog } from "../../server/db/form-references.mjs";

const users = {
  hr: { id: "2", username: "hr", role: "hr", permissions: ["requests.view", "employees.view", "employees.manage"], displayName: "Agent RH" },
  employee: { id: "3", username: "employee", role: "employee", permissions: ["requests.create", "requests.view_own"], displayName: "Samira Benali", employeeNumber: "EMP-00128" }
};
let sessionUser = null;
const calls = [];
let postMode = "conflict";
let deferNextDetail = false;
let releaseDeferredDetail;
const dateParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
const today = `${dateParts.find(part => part.type === "year")?.value}-${dateParts.find(part => part.type === "month")?.value}-${dateParts.find(part => part.type === "day")?.value}`;
const employee = {
  id: 18,
  employeeNumber: "EMP-00128",
  internalCode: "00199018",
  firstName: "Samira",
  lastName: "Benali",
  employmentStatus: "ACTIVE",
  direction: { id: 4, name: "Direction des ressources humaines" },
  position: { id: 3, title: "Attachée principale" },
  grade: { id: 2, name: "Administrateur", level: 12 },
  recruitmentDate: "2015-04-12",
  careerVersion: 2,
  careerEvents: [{ id: 2, type: "APPOINTMENT", effectiveDate: "2015-04-12", decisionNumber: "DEC-15", decisionDate: "2015-04-10", description: "Recrutement initial",
    previousDirection: null, newDirection: "Direction des ressources humaines", previousPosition: null, newPosition: "Attachée principale", previousGrade: null, newGrade: "Administrateur", recordedAt: "2015-04-12T09:00:00Z", recordedBy: "Agent RH" }]
};
const careerOptions = {
  directions: [{ id: 4, name: "Direction des ressources humaines", type: "direction" }, { id: 9, name: "Direction des finances", type: "direction" }],
  positions: [{ id: 3, title: "Attachée principale" }, { id: 7, title: "Cheffe de bureau" }],
  grades: [{ id: 2, name: "Administrateur", level: 12 }, { id: 5, name: "Administrateur hors classe", level: 14 }]
};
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
  if (path === "/api/document-types") return response(200, { types: [] });
  if (path === "/api/hr/form-references") return response(200, { catalog: getInitialFormReferenceCatalog() });
  if (path.startsWith("/api/hr/employees?")) {
    const url = new URL(path, "http://local");
    const query = url.searchParams.get("q") || "";
    const page = Number(url.searchParams.get("page")) || 1;
    const employees = query === "absent" ? [] : [{ id: 18, employeeNumber: "EMP-00128", firstName: "Samira", lastName: "Benali", employmentStatus: "ACTIVE",
      direction: employee.direction, position: employee.position, grade: employee.grade }];
    return response(200, { employees, page, pageSize: 25, total: query === "absent" ? 0 : 26 });
  }
  if (path === "/api/hr/careers/options") return response(200, careerOptions);
  if (path === "/api/hr/employees/18/career-events" && options.method === "POST") {
    if (postMode === "conflict") return response(409, { error: "career_version_conflict" });
    if (postMode === "validation") return response(400, { error: "invalid_career_decision" });
    const body = JSON.parse(options.body);
    const updated = { ...employee, careerVersion: 3, grade: { id: 5, name: "Administrateur hors classe", level: 14 },
      careerEvents: [...employee.careerEvents, { id: 3, type: body.type, effectiveDate: body.effectiveDate, decisionNumber: body.decisionNumber,
        decisionDate: body.decisionDate, description: body.description, previousDirection: employee.direction.name, newDirection: employee.direction.name,
        previousPosition: employee.position.title, newPosition: employee.position.title, previousGrade: employee.grade.name,
        newGrade: "Administrateur hors classe", recordedAt: "2026-10-01T09:00:00Z", recordedBy: "Agent RH" }] };
    return response(201, { employee: updated });
  }
  if (path === "/api/hr/employees/18") {
    if (deferNextDetail) {
      deferNextDetail = false;
      return await new Promise(resolve => { releaseDeferredDetail = resolve; });
    }
    return response(200, { employee });
  }
  throw new Error(`Unexpected request: ${path}`);
};

const listeners = {};
const app = { innerHTML: "", addEventListener(type, callback) { listeners[type] = callback; }, querySelector() { return { focus() {}, setAttribute() {}, removeAttribute() {} }; } };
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
async function submit(target) {
  await listeners.submit({ preventDefault() {}, target });
  await new Promise(setImmediate);
}
function contains(text) { assert.ok(app.innerHTML.includes(text), `Expected rendered page to contain: ${text}`); }
async function signIn(username) {
  await submit({ id: "login-form", elements: { username: { value: username }, password: { value: "test" } } });
}
async function signOut() {
  click("sign-out");
  if (state.careerActionConfirmation) click("career-action-confirm");
  await new Promise(setImmediate);
}

await signIn("hr");
click("toggle-career-menu");
await new Promise(setImmediate);
assert.equal(state.page, "dashboard", "Career Management only expands its submenu");
assert.ok(!app.innerHTML.includes('id="career-search-form"'));
contains('aria-controls="career-submenu" aria-expanded="true"');
click("navigate", { page: "careerCivilStatus" });
await new Promise(setImmediate);
contains('id="career-search-form"');
assert.ok(!app.innerHTML.includes('id="civil-status-form"'));
click("career-new-record", { section: "careerCivilStatus" });
await new Promise(setImmediate);
contains('id="civil-status-form"');
input({ id: "civil-status-firstNameAr", name: "firstNameAr", value: "DraftOnlyName" });
assert.equal(state.civilStatusDraft.firstNameAr, "DraftOnlyName");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("DraftOnlyName");
click("language", { lang: "fr" });
state.presentationMode = true;
click("navigate", { page: "careerInitialSituation" });
contains('id="career-action-confirmation-title"');
click("career-action-cancel");
assert.equal(state.page, "careerCivilStatus", "cancel keeps the current career section open");
assert.equal(state.civilStatusDraft.firstNameAr, "DraftOnlyName", "cancel preserves the captured full draft");
click("navigate", { page: "careerInitialSituation" });
click("career-action-confirm");
await new Promise(setImmediate);
contains('id="career-search-form"');
click("career-new-record", { section: "careerInitialSituation" });
assert.deepEqual(state.civilStatusDraft, {}, "Leaving the civil-status form clears personal draft data");
contains("Situation administrative au premier recrutement");
contains('id="administrative-status-form"');
await submit({ id: "administrative-status-form" });
const initialName = administrativeStatusForms.careerInitialSituation.fields.find(field => field.sourceCell === "B10").name;
input({ id: `administrative-status-${initialName}`, name: initialName, value: "InitialDraftOnly" });
click("language", { lang: "en" });
contains("InitialDraftOnly");
state.presentationMode = false;
click("navigate", { page: "careerCurrentSituation" });
assert.deepEqual(state.careerAdministrativeDraft, {}, "Switching sections erases the prior draft before showing the list");
assert.ok(!app.innerHTML.includes("InitialDraftOnly"));
click("language", { lang: "fr" });
click("navigate", { page: "careers" });
await new Promise(setImmediate);
contains('data-page="careers"');
contains("Samira Benali");
contains("Ouvrir le dossier");
assert.ok(!app.innerHTML.includes("Yacine Amrani"), "the former fictional career record must not be rendered");
assert.ok(calls.some(call => call.path === "/api/hr/employees?q=&page=1"), "the careers directory must load from the employee API");
assert.ok(app.innerHTML.includes('data-action="career-page"'), "the server-paginated directory should expose its next page");

input({ id: "career-search", value: "EMP-00128" });
await submit({ id: "career-search-form" });
assert.ok(calls.some(call => call.path === "/api/hr/employees?q=EMP-00128&page=1"));
click("career-page", { page: "2" });
await new Promise(setImmediate);
assert.ok(calls.some(call => call.path === "/api/hr/employees?q=EMP-00128&page=2"));
input({ id: "career-name-filter", value: "Samira" });
input({ id: "career-code-filter", value: "001990" });
listeners.change({ target: { id: "career-status-filter", value: "ACTIVE" } });
await submit({ id: "career-search-form" });
const filtered = new URL(calls.filter(call => call.path.startsWith("/api/hr/employees?")).at(-1).path, "http://local");
assert.equal(filtered.searchParams.get("name"), "Samira");
assert.equal(filtered.searchParams.get("internalCode"), "001990");
assert.equal(filtered.searchParams.get("status"), "ACTIVE");
click("career-reset-filters");
await new Promise(setImmediate);
assert.equal(state.careerNameFilter, "");
assert.equal(state.careerCodeFilter, "");
assert.equal(state.careerStatusFilter, "");

click("career-open", { employeeId: "18" });
await new Promise(setImmediate);
contains("DEC-15");
contains("Recrutement initial");
contains("Attachée principale");
assert.ok(calls.some(call => call.path === "/api/hr/employees/18"));

click("show-career-form");
await new Promise(setImmediate);
contains("Cheffe de bureau");
contains("Administrateur hors classe");
const form = { id: "career-event-form", elements: {
  type: { value: "PROMOTION" }, effectiveDate: { value: today }, decisionNumber: { value: "DEC-2026-44" },
  decisionDate: { value: today }, description: { value: "Promotion après avancement" }, directionId: { value: "4" },
  positionId: { value: "3" }, gradeId: { value: "5" }
} };
await submit(form);
contains("DEC-2026-44");
contains(today);
assert.equal(calls.filter(call => call.path.endsWith("/career-events") && call.options.method === "POST").length, 0, "the review phase must not write before confirmation");
assert.ok(app.innerHTML.includes('data-action="edit-career-event"'), "the review dialog should let RH correct the values");
click("edit-career-event");
assert.equal(state.careerFormPhase, "edit");
assert.equal(state.careerDraft.decisionNumber, "DEC-2026-44", "editing must preserve the reviewed draft");
contains('value="DEC-2026-44"');
await submit(form);
assert.equal(state.careerFormPhase, "confirm");

click("confirm-career-event");
await new Promise(setImmediate);
assert.equal(state.careerError, "careerConflict");
assert.equal(state.careerDetail?.careerVersion, 2, "a conflict refresh should retain the server version");
assert.equal(calls.filter(call => call.path.endsWith("/career-events") && call.options.method === "POST").length, 1);

postMode = "validation";
click("show-career-form");
await new Promise(setImmediate);
await submit(form);
click("confirm-career-event");
await new Promise(setImmediate);
assert.equal(state.careerError, "careerValidationFailed");
assert.equal(state.careerFormPhase, "edit", "a server validation error should return the user to editable fields");
assert.equal(state.careerFormOpen, true);

postMode = "success";
await submit(form);
click("confirm-career-event");
await new Promise(setImmediate);
assert.equal(state.careerDetail?.careerVersion, 3, "a successful write must use the returned dossier version");
contains("Agent RH");
const post = calls.find(call => call.path.endsWith("/career-events") && call.options.method === "POST");
assert.equal(post.path, "/api/hr/employees/18/career-events");
assert.equal(post.options.headers["X-CSRF-Token"], "session-csrf");
assert.deepEqual(JSON.parse(post.options.body), { type: "PROMOTION", effectiveDate: today, decisionNumber: "DEC-2026-44",
  decisionDate: today, description: "Promotion après avancement", directionId: 4, positionId: 3, gradeId: 5, expectedVersion: 2 });
assert.ok(!app.innerHTML.includes("Données de démonstration fictives"));

click("language", { lang: "en" });
contains("Career history");
click("language", { lang: "ar" });
assert.equal(document.documentElement.dir, "rtl");
contains("المسار المهني");

click("career-back");
deferNextDetail = true;
click("career-open", { employeeId: "18" });
await new Promise(setImmediate);
assert.equal(typeof releaseDeferredDetail, "function");
await signOut();
assert.deepEqual(state.careerEmployees, []);
assert.equal(state.careerDetail, null);
assert.equal(state.careerOptions, null);
releaseDeferredDetail(response(200, { employee }));
await new Promise(setImmediate);
await new Promise(setImmediate);
assert.deepEqual(state.careerEmployees, [], "a stale detail response after logout must not restore cached PII");
assert.equal(state.careerDetail, null);
assert.ok(!app.innerHTML.includes("Samira Benali"));
await signIn("hr");
click("navigate", { page: "careerCivilStatus" });
await new Promise(setImmediate);
click("career-new-record", { section: "careerCivilStatus" });
await new Promise(setImmediate);
input({ id: "civil-status-firstNameAr", name: "firstNameAr", value: "PrivateDraft" });
click("navigate", { page: "careerCurrentSituation" });
contains('id="career-action-confirmation-title"');
click("career-action-confirm");
await new Promise(setImmediate);
click("career-new-record", { section: "careerCurrentSituation" });
await new Promise(setImmediate);
assert.deepEqual(state.civilStatusDraft, {});
const currentName = administrativeStatusForms.careerCurrentSituation.fields.find(field => field.sourceCell === "B4").name;
input({ id: `administrative-status-${currentName}`, name: currentName, value: "PrivateAdministrativeDraft" });
await signOut();
assert.deepEqual(state.civilStatusDraft, {}, "Logout must erase the draft and reset review state");
assert.equal(state.civilStatusPhase, "edit");
assert.ok(!app.innerHTML.includes("PrivateDraft"));
assert.deepEqual(state.careerAdministrativeDraft, {}, "Logout must also clear administrative previews");
assert.ok(!app.innerHTML.includes("PrivateAdministrativeDraft"));
await signIn("employee");
assert.ok(!app.innerHTML.includes('data-page="careers"'));
click("navigate", { page: "careers" });
assert.ok(!app.innerHTML.includes("EMP-00128"));
click("navigate", { page: "careerCivilStatus" });
assert.equal(state.page, "dashboard", "A forged employee navigation cannot open the RH form");
assert.ok(!app.innerHTML.includes('id="civil-status-form"'));
click("navigate", { page: "careerCurrentSituation" });
assert.equal(state.page, "dashboard");
assert.ok(!app.innerHTML.includes('id="administrative-status-form"'));

console.log("Careers UI smoke test passed: API directory and dossier, server pagination, audited event confirmation, conflict handling, translations, PII cleanup, and role gating.");
