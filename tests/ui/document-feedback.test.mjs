import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createDocumentController } from "../../src/features/documents/controller.js";
import { pollPaperJob, safePaperJob } from "../../src/features/documents/paper-jobs.js";

const response = (status, body) => ({ status, ok: status < 400, headers: { get: () => "application/json" }, json: async () => body });
const employeeState = () => ({ ...structuredClone(initialState), signedIn: true, loading: false,
  role: "employee", page: "newRequest", step: 2, formType: "workCertificate", formKind: "attestation",
  user: { permissions: ["requests.create", "requests.view_own"] }, csrfToken: "session-csrf" });

test("paper job metadata keeps only the safe contract fields", () => {
  assert.deepEqual(safePaperJob({ id: "pdf-42", requestId: 42, kind: "document", status: "running", attempts: 2,
    createdAt: "2026-10-21T08:00:00.000Z", internalError: "private detail", payload: { rank: "Agent" } }, "document", 42), {
    id: "pdf-42", requestId: 42, kind: "document", status: "running", attempts: 2,
    createdAt: "2026-10-21T08:00:00.000Z", updatedAt: null, startedAt: null, completedAt: null
  });
  assert.equal(safePaperJob({ id: "pdf-42", requestId: 42, kind: "leave", status: "running" }, "document", 42), null);
});

test("paper job polling stops after its configured bound and leaves a checkable active job", async () => {
  const initial = { id: "pdf-42", requestId: 42, kind: "document", status: "queued", attempts: 0 };
  let reads = 0;
  let latest;
  const result = await pollPaperJob(initial, {
    delay: async () => {}, maxPolls: 2, isCurrent: () => true,
    onUpdate: job => { latest = job; },
    request: async () => {
      reads++;
      return { ok: true, body: { job: { ...initial, status: "running", attempts: 1 } } };
    }
  });

  assert.equal(reads, 2);
  assert.equal(result.status, "running");
  assert.equal(result.pollingTimedOut, true);
  assert.equal(latest.pollingTimedOut, true);
});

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

test("queued document issuance refreshes the request only after the paper job succeeds", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.confirmAction = "issue";
  state.paperIssueDraft = { rank: "Attaché" };
  state.user = { permissions: ["requests.view", "documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "work-certificate", paperDataLoaded: true,
    issueFields: [{ key: "rank", labelKey: "paperRank", type: "text", required: true, maxLength: 40 }] }];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    calls.push({ path, options });
    if (path === "/api/document-requests/42/issue") return response(202, { job: {
      id: "pdf-42", requestId: 42, kind: "document", status: "queued", attempts: 0,
      createdAt: "2026-10-21T08:00:00.000Z", updatedAt: "2026-10-21T08:00:00.000Z"
    } });
    if (path === "/api/paper-jobs/pdf-42") return response(200, { job: {
      id: "pdf-42", requestId: 42, kind: "document", status: "succeeded", attempts: 1,
      createdAt: "2026-10-21T08:00:00.000Z", updatedAt: "2026-10-21T08:00:01.000Z"
    } });
    if (path === "/api/document-requests/42") return response(200, { request: { ...state.requests[0], status: "issued" } });
    throw new Error(`Unexpected request: ${path}`);
  });
  const controller = createDocumentController({ state, draw() {}, flash() {}, pollDelay: async () => {} });

  await controller.transition("issued");

  assert.deepEqual(calls.map(call => call.path), [
    "/api/document-requests/42/issue", "/api/paper-jobs/pdf-42", "/api/document-requests/42"
  ]);
  assert.equal(state.requests[0].status, "issued");
  assert.equal(state.paperJobs["document:42"].status, "succeeded");
  assert.equal(state.confirmAction, null);
  assert.deepEqual(state.paperIssueDraft, {});
});

test("failed document issuance leaves the request approved and keeps RH paper fields for retry", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.confirmAction = "issue";
  state.paperIssueDraft = { rank: "Attaché" };
  state.user = { permissions: ["requests.view", "documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "work-certificate", paperDataLoaded: true,
    issueFields: [{ key: "rank", labelKey: "paperRank", type: "text", required: true, maxLength: 40 }] }];
  let issuePosts = 0;
  let jobReads = 0;
  let retryPayload;
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    if (path === "/api/document-requests/42/issue") {
      issuePosts++;
      if (issuePosts === 2) retryPayload = JSON.parse(options.body);
      return response(202, { job: {
        id: "pdf-42", requestId: 42, kind: "document", status: "queued", attempts: issuePosts - 1
      } });
    }
    if (path === "/api/paper-jobs/pdf-42") {
      jobReads++;
      return response(200, { job: {
        id: "pdf-42", requestId: 42, kind: "document", status: jobReads === 1 ? "failed" : "succeeded", attempts: 2
      } });
    }
    if (path === "/api/document-requests/42") return response(200, { request: { ...state.requests[0], status: "issued" } });
    throw new Error(`Unexpected request: ${path}`);
  });
  const controller = createDocumentController({ state, draw() {}, flash() {}, pollDelay: async () => {} });

  await controller.transition("issued");

  assert.equal(state.requests[0].status, "approved");
  assert.equal(state.paperJobs["document:42"].status, "failed");
  assert.equal(state.documentSubmitError, "");
  assert.equal(state.confirmAction, "issue");
  assert.deepEqual(state.paperIssueDraft, { rank: "Attaché" });
  assert.equal(state.documentSubmitBusy, false);

  state.paperIssueDraft.rank = "Conseiller";
  await controller.transition("issued");

  assert.equal(issuePosts, 2);
  assert.deepEqual(retryPayload, { paperData: { rank: "Conseiller" } });
  assert.equal(state.requests[0].status, "issued");
  assert.equal(state.paperJobs["document:42"].status, "succeeded");
  assert.deepEqual(state.paperIssueDraft, {});
});

test("leaving a document detail aborts its PDF poll before it can update another selection", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.confirmAction = "issue";
  state.paperIssueDraft = { rank: "Attaché" };
  state.user = { permissions: ["requests.view", "documents.issue"] };
  state.requests = [{ id: 42, status: "approved", templateKey: "work-certificate", paperDataLoaded: true,
    issueFields: [{ key: "rank", labelKey: "paperRank", type: "text", required: true, maxLength: 40 }] }];
  let pollStarted;
  let aborted = false;
  const waitingForPoll = new Promise(resolve => { pollStarted = resolve; });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    calls.push(path);
    if (path === "/api/document-requests/42/issue") return response(202, { job: {
      id: "pdf-42", requestId: 42, kind: "document", status: "queued", attempts: 0
    } });
    throw new Error(`Unexpected request: ${path}`);
  });
  const controller = createDocumentController({ state, draw() {}, flash() {}, pollDelay: (_ms, signal) =>
    new Promise(resolve => {
      pollStarted();
      signal.addEventListener("abort", () => { aborted = true; resolve(); }, { once: true });
    }) });
  const pending = controller.transition("issued");

  await waitingForPoll;
  assert.equal(state.documentSubmitBusy, false);
  assert.equal(state.confirmAction, "issue");
  await controller.transition("issued");
  assert.equal(calls.length, 1);
  state.selectedId = 43;
  controller.cancelPaperJobPolling(43);
  await pending;

  assert.equal(aborted, true);
  assert.deepEqual(calls, ["/api/document-requests/42/issue"]);
  assert.equal(state.requests[0].status, "approved");
  assert.equal(state.documentSubmitBusy, false);
});

test("returning to a document detail resumes a queued job from the server request", async t => {
  const state = employeeState();
  state.role = "hr";
  state.page = "detail";
  state.selectedId = 42;
  state.user = { permissions: ["requests.view", "documents.issue"] };
  state.requests = [{ id: 42, status: "approved" }];
  const job = { id: "pdf-42", requestId: 42, kind: "document", status: "queued", attempts: 0,
    createdAt: "2026-10-21T08:00:00.000Z", updatedAt: "2026-10-21T08:00:00.000Z" };
  let detailReads = 0;
  const calls = [];
  t.mock.method(globalThis, "fetch", async path => {
    calls.push(path);
    if (path === "/api/document-requests/42") {
      detailReads++;
      return response(200, { request: { id: 42, status: detailReads === 1 ? "approved" : "issued",
        generationJob: { ...job, status: detailReads === 1 ? "queued" : "succeeded" } } });
    }
    if (path === "/api/paper-jobs/pdf-42") return response(200, { job: { ...job, status: "succeeded", attempts: 1 } });
    throw new Error(`Unexpected request: ${path}`);
  });
  const controller = createDocumentController({ state, draw() {}, flash() {}, pollDelay: async () => {} });

  await controller.refreshSelected();
  await new Promise(resolve => setImmediate(resolve));

  assert.deepEqual(calls, ["/api/document-requests/42", "/api/paper-jobs/pdf-42", "/api/document-requests/42"]);
  assert.equal(state.requests[0].status, "issued");
  assert.equal(state.paperJobs["document:42"].status, "succeeded");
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
  await new Promise(setImmediate);
  assert.equal(typeof finishBlob, "function", "Wait until the download body is being read");
  state.authEpoch++;
  finishBlob(new Blob(["pdf"]));
  await pending;
  assert.equal(urlCalls, 0);
});
