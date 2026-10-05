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
