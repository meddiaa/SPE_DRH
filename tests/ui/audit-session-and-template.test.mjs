import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { apiRequest } from "../../src/api/request.js";
import { createDocumentController } from "../../src/features/documents/controller.js";
import { requestDetail } from "../../src/features/documents/views.js";
import { createAuthController } from "../../src/features/auth/controller.js";

const response = (status, body) => ({ status, ok: status < 400,
  headers: { get: () => "application/json" }, json: async () => body });

test("an old unauthorized response cannot expire a replacement session", async t => {
  const epoch = initialState.authEpoch;
  const events = [];
  let finish;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const prior = Object.getOwnPropertyDescriptor(globalThis, "dispatchEvent");
  Object.defineProperty(globalThis, "dispatchEvent", { configurable: true, value: event => events.push(event.type) });
  try {
    const pending = apiRequest("/api/hr/employees");
    initialState.authEpoch++;
    finish(response(401, { error: "Authentication required" }));
    await pending;
    assert.deepEqual(events, []);
    t.mock.method(globalThis, "fetch", async () => response(401, { error: "Authentication required" }));
    await apiRequest("/api/hr/employees");
    assert.deepEqual(events, ["portal:session-expired"]);
  } finally {
    initialState.authEpoch = epoch;
    if (prior) Object.defineProperty(globalThis, "dispatchEvent", prior); else delete globalThis.dispatchEvent;
  }
});

const issueState = () => ({ ...structuredClone(initialState), signedIn: true, loading: false,
  role: "hr", page: "detail", selectedId: 42, confirmAction: "issue", csrfToken: "synthetic-csrf",
  user: { permissions: ["documents.issue"] }, documentCatalog: [{ id: "custom", names: { fr: "Certificate" } }],
  paperIssueDraft: { employmentEnd: "2026-01-15" },
  requests: [{ id: 42, type: "custom", status: "approved", templateKey: null, customTemplate: true,
    paperDataLoaded: true, person: { name: "Synthetic employee", number: "TEST-42", direction: "Test" },
    created: "2026-01-01", history: [],
    issueFields: [{ key: "employmentEnd", labelKey: "paperEmploymentEnd", type: "date", required: true }] }] });

test("custom document issuance displays the required HR fields", () => {
  assert.match(requestDetail(issueState()), /data-paper-detail="employmentEnd"/);
});

test("custom document issuance sends entered HR fields", async t => {
  const state = issueState();
  let payload;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    payload = JSON.parse(options.body);
    return response(200, { request: { ...state.requests[0], status: "issued" } });
  });
  await createDocumentController({ state, draw() {}, flash() {} }).transition("issued");
  assert.deepEqual(payload, { paperData: { employmentEnd: "2026-01-15" } });
});

test("custom document issuance blocks missing required HR fields", async t => {
  const state = issueState();
  state.paperIssueDraft = {};
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return response(200, {}); });
  await createDocumentController({ state, draw() {}, flash() {} }).transition("issued");
  assert.equal(calls, 0);
  assert.equal(state.documentSubmitError, "paperFieldInvalid");
});

test("session cleanup discards the HR rejection draft before another login", t => {
  const state = issueState();
  state.confirmAction = "reject";
  state.rejectReason = "Synthetic confidential HR explanation";
  state.search = "Synthetic private employee lookup";
  const prior = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { history: { replaceState() {} } } });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "window", prior); else delete globalThis.window;
  });
  createAuthController({ state }).clearSession();
  assert.equal(state.rejectReason, "");
  assert.equal(state.confirmAction, null);
  assert.equal(state.search, "");
});
