import assert from "node:assert/strict";
import test from "node:test";
import { apiRequest, setRequestFailureHandler } from "../../src/api/request.js";
import { state } from "../../src/app/state.js";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "../../server/static.mjs";
import { sendJson, setSecurityHeaders } from "../../server/lib/http.mjs";
import { withRequestContext, requestId } from "../../server/lib/request-context.mjs";
import { withBrowser } from "../support/browser.mjs";

test("expired protected requests signal workspace cleanup while login errors and temporary outages do not", async t => {
  const events = [];
  let status = 401;
  t.mock.method(globalThis, "fetch", async () => ({ status, ok: status < 400,
    headers: { get: () => "application/json" }, json: async () => ({ error: "Authentication required" }) }));
  const prior = Object.getOwnPropertyDescriptor(globalThis, "dispatchEvent");
  Object.defineProperty(globalThis, "dispatchEvent", { configurable: true, value: event => events.push(event.type) });
  try {
    await apiRequest("/api/auth/login"); await apiRequest("/api/auth/session");
    assert.deepEqual(events, []);
    await apiRequest("/api/hr/employees"); assert.deepEqual(events, ["portal:session-expired"]);
    status = 503; await apiRequest("/api/hr/employees"); assert.equal(events.length, 1);
    status = 403; await apiRequest("/api/admin/users"); assert.equal(events.length, 1);
  } finally {
    if (prior) Object.defineProperty(globalThis, "dispatchEvent", prior); else delete globalThis.dispatchEvent;
  }
});

test("API failures expose safe status codes rather than server database details", async t => {
  t.mock.method(globalThis, "fetch", async () => ({ status: 503, ok: false,
    headers: { get: name => name === "content-type" ? "application/json" : name === "retry-after" ? "1" : null },
    json: async () => ({ error: "SELECT synthetic_private FROM synthetic_table", sql: "synthetic SQL" }) }));
  const result = await apiRequest("/api/document-types");
  assert.equal(result.failure.code, "SERVICE_UNAVAILABLE");
  assert.equal(result.failure.retryAfter, 1);
  assert.equal(result.body.error, "Service temporarily unavailable");
  assert.doesNotMatch(JSON.stringify(result), /synthetic_private|synthetic SQL/);
});

test("malformed successful API responses become predictable failures and leave drafts alone", async t => {
  const previous = state.employeeLeaveDraft;
  state.employeeLeaveDraft = { typeId: "synthetic", startDate: "2099-01-01", reason: "Synthetic draft" };
  t.after(() => { state.employeeLeaveDraft = previous; });
  t.mock.method(globalThis, "fetch", async () => ({ status: 200, ok: true,
    headers: { get: () => "application/json" }, json: async () => { throw new SyntaxError("synthetic SQL response"); } }));
  const result = await apiRequest("/api/leave-types");
  assert.equal(result.ok, false);
  assert.equal(result.failure.code, "UNEXPECTED_RESPONSE");
  assert.equal(state.employeeLeaveDraft.reason, "Synthetic draft");
  assert.doesNotMatch(JSON.stringify(result), /synthetic SQL/);
});

test("network failures throw a safe typed error and cancellations stay silent", async t => {
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (cancelled) throw new DOMException("Cancelled", "AbortError");
    throw new TypeError("synthetic private network detail");
  });
  await assert.rejects(apiRequest("/api/document-types"), error => error.code === "NETWORK_UNAVAILABLE" &&
    !error.message.includes("private"));
  cancelled = true;
  await assert.rejects(apiRequest("/api/document-types"), { name: "AbortError" });
});

test("an unreadable unauthorized response still expires the current protected session", async t => {
  const events = [];
  const prior = Object.getOwnPropertyDescriptor(globalThis, "dispatchEvent");
  Object.defineProperty(globalThis, "dispatchEvent", { configurable: true, value: event => { events.push(event.type); return true; } });
  t.after(() => { if (prior) Object.defineProperty(globalThis, "dispatchEvent", prior); else delete globalThis.dispatchEvent; });
  t.mock.method(globalThis, "fetch", async () => ({ status: 401, ok: false,
    headers: { get: () => "application/json" }, json: async () => { throw new SyntaxError("synthetic malformed body"); } }));
  await apiRequest("/api/hr/employees");
  assert.deepEqual(events, ["portal:session-expired"]);
});

test("validation payloads and empty successful responses keep their existing contracts", async t => {
  const payload = { error: "Invalid leave", code: "LEAVE_DURATION_LIMIT", fields: ["endDate"], shortages: [{ year: 2099, missingDays: 2 }] };
  let empty = false;
  t.mock.method(globalThis, "fetch", async () => empty ? { status: 204, ok: true, headers: { get: () => null } } : ({ status: 422, ok: false,
    headers: { get: () => "application/json" }, json: async () => payload }));
  assert.deepEqual((await apiRequest("/api/leave-requests")).body, payload);
  empty = true;
  assert.deepEqual(await apiRequest("/api/auth/logout", { method: "POST" }), { status: 204, ok: true, body: null });
});

test("failure feedback ignores old sessions and never automatically retries uncertain writes", async t => {
  const originalEpoch = state.authEpoch;
  const failures = [];
  setRequestFailureHandler(failure => failures.push(failure));
  t.after(() => { setRequestFailureHandler(null); state.authEpoch = originalEpoch; });
  let calls = 0;
  let obsolete = false;
  t.mock.method(globalThis, "fetch", async () => { calls++; if (obsolete) state.authEpoch++; throw new TypeError("synthetic network detail"); });
  await assert.rejects(apiRequest("/api/leave-requests", { method: "POST" }));
  assert.equal(calls, 1);
  assert.equal(failures[0].uncertain, true);
  obsolete = true;
  await assert.rejects(apiRequest("/api/leave-requests", { method: "POST" }));
  assert.equal(failures.length, 1);
});

test("file requests use the same safe failure feedback without treating exports as mutations", async t => {
  const { apiDownload } = await import("../../src/api/request.js");
  const failures = [];
  setRequestFailureHandler(failure => failures.push(failure));
  t.after(() => setRequestFailureHandler(null));
  t.mock.method(globalThis, "fetch", async () => ({ status: 503, ok: false, headers: { get: () => null } }));
  const response = await apiDownload("/api/hr/career-records/export", { method: "POST" });
  assert.equal(response.status, 503);
  assert.equal(failures[0].code, "SERVICE_UNAVAILABLE");
  assert.equal(failures[0].uncertain, false);
});

test("browser error feedback preserves entered fields and remains keyboard accessible inside a modal", async () => {
  const serve = createStaticHandler(fileURLToPath(new URL("../../", import.meta.url)));
  const server = createServer((request, response) => withRequestContext(() => {
    setSecurityHeaders(response, request);
    response.setHeader("X-Request-Id", requestId());
    if (request.url === "/api/auth/session") { sendJson(response, 401, { csrfToken: "synthetic" }); return; }
    if (request.url === "/api/synthetic-failure") {
      sendJson(response, 503, { error: "synthetic private SQL" }, { "Retry-After": "1" }); return;
    }
    void serve(request, response, new URL(request.url, "http://localhost").pathname);
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await withBrowser(async ({ send, evaluate, waitFor }) => {
      await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
      await waitFor("document.querySelector('#login-form') !== null");
      assert.equal(await evaluate("document.querySelector('.request-feedback')===null"), true);
      await evaluate(`(async()=>{
        const {state}=await import('/src/app/state.js');
        const {presentationState}=await import('/src/presentation/state.js');
        const {render}=await import('/src/views.js');
        const {apiRequest}=await import('/src/api/request.js');
        window.s=state;window.apiRequest=apiRequest;
        Object.assign(state,presentationState('admin','en'),{presentationMode:false,page:'leaveTypes',leaveTypes:[],leaveFormOpen:true,requestFailure:null});
        document.documentElement.lang='en';document.documentElement.dir='ltr';
        document.querySelector('#app').innerHTML=render(state);
        window.retainedField=document.querySelector('.confirm-dialog input');retainedField.value='Synthetic saved draft';retainedField.focus();
        await apiRequest('/api/synthetic-failure');
      })()`);
      assert.equal(await evaluate("document.querySelector('.confirm-dialog input')===retainedField && retainedField.value==='Synthetic saved draft' && document.activeElement===retainedField"), true);
      assert.equal(await evaluate("document.querySelector('[role=dialog][aria-modal=true]').contains(document.querySelector('#request-feedback'))"), true);
      assert.equal(await evaluate("document.querySelector('#request-feedback').textContent.includes('synthetic private SQL')"), false);
      await evaluate("document.querySelector('.confirm-dialog button').focus()");
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", modifiers: 8 });
      assert.equal(await evaluate("document.activeElement.dataset.action==='dismiss-request-failure'"), true);
      await evaluate("retainedField.focus()");
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      assert.equal(await evaluate("s.leaveFormOpen && !s.requestFailure && retainedField.value==='Synthetic saved draft' && document.activeElement===retainedField"), true);
      for (const lang of ["ar", "fr", "en"]) {
        await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
        await evaluate(`(async()=>{s.lang='${lang}';document.documentElement.lang=s.lang;document.documentElement.dir=s.lang==='ar'?'rtl':'ltr';await apiRequest('/api/synthetic-failure')})()`);
        assert.equal(await evaluate("(()=>{const r=document.querySelector('.request-feedback').getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight})()"), true);
        await evaluate("document.querySelector('[data-action=dismiss-request-failure]').click()");
        assert.equal(await evaluate("s.leaveFormOpen && !s.requestFailure && retainedField.value==='Synthetic saved draft'"), true);
      }
    });
  } finally { await new Promise(resolve => server.close(resolve)); }
});
