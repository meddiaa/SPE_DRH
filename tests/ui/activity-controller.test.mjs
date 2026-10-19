import assert from "node:assert/strict";
import test from "node:test";
import { createActivityController } from "../../src/features/activity/controller.js";
import { activityView } from "../../src/features/activity/views.js";
import { activityActionLabel, activityEntityLabel } from "../../src/features/activity/labels.js";

const stateFor = overrides => ({ signedIn: true, role: "hr", page: "history", authEpoch: 4,
  user: { permissions: ["history.view"] }, activity: [], activityPage: 1, activityPageCount: 0,
  activityTotal: 0, activityLoading: false, activityError: "", ...overrides });
const body = { activity: [{ action: "READ", entityType: "EMPLOYEE", entityId: "12",
  timestamp: "2026-10-09T10:00:00.000Z", actor: "Agent RH", actorId: "23", outcome: "SUCCESS" }], page: 2, pageCount: 3, total: 61 };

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

test("activity controller sends admin filters and accepts minimized outcome metadata", async () => {
  const state = stateFor({ role: "admin", user: { permissions: ["audit.view"] } });
  const controller = createActivityController({ state, draw() {}, request: async path => {
    const url = new URL(path, "http://localhost");
    assert.equal(url.searchParams.get("q"), "LOGIN");
    assert.equal(url.searchParams.get("action"), "LOGIN");
    assert.equal(url.searchParams.get("status"), "FAILED");
    return { ok: true, body: { ...body, activity: [{ ...body.activity[0], actorUsername: "admin.user", outcome: "FAILED" }] } };
  } });
  controller.setFilters({ q: " LOGIN ", action: "LOGIN", status: "FAILED" });
  await controller.load(1);
  assert.equal(state.activity[0].outcome, "FAILED");
  assert.equal(state.activity[0].actorId, "23");
  assert.equal(state.activity[0].actorUsername, "admin.user");
});

test("activity view shows admin audit filters and unambiguous, escaped actor identifiers", () => {
  const html = activityView({ lang: "en", role: "admin", activityFilters: { q: "", action: "", from: "", to: "", status: "" },
    activity: [{ action: "LOGIN", entityType: "USER", entityId: "23", timestamp: "2026-10-09T10:00:00.000Z",
      actor: "Admin User", actorId: "23", actorUsername: "admin<&user", outcome: "SUCCESS" }],
    activityLoading: false, activityError: "", activityPage: 1, activityPageCount: 1 });
  assert.match(html, /id="activity-search-form"/u);
  assert.match(html, /name="status"/u);
  assert.match(html, /User ID/u);
  assert.match(html, /Account username/u);
  assert.match(html, /Login · Account/u);
  assert.doesNotMatch(html, /LOGIN · USER/u);
  assert.match(html, /11:00:00/u);
  assert.match(html, /admin&lt;&amp;user/u);
  assert.doesNotMatch(html, /admin<&user/u);
});

test("activity labels translate known event families and hide unknown schema names", () => {
  assert.equal(activityActionLabel("fr", "APPROVE"), "Approbation");
  assert.equal(activityActionLabel("ar", "APPROVE"), "موافقة");
  assert.equal(activityEntityLabel("en", "EMPLOYEE_CAREER"), "Personnel record");
  assert.equal(activityEntityLabel("fr", "SECURITY_EVENT"), "Sécurité");
  assert.equal(activityEntityLabel("en", "UNRECOGNIZED_INTERNAL_TABLE"), "Record");
  assert.equal(activityActionLabel("en", "NEW_INTERNAL_ACTION"), "Administrative action");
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
