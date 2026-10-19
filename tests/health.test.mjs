import assert from "node:assert/strict";
import test from "node:test";
import { createHealthFeature } from "../server/features/health.mjs";
import { appendAudit } from "../server/db/audit.mjs";
import { requestId, withRequestContext } from "../server/lib/request-context.mjs";

const response = () => ({ writeHead(code) { this.code = code; }, end(body) { this.body = JSON.parse(body); } });
test("health probes are minimal, coalesced and fail closed for unavailable encryption or DB", async () => {
  let queries = 0;
  const healthy = createHealthFeature({ async query() { queries++; } }, {});
  const live = response(); await healthy.handle({ method: "GET" }, live, "/health/live");
  assert.deepEqual(live.body, { status: "live" }); assert.equal(queries, 0);
  const probes = Array.from({ length: 100 }, response);
  await Promise.all(probes.map(r => healthy.handle({ method: "GET" }, r, "/health/ready")));
  assert.equal(queries, 1); assert.ok(probes.every(r => r.code === 200));
  for (const feature of [createHealthFeature({ query() { throw new Error("private database"); } }, {}), createHealthFeature({}, null)]) {
    const r = response(); await feature.handle({ method: "GET" }, r, "/health/ready");
    assert.equal(r.code, 503); assert.deepEqual(r.body, { status: "unavailable" });
  }
});

test("concurrent audit transactions retain separate server-generated request IDs", async () => {
  const ids = [];
  await Promise.all(Array.from({ length: 10 }, () => withRequestContext(async () => {
    const id = requestId();
    await Promise.resolve();
    await appendAudit({ async execute(sql, params) { assert.equal(params[10], id); } }, { action: "READ" });
    ids.push(id);
  })));
  assert.equal(new Set(ids).size, 10);
  assert.ok(ids.every(id => /^[a-f0-9-]{36}$/u.test(id)));
  assert.equal(requestId(), null);
});

test("operational metrics reject employees and HR even if mistakenly granted audit permission", async () => {
  for (const role of ["employee", "hr", null]) {
    const feature = createHealthFeature({ execute: async () => [] }, {}, { auth: {
      getSession: async () => role ? { session: { user: { role }, userId: 1 } } : null,
      hasPermission: () => true
    }, metrics() { throw new Error("must not read metrics"); } });
    const r = response();
    await feature.handle({ method: "GET", url: "/api/admin/health", socket: { remoteAddress: "127.0.0.1" } }, r, "/api/admin/health");
    assert.equal(r.code, role ? 403 : 401);
  }
});
