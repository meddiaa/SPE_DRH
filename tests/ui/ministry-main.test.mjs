import assert from "node:assert/strict";

const hr = { id: "hr-1", username: "hr", role: "hr", displayName: "Agent RH", employeeNumber: "EMP-1",
  permissions: ["requests.view", "requests.process", "documents.issue", "employees.manage"] };
const employee = { id: "employee-1", username: "employee", role: "employee", displayName: "Agent", employeeNumber: "EMP-1",
  permissions: ["requests.create", "requests.view_own", "documents.view_own"] };
const issueFields = [{ key: "rank", labelKey: "paperRank", type: "text", required: true, maxLength: 100 }];
const leaveRequest = { id: 11, reference: "CONGE-000011", status: "approved", documentAvailable: false, templateKey: "annual-leave",
  typeId: "annual", typeNames: { fr: "Congé annuel", en: "Annual leave", ar: "إجازة سنوية" }, employeeName: "Agent RH",
  employeeNumber: "EMP-1", startDate: "2026-11-01", endDate: "2026-11-02", days: 2, reason: "", requiresBalance: false,
  charges: [], history: [], issueFields, paperData: { rank: "Attaché prérempli" } };
const documentRequest = { id: 42, status: "approved", employee: "self", person: { name: "Agent RH", number: "EMP-1", direction: "Direction" }, type: "formerWorkCertificate", created: "2026-10-10",
  templateKey: "work-certificate", issueFields, history: [] };
const types = [
  { id: "formerWorkCertificate", kind: "attestation", active: true, names: { fr: "Certificat de travail", en: "Work certificate", ar: "شهادة عمل" },
    templateKey: "work-certificate", requestFields: [{ key: "employer", labelKey: "paperEmployer", type: "text", required: true, maxLength: 120 }] },
  { id: "visaAttestation", kind: "attestation", active: true, names: { fr: "Attestation de visa", en: "Visa attestation", ar: "شهادة تأشيرة" },
    templateKey: "visa-attestation", requestFields: [{ key: "purpose", labelKey: "paperPurpose", type: "text", required: false, maxLength: 120 }] }
];

const calls = [];
let notificationRows = [];
let deferNotificationRead = false;
let resolveNotificationRead;
let manualSigned = false;
const response = (status, body = null) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => body ? "application/json" : null }, json: async () => body });
globalThis.fetch = async (path, options = {}) => {
  calls.push({ path, options });
  if (path === "/api/auth/session") return response(200, { user: hr, csrfToken: "synthetic-csrf" });
  if (path === "/api/document-types") return response(200, { types });
  if (path === "/api/notifications" && options.method !== "POST") return response(200, { notifications: notificationRows, unreadCount: notificationRows.filter(item => !item.readAt).length });
  if (path === "/api/notifications/701/read" && options.method === "POST") {
    if (deferNotificationRead) return new Promise(resolve => { resolveNotificationRead = resolve; });
    return response(200, { notification: { readAt: "2026-10-13T10:00:00.000Z" } });
  }
  if (path === "/api/document-requests" && options.method !== "POST") return response(200, { requests: [documentRequest] });
  if (path === "/api/document-requests/99") return response(200, { request: { ...documentRequest, id: 99, status: "issued" } });
  if (path === "/api/document-requests/101") return response(200, { request: { ...documentRequest, id: 101, status: "issued" } });
  if (path === "/api/document-requests/42/manual-signature" && options.method === "POST") {
    manualSigned = true;
    return response(200, { request: { ...documentRequest, status: "issued", manualSignedAt: "2026-10-13T10:30:00.000Z" } });
  }
  if (path === "/api/document-requests/42") return response(200, { request: { ...documentRequest, status: "issued", manualSignedAt: manualSigned ? "2026-10-13T10:30:00.000Z" : null,
    paperData: { rank: "Attaché dossier" }, paperDataLoaded: undefined } });
  if (path === "/api/leave-requests" && options.method !== "POST") return response(200, { requests: [leaveRequest] });
  if (path === "/api/leave-balances") return response(200, { balances: [] });
  if (path === "/api/leave-requests/11") return response(200, { request: leaveRequest });
  if (path === "/api/leave-requests/11/issue" && options.method === "POST") {
    return response(200, { request: { ...leaveRequest, documentAvailable: true, issuedAt: "2026-10-13T09:00:00Z" } });
  }
  throw new Error(`Unexpected synthetic API request: ${path}`);
};

const listeners = {};
const app = {
  innerHTML: "",
  addEventListener(type, listener) { listeners[type] = listener; },
  querySelector() { return { focus() {}, scrollTop: 0 }; },
  querySelectorAll() { return []; }
};
globalThis.document = { documentElement: { lang: "", dir: "" }, title: "", activeElement: null,
  getElementById(id) { return id === "app" ? app : { innerHTML: "" }; } };
globalThis.window = { scrollY: 0, scrollTo() {}, addEventListener() {},
  history: { replaceState() {} } };

await import("../../src/main.js");
const { state } = await import("../../src/app/state.js");
const tick = () => new Promise(resolve => setImmediate(resolve));
const click = (action, dataset = {}) => {
  const target = { dataset: { action, ...dataset } };
  listeners.click({ target: { closest: () => target } });
};
const change = target => listeners.change({ target });
const input = target => listeners.input({ target });
await tick();
state.lang = "fr";

// Exercise the same unsaved-career confirmation used by the browser before opening a request.
state.presentationMode = true;
state.page = "careerCivilStatus";
state.careerSectionMode = "form";
state.civilStatusPhase = "edit";
state.civilStatusStep = 1;
state.civilStatusDraft = { firstNameLatin: "Modification synthétique" };
click("open-request", { id: "42" });
assert.ok(state.careerActionConfirmation, "dirty career form should request confirmation before navigation");
click("career-action-confirm");
await tick();
await tick();
assert.equal(state.page, "detail");
assert.ok(calls.some(call => call.path === "/api/document-requests/42"), "confirmed navigation hydrates document details");
assert.equal(state.requests.find(request => request.id === 42)?.paperDataLoaded, true);

// Open a leave issue modal, then invoke its actual delegated confirmation action.
click("open-leave-request", { id: "11" });
await tick();
assert.equal(state.page, "leaveDetail");
assert.equal(state.employeeLeaveRequests.find(request => request.id === 11)?.paperDataLoaded, true);
click("show-leave-issue");
assert.equal(state.paperIssueDraft.rank, "Attaché prérempli", "RH issue form starts from server dossier values");
click("confirm-leave-issue");
await tick();
const issueCall = calls.find(call => call.path === "/api/leave-requests/11/issue");
assert.ok(issueCall, "main click guard allows the leave issue confirmation through");
assert.deepEqual(JSON.parse(issueCall.options.body), { paperData: { rank: "Attaché prérempli" } });
assert.equal(state.employeeLeaveRequests[0].documentAvailable, true);

// Synthetic employee session state exercises real change/input handlers and type-switch reset.
state.role = "employee";
state.user = employee;
state.page = "dashboard";
state.presentationMode = false;
click("new-request");
await tick();
change({ id: "request-category", value: "attestation" });
change({ name: "documentType", value: "formerWorkCertificate" });
input({ dataset: { paperDetail: "employer" }, value: "Direction synthétique" });
assert.deepEqual(state.documentRequestDetails, { employer: "Direction synthétique" });
change({ name: "documentType", value: "visaAttestation" });
assert.deepEqual(state.documentRequestDetails, {}, "changing selected document clears values from the previous template");
assert.match(app.innerHTML, /data-paper-detail="purpose"/u);

// A ready-paper notification can reference a request outside the list response.
state.page = "myRequests";
notificationRows = [{ id: 701, entityType: "DOCUMENT_REQUEST", entityId: 99,
  createdAt: "2026-10-13T09:00:00.000Z", readAt: null }];
state.notifications = [];
state.notificationUnreadCount = 0;
click("notification-toggle");
await tick();
await tick();
assert.equal(state.notifications[0]?.id, 701);
click("notification-open", { id: "701", entityType: "DOCUMENT_REQUEST" });
await tick();
await tick();
await tick();
assert.ok(calls.some(call => call.path === "/api/notifications/701/read" && call.options.method === "POST"), "click marks the notification read");
assert.ok(calls.some(call => call.path === "/api/document-requests/99"), "click fetches its exact request even though it was absent from the list response");
assert.equal(state.selectedId, 99);
assert.ok(state.requests.some(request => request.id === 99), "the specifically fetched detail is hydrated into request state");

// An auth change during read must block the following private request detail.
state.page = "myRequests";
state.notificationsOpen = true;
state.notifications = [{ ...notificationRows[0], entityId: 101, readAt: null }];
deferNotificationRead = true;
const beforeStaleClick = calls.length;
click("notification-open", { id: "701", entityType: "DOCUMENT_REQUEST" });
await tick();
assert.equal(typeof resolveNotificationRead, "function");
state.authEpoch += 1;
resolveNotificationRead(response(200, { notification: { readAt: "2026-10-13T10:00:00.000Z" } }));
await tick();
await tick();
deferNotificationRead = false;
assert.equal(calls.slice(beforeStaleClick).some(call => call.path === "/api/document-requests/101"), false,
  "an auth change prevents fetching the notification's private detail");

// Presentation mode never calls the notification or request endpoints.
state.authEpoch += 1;
state.notificationsOpen = false;
state.notifications = [{ ...notificationRows[0] }];
state.presentationMode = true;
const beforePresentation = calls.length;
click("notification-toggle");
click("notification-open", { id: "701", entityType: "DOCUMENT_REQUEST" });
await tick();
assert.equal(calls.length, beforePresentation, "presentation mode makes no notification API calls");

state.presentationMode = false;
state.role = "hr";
state.user = hr;
const beforeUnauthorized = calls.length;
click("notification-toggle");
click("notification-open", { id: "701", entityType: "DOCUMENT_REQUEST" });
await tick();
assert.equal(calls.length, beforeUnauthorized, "non-employee roles cannot call notification or employee detail endpoints");

// RH records the declaration only after a confirmation click and refreshes the request.
state.role = "hr";
state.user = hr;
state.page = "detail";
state.selectedId = 42;
state.requests = [{ ...documentRequest, status: "issued", manualSignedAt: null }];
click("manual-signature-open", { kind: "document", id: "42" });
assert.match(app.innerHTML, /Confirmer la signature et le cachet/u);
assert.match(app.innerHTML, /Confirmez uniquement après avoir constaté la signature manuscrite et le cachet de la DRH/u);
click("manual-signature-confirm");
await tick();
await tick();
const signatureCall = calls.find(call => call.path === "/api/document-requests/42/manual-signature");
assert.ok(signatureCall, "confirmation posts the handwritten-signature declaration");
assert.equal(signatureCall.options.method, "POST");
assert.equal(signatureCall.options.headers["X-CSRF-Token"], "synthetic-csrf");
assert.deepEqual(JSON.parse(signatureCall.options.body), { confirmed: true });
assert.ok(calls.some(call => call.path === "/api/document-requests/42"), "confirmation refreshes the selected request");
assert.match(app.innerHTML, /Signature et cachet déclarés par les RH/u);
assert.doesNotMatch(app.innerHTML, /data-action="manual-signature-open"/u, "recording the declaration removes the action");

console.log("Ministry main UI integration test passed: navigation hydration, leave issue, employee fields, notification detail/auth guards, and manual-signature confirmation.");
