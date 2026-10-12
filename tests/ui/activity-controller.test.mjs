import assert from "node:assert/strict";
import test from "node:test";
import { createActivityController } from "../../src/features/activity/controller.js";

const stateFor = overrides => ({ signedIn: true, role: "hr", page: "history", authEpoch: 4,
  user: { permissions: ["history.view"] }, activity: [], activityPage: 1, activityPageCount: 0,
  activityTotal: 0, activityLoading: false, activityError: "", ...overrides });
const body = { activity: [{ action: "READ", entityType: "EMPLOYEE", entityId: "12",
  timestamp: "2026-10-09T10:00:00.000Z", actor: "Agent RH" }], page: 2, pageCount: 3, total: 61 };

test("activity controller loads pages for authorized history viewers", async () => {
  const state = stateFor();
  const draws = [];
  const controller = createActivityController({ state, draw: () => draws.push(true), request: async path => {
    assert.equal(path, "/api/activity?page=2");
    return { ok: true, body };
  } });
  await controller.load(2);
  assert.deepEqual(state.activity, body.activity);
  assert.equal(state.activityPage, 2);
  assert.equal(state.activityPageCount, 3);
  assert.equal(state.activityTotal, 61);
  assert.equal(state.activityLoading, false);
  assert.equal(draws.length, 2);
});

test("activity controller blocks role, permission, page, and presentation mismatches", async () => {
  for (const overrides of [
    { role: "employee", user: { permissions: ["audit.view", "history.view"] } },
    { role: "hr", user: { permissions: ["audit.view"] } },
    { role: "admin", user: { permissions: ["history.view"] } },
    { role: "admin", user: { permissions: ["audit.view"] }, page: "dashboard" },
    { role: "admin", user: { permissions: ["audit.view"] }, presentationMode: true }
  ]) {
    const state = stateFor(overrides);
    let requests = 0;
    const controller = createActivityController({ state, draw() {}, request: async () => { requests += 1; } });
    await controller.load();
    assert.equal(requests, 0);
  }
});

test("activity controller ignores stale responses and reset clears feed state", async () => {
  for (const invalidate of [state => { state.authEpoch += 1; }, state => { state.page = "dashboard"; }]) {
    const state = stateFor();
    let resolveRequest;
    const controller = createActivityController({ state, draw() {}, request: () => new Promise(resolve => { resolveRequest = resolve; }) });
    const loading = controller.load();
    invalidate(state);
    resolveRequest({ ok: true, body });
    await loading;
    assert.deepEqual(state.activity, []);
  }
  const state = stateFor({ activity: body.activity, activityPage: 2, activityPageCount: 3,
    activityTotal: 61, activityLoading: true, activityError: "activityUnavailable" });
  const controller = createActivityController({ state, draw() {}, request: async () => ({ ok: false }) });
  controller.reset();
  assert.deepEqual(state.activity, []);
  assert.equal(state.activityPage, 1);
  assert.equal(state.activityPageCount, 0);
  assert.equal(state.activityTotal, 0);
  assert.equal(state.activityLoading, false);
  assert.equal(state.activityError, "");
});
