import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createDocumentController } from "../../src/features/documents/controller.js";

const response = (status, body) => ({ status, ok: status < 400, headers: { get: () => "application/json" }, json: async () => body });
const employeeState = () => ({ ...structuredClone(initialState), signedIn: true, loading: false,
  role: "employee", page: "newRequest", step: 2, formType: "workCertificate", formKind: "attestation",
  user: { permissions: ["requests.create", "requests.view_own"] }, csrfToken: "session-csrf" });

test("a double click sends one document request while submission is pending", async t => {
  const state = employeeState();
  const responses = [];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    calls++;
    assert.equal(options.headers["X-CSRF-Token"], "session-csrf");
    assert.deepEqual(JSON.parse(options.body), { typeId: "workCertificate" });
    return new Promise(resolve => { responses.push(resolve); });
  });
  const controller = createDocumentController({ state, draw() {}, flash() {} });
  const pending = controller.submitRequest("workCertificate");
  const duplicate = controller.submitRequest("workCertificate");
  try {
    assert.equal(calls, 1);
    assert.equal(state.documentSubmitBusy, true);
  } finally {
    for (const finish of responses) finish(response(201, { request: { id: 42, employee: "self" } }));
    await Promise.all([pending, duplicate]);
  }
  assert.equal(state.documentSubmitBusy, false);
  assert.equal(state.createdId, 42);
  assert.equal(state.step, 3);
});

test("submission failure keeps the selected document and review step available", async t => {
  const state = employeeState();
  t.mock.method(globalThis, "fetch", async () => response(503, { error: "unavailable" }));
  await createDocumentController({ state, draw() {}, flash() {} }).submitRequest("workCertificate");
  assert.equal(state.step, 2);
  assert.equal(state.formType, "workCertificate");
  assert.equal(state.documentSubmitError, "documentSubmitUnavailable");
  assert.equal(state.documentSubmitBusy, false);
});

test("template requests include only the entered employee details", async t => {
  const state = employeeState();
  state.documentRequestDetails = { employer: "Direction des archives" };
  state.documentCatalog = [{ id: "workCertificate", kind: "attestation", active: true, templateKey: "work-certificate",
    requestFields: [{ key: "employer", labelKey: "employerLabel", type: "text", required: true, maxLength: 80 }] }];
  let submitted;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    submitted = JSON.parse(options.body);
    return response(201, { request: { id: 42, employee: "self" } });
  });
  await createDocumentController({ state, draw() {}, flash() {} }).submitRequest("workCertificate");
  assert.deepEqual(submitted, { typeId: "workCertificate", details: { employer: "Direction des archives" } });
});

test("template request validation rejects missing required values", () => {
  const state = employeeState();
  state.documentCatalog = [{ id: "workCertificate", active: true, templateKey: "work-certificate",
    requestFields: [{ key: "employer", labelKey: "employerLabel", type: "text", required: true }] }];
  const controller = createDocumentController({ state, draw() {}, flash() {} });
  assert.equal(controller.validateRequestDetails("workCertificate"), false);
  assert.equal(state.documentSubmitError, "paperFieldRequired");
});

test("RH document issuance sends validated paper values for template-backed requests", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.user = { permissions: ["documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "work-certificate",
    paperDataLoaded: true, issueFields: [{ key: "rank", labelKey: "paperRank", type: "text", required: true, maxLength: 120 }] }];
  state.paperIssueDraft = { rank: "Attaché" };
  let submitted;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    submitted = JSON.parse(options.body);
    return response(200, { request: { ...state.requests[0], status: "issued" } });
  });
  await createDocumentController({ state, draw() {}, flash() {} }).transition("issued");
  assert.deepEqual(submitted, { paperData: { rank: "Attaché" } });
  assert.deepEqual(state.paperIssueDraft, {});
});

test("a review-required document cannot issue until RH confirms review", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.user = { permissions: ["documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "maternity-leave", templateReviewRequired: true,
    paperDataLoaded: true, issueFields: [{ key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true, maxLength: 120 }] }];
  state.paperIssueDraft = { doctorName: "Doctor" };
  state.paperReviewConfirmed = false;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return response(200, {}); });
  await createDocumentController({ state, draw() {}, flash() {} }).transition("issued");
  assert.equal(calls, 0);
  assert.equal(state.documentSubmitError, "paperReviewConfirmationRequired");
});

test("unavailable document lists expose an error instead of an empty successful result", async t => {
  const state = employeeState();
  t.mock.method(globalThis, "fetch", async () => response(503, { error: "unavailable" }));
  await createDocumentController({ state, draw() {}, flash() {} }).loadRequests();
  assert.equal(state.documentRequestsError, "documentRequestsUnavailable");
  assert.equal(state.documentRequestsLoading, false);
});

test("an old submission response cannot replace a new request form", async t => {
  const state = employeeState();
  let finish;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const pending = createDocumentController({ state, draw() {}, flash() {} }).submitRequest("workCertificate");
  state.documentFlowVersion += 1;
  state.step = 1;
  state.formType = "another-type";
  state.documentSubmitBusy = false;
  finish(response(201, { request: { id: 42, employee: "self" } }));
  await pending;
  assert.equal(state.step, 1);
  assert.equal(state.formType, "another-type");
  assert.equal(state.requests[0].id, 42);
});

test("a pending response cannot restore requests after the session changes", async t => {
  const state = employeeState();
  let finish;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const pending = createDocumentController({ state, draw() {}, flash() {} }).submitRequest("workCertificate");
  state.authEpoch += 1;
  state.requests = [];
  state.documentSubmitBusy = false;
  state.signedIn = false;
  state.user = null;
  finish(response(201, { request: { id: 42, employee: "self" } }));
  await pending;
  assert.deepEqual(state.requests, []);
  assert.equal(state.createdId, null);
  assert.equal(state.documentSubmitBusy, false);
});

test("a saved submission refreshes tracking after leaving the wizard without changing the new page", async t => {
  const state = employeeState();
  let finish;
  const renders = [];
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const pending = createDocumentController({ state, draw(focus) { renders.push({ page: state.page, focus }); }, flash() {} }).submitRequest("workCertificate");
  state.documentFlowVersion += 1;
  state.documentSubmitBusy = false;
  state.page = "myRequests";
  const before = renders.length;
  finish(response(201, { request: { id: 42, employee: "self" } }));
  await pending;
  assert.equal(state.page, "myRequests");
  assert.ok(renders.length > before);
  assert.equal(renders.at(-1).focus, undefined);
});

test("document detail refresh is tied to the selected request and detail page", async t => {
  const state = employeeState();
  state.page = "detail";
  state.selectedId = 42;
  state.user.permissions.push("requests.view_own");
  let finish;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const controller = createDocumentController({ state, draw() {}, flash() {} });
  const pending = controller.refreshSelected();
  assert.equal(state.documentDetailLoading, true);
  state.selectedId = 43;
  state.requests = [{ id: 43, status: "submitted" }];
  finish(response(200, { request: { id: 42, paperData: { rank: "Agent" } } }));
  await pending;
  assert.equal(state.documentDetailLoading, true);
  assert.deepEqual(state.requests, [{ id: 43, status: "submitted" }]);
});

test("document issuance remains locked until detail dossier fields have loaded", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.user = { permissions: ["documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "work-certificate", issueFields: [] }];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return response(200, {}); });
  await createDocumentController({ state, draw() {}, flash() {} }).transition("issued");
  assert.equal(calls, 0);
  assert.equal(state.documentSubmitError, "documentRequestsUnavailable");
});

test("a completed document transition updates its request without closing another selection's dialog", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.confirmAction = "issue";
  state.paperIssueDraft = { rank: "Attaché" };
  state.user = { permissions: ["documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "work-certificate", paperDataLoaded: true,
    issueFields: [{ key: "rank", labelKey: "paperRank", type: "text", required: true, maxLength: 40 }] }];
  let finish;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const pending = createDocumentController({ state, draw() {}, flash() {} }).transition("issued");
  assert.equal(state.documentSubmitBusy, true);
  state.selectedId = 43;
  state.confirmAction = "reject";
  finish(response(200, { request: { id: 42, status: "issued" } }));
  await pending;
  assert.equal(state.requests[0].status, "issued");
  assert.equal(state.selectedId, 43);
  assert.equal(state.confirmAction, "reject");
  assert.equal(state.paperIssueDraft.rank, "Attaché");
  assert.equal(state.documentSubmitBusy, false);
});

test("document PDF download stops if the session changes while the body is being read", async t => {
  const state = employeeState();
  state.role = "employee";
  state.user.permissions.push("documents.view_own");
  state.requests = [{ id: 42, employee: "self", status: "issued" }];
  let finishBlob;
  let urlCalls = 0;
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, headers: { get: () => "application/pdf" },
    blob: () => new Promise(resolve => { finishBlob = resolve; }) }));
  t.mock.method(URL, "createObjectURL", () => { urlCalls++; return "blob:demo"; });
  const pending = createDocumentController({ state, draw() {}, flash() {} }).downloadDemo(42);
  await Promise.resolve();
  state.authEpoch++;
  finishBlob(new Blob(["pdf"]));
  await pending;
  assert.equal(urlCalls, 0);
});
