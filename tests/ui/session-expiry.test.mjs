import assert from "node:assert/strict";
import test from "node:test";
import { apiRequest } from "../../src/api/request.js";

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
