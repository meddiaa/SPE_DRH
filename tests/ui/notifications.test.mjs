import assert from "node:assert/strict";
import test from "node:test";
import { createNotificationsController } from "../../src/features/notifications/controller.js";
import { notificationControl, notificationsPanel } from "../../src/features/notifications/views.js";

const notification = { id: 18, entityType: "DOCUMENT_REQUEST", entityId: 42, createdAt: "2026-10-12T12:30:00.000Z", readAt: null };
const stateFor = overrides => ({ signedIn: true, role: "employee", presentationMode: false, authEpoch: 8,
  user: { permissions: ["requests.view_own"] }, csrfToken: "csrf-test", lang: "en", notifications: [],
  notificationUnreadCount: 0, notificationsLoading: false, notificationsError: "", notificationsOpen: false,
  notificationBusyId: null, ...overrides });

test("notifications controller loads only notification fields for an authorized employee", async () => {
  const state = stateFor();
  const controller = createNotificationsController({ state, draw() {}, request: async path => {
    assert.equal(path, "/api/notifications");
    return { ok: true, body: { notifications: [{ ...notification, privateName: "Do not retain" }], unreadCount: 1 } };
  } });
  assert.equal(await controller.load(), true);
  assert.deepEqual(state.notifications, [notification]);
  assert.equal(state.notificationUnreadCount, 1);
  assert.equal(state.notificationsLoading, false);
});

test("notifications controller gates API use by employee role, permission, sign-in, and presentation mode", async () => {
  for (const overrides of [{ role: "hr" }, { signedIn: false }, { user: { permissions: [] } }, { presentationMode: true }]) {
    const state = stateFor(overrides);
    let calls = 0;
    const controller = createNotificationsController({ state, draw() {}, request: async () => { calls += 1; } });
    assert.equal(await controller.load(), false);
    assert.equal(await controller.markRead(notification.id), false);
    assert.equal(calls, 0);
  }
});

test("notifications controller ignores auth-stale loads and reset clears state", async () => {
  const state = stateFor();
  let resolve;
  const controller = createNotificationsController({ state, draw() {}, request: () => new Promise(done => { resolve = done; }) });
  const pending = controller.load();
  state.authEpoch += 1;
  resolve({ ok: true, body: { notifications: [notification], unreadCount: 1 } });
  assert.equal(await pending, false);
  assert.deepEqual(state.notifications, []);

  state.notifications = [notification];
  state.notificationUnreadCount = 1;
  state.notificationsOpen = true;
  controller.reset();
  assert.deepEqual(state.notifications, []);
  assert.equal(state.notificationUnreadCount, 0);
  assert.equal(state.notificationsOpen, false);
});

test("markRead uses bounded IDs, csrf, and updates unread count only after success", async () => {
  const state = stateFor({ notifications: [{ ...notification }], notificationUnreadCount: 1 });
  const controller = createNotificationsController({ state, draw() {}, request: async (path, options) => {
    assert.equal(path, "/api/notifications/18/read");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-CSRF-Token"], "csrf-test");
    assert.equal(options.body, "{}");
    return { ok: true, body: {} };
  } });
  assert.equal(await controller.markRead("18"), true);
  assert.ok(state.notifications[0].readAt);
  assert.equal(state.notificationUnreadCount, 0);

  let calls = 0;
  const invalid = createNotificationsController({ state, draw() {}, request: async () => { calls += 1; return { ok: true }; } });
  assert.equal(await invalid.markRead("18/../../users"), false);
  assert.equal(calls, 0);
});

test("notification controls are hidden outside employee scope and escapes row values", () => {
  const state = stateFor({ notificationUnreadCount: 2, notificationsOpen: true,
    notifications: [{ ...notification, id: '<img src=x onerror=alert(1)>', entityId: "private-identity", createdAt: "2026-10-12T12:30:00.000Z" }] });
  const control = notificationControl(state);
  const panel = notificationsPanel(state);
  assert.match(control, /notification-toggle/u);
  assert.match(control, /notification-count/u);
  assert.match(control, />2<\/span>/u);
  assert.match(panel, /notification-open/u);
  assert.match(panel, /&lt;img src=x onerror=alert\(1\)&gt;/u);
  assert.doesNotMatch(panel, /private-identity/u);
  assert.doesNotMatch(notificationControl(stateFor({ presentationMode: true })), /notification-toggle/u);
  assert.equal(notificationsPanel(stateFor({ role: "hr", notificationsOpen: true })), "");
});
