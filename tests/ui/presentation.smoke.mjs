import assert from "node:assert/strict";
import { t } from "../../src/shared/i18n.js";
import { algeriaToday } from "../../src/shared/career-dates.js";

const addDays = (value, days) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const today = algeriaToday();
const ordinaryStart = addDays(today, 10);
const ordinaryEnd = addDays(ordinaryStart, 2);
const eventDate = addDays(today, -1);
const futureEventDate = addDays(today, 2);

const listeners = {};
const windowListeners = {};
const app = {
  innerHTML: "",
  querySelector() { return { focus() {}, setAttribute() {}, removeAttribute() {} }; },
  addEventListener(type, listener) { listeners[type] = listener; }
};
const paths = [];
globalThis.document = {
  documentElement: { lang: "", dir: "" },
  title: "",
  getElementById(id) { return id === "app" ? app : null; }
};
globalThis.location = { hash: "" };
globalThis.history = { replaceState(_state, _title, path) { paths.push(path); } };
globalThis.window = { scrollTo() {}, addEventListener(type, listener) { windowListeners[type] = listener; } };

await import("../../src/presentation/main.js");
assert.equal(document.documentElement.lang, "ar", "Arabic must be the initial language");
assert.equal(document.documentElement.dir, "rtl");
// Exercise an explicit language selection before the existing French workflows.
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "fr" } }; } } });
assert.match(app.innerHTML, /Que souhaitez-vous faire \?/u);
assert.doesNotMatch(app.innerHTML, /id="login-form"/u);

listeners.change({ target: { id: "presentation-role", value: "hr" } });
assert.match(app.innerHTML, /option value="hr" selected/u);
assert.match(app.innerHTML, /data-page="careers"/u);
assert.equal(paths.at(-1), "#hr");
const click = (action, data = {}) => listeners.click({ target: { closest() { return { dataset: { action, ...data } }; } } });
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "ar" } }; } } });
click("unavailable-action");
assert.ok(app.innerHTML.includes(t("ar", "actionUnavailable")), "unavailable actions show localized feedback without a persistent presentation notice");
listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "fr" } }; } } });
click("toggle-career-menu");
assert.match(app.innerHTML, /aria-controls="career-submenu" aria-expanded="true"/u);
assert.doesNotMatch(app.innerHTML, /id="career-search-form"/u, "Career Management only expands the submenu");
click("navigate", { page: "careerCivilStatus" });
assert.match(app.innerHTML, /id="career-search-form"/u);
assert.match(app.innerHTML, /DEMO-19901/u);
listeners.input({ target: { id: "career-name-filter", value: "Nadia" } });
listeners.submit({ preventDefault() {}, target: { id: "career-search-form" } });
assert.match(app.innerHTML, /class="toast" role="status"/u);
assert.doesNotMatch(app.innerHTML, /presentationNotice|actionUnavailable/u);
assert.doesNotMatch(app.innerHTML, /Amine/u);
click("career-reset-filters");
assert.match(app.innerHTML, /Amine/u);
click("career-open", { employeeId: "9001" });
click("navigate", { page: "careerCurrentSituation" });
assert.match(app.innerHTML, /id="career-search-form"/u);
assert.doesNotMatch(app.innerHTML, /id="administrative-status-form"/u);
click("career-new-record", { section: "careerCurrentSituation" });
assert.match(app.innerHTML, /name="internalCode"[^>]*value=""/u, "New forms never inherit another employee's identifier");
click("toggle-career-menu");
assert.match(app.innerHTML, /id="administrative-status-form"/u, "Toggling the parent preserves the current section");
click("navigate", { page: "careerCivilStatus" });
click("career-new-record", { section: "careerCivilStatus" });
assert.match(app.innerHTML, /id="civil-status-form"/u);
listeners.input({ target: { id: "civil-status-firstNameAr", name: "firstNameAr", value: "PrivateDraft" } });
click("language", { lang: "en" });
assert.match(app.innerHTML, /PrivateDraft/u);
click("language", { lang: "fr" });
click("navigate", { page: "dashboard" });
assert.match(app.innerHTML, /id="career-action-confirmation-title"/u, "navigation with a changed draft asks before leaving");
assert.match(app.innerHTML, /Abandonner les modifications/u);
assert.match(app.innerHTML, /data-action="career-action-cancel" aria-label=/u, "dialog exposes an accessible close button");
windowListeners.pagehide();
assert.doesNotMatch(app.innerHTML, /id="career-action-confirmation-title"/u, "pagehide invalidates an open career confirmation");
assert.doesNotMatch(app.innerHTML, /PrivateDraft/u, "pagehide clears the career draft");
click("career-action-confirm");
assert.equal(paths.at(-1), "#hr/careerCivilStatus", "a stale confirmation cannot navigate after pagehide");
click("career-new-record", { section: "careerCivilStatus" });
listeners.input({ target: { id: "civil-status-firstNameAr", name: "firstNameAr", value: "PrivateDraft" } });
click("navigate", { page: "dashboard" });
assert.match(app.innerHTML, /id="career-action-confirmation-title"/u);
listeners.keydown({ key: "Escape", preventDefault() {} });
assert.doesNotMatch(app.innerHTML, /id="career-action-confirmation-title"/u);
assert.match(app.innerHTML, /PrivateDraft/u, "Escape cancels without changing the draft");
click("navigate", { page: "dashboard" });
click("career-action-cancel");
assert.doesNotMatch(app.innerHTML, /id="career-action-confirmation-title"/u);
assert.match(app.innerHTML, /PrivateDraft/u, "cancel keeps the full draft visible");
click("navigate", { page: "dashboard" });
click("career-action-confirm");
assert.doesNotMatch(app.innerHTML, /PrivateDraft/u, "confirmed navigation discards the draft exactly once");
click("navigate", { page: "careerCivilStatus" });
click("career-new-record", { section: "careerCivilStatus" });
listeners.input({ target: { id: "civil-status-firstNameAr", name: "firstNameAr", value: "PrivateDraft" } });

listeners.change({ target: { id: "presentation-role", value: "admin" } });
assert.match(app.innerHTML, /id="career-action-confirmation-title"/u, "changing presentation roles also protects a dirty career draft");
click("career-action-confirm");
assert.match(app.innerHTML, /option value="admin" selected/u);
assert.doesNotMatch(app.innerHTML, /create-account|accountRequests|approve-account|reject-account/u);
assert.equal(paths.at(-1), "#admin");
assert.doesNotMatch(app.innerHTML, /PrivateDraft/u);
listeners.change({ target: { id: "presentation-role", value: "hr" } });
click("navigate", { page: "careerCivilStatus" });
click("career-new-record", { section: "careerCivilStatus" });
assert.doesNotMatch(app.innerHTML, /PrivateDraft/u);
listeners.change({ target: { id: "presentation-role", value: "admin" } });

listeners.click({ target: { closest() { return { dataset: { action: "language", lang: "ar" } }; } } });
assert.equal(document.documentElement.dir, "rtl");
assert.match(app.innerHTML, /id="presentation-role"/u);
assert.doesNotMatch(app.innerHTML, /id="login-form"/u);

console.log("Presentation smoke test passed: direct dashboard, role switch, Arabic and read-only forms.");


// Presentation paper and leave forms are local-only; no API call is permitted here.
let presentationApiCalls = 0;
globalThis.fetch = async () => { presentationApiCalls++; throw new Error("Presentation must not call the API"); };
listeners.change({ target: { id: "presentation-role", value: "employee" } });
click("new-request");
listeners.change({ target: { id: "request-category", value: "certificat" } });
listeners.change({ target: { id: "request-document-type", value: "formerWorkCertificate" } });
assert.match(app.innerHTML, /id="document-paper-purpose"/u, "selecting a ministry document renders its supplementary fields");
listeners.input({ target: { id: "document-paper-purpose", name: "purpose", dataset: { paperDetail: "purpose" }, value: "Demo purpose" } });
click("request-next");
assert.match(app.innerHTML, /Demo purpose/u, "document review reflects the entered supplementary value");
click("request-back");
listeners.change({ target: { id: "request-category", value: "attestation" } });
listeners.change({ target: { id: "request-document-type", value: "workVisaAttestation" } });
click("request-next");
assert.doesNotMatch(app.innerHTML, /Demo purpose/u, "switching templates clears the old document supplementary values");

click("leave-request");
listeners.change({ target: { id: "leave-type", value: "ministryDeath" } });
assert.match(app.innerHTML, /id="leave-paper-eventDate"/u, "selecting a ministry leave renders supporting fields");
listeners.change({ target: { id: "leave-start-date", value: ordinaryStart } });
listeners.change({ target: { id: "leave-end-date", value: ordinaryEnd } });
listeners.input({ target: { id: "leave-paper-eventDate", name: "eventDate", dataset: { paperDetail: "eventDate" }, value: futureEventDate } });
click("leave-next");
assert.match(app.innerHTML, /id="employee-leave-form"/u, "a future supporting date blocks leave review");
listeners.input({ target: { id: "leave-paper-eventDate", name: "eventDate", dataset: { paperDetail: "eventDate" }, value: eventDate } });
listeners.input({ target: { id: "leave-paper-relationship", name: "relationship", dataset: { paperDetail: "relationship" }, value: "Parent" } });
click("leave-next");
assert.ok(app.innerHTML.includes(ordinaryStart), "leave review includes the selected leave start date");
assert.ok(app.innerHTML.includes(ordinaryEnd), "leave review includes the selected leave end date");
assert.ok(app.innerHTML.includes(eventDate), "leave review includes its supporting date");
assert.match(app.innerHTML, /Parent/u, "leave review includes its supplementary text");
click("leave-back");
assert.ok(app.innerHTML.includes(`value="${eventDate}"`), "back navigation preserves the local leave draft");
click("dashboard");
click("leave-request");
assert.match(app.innerHTML, /id="leave-type"[^>]*required/u);
assert.doesNotMatch(app.innerHTML, /value="2026-10-10"/u, "leaving and reopening the request page resets the draft");
assert.equal(presentationApiCalls, 0, "read-only presentation forms never call the server");
console.log("Presentation smoke test passed: local paper and leave forms, review navigation, resets, and zero API calls.");
