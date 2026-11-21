import assert from "node:assert/strict";
import test from "node:test";
import { createNotificationsController } from "../../src/features/notifications/controller.js";
import { notificationControl, notificationsPanel } from "../../src/features/notifications/views.js";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "../../server/static.mjs";
import { withBrowser } from "../support/browser.mjs";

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

test("notifications use a bell, short messages, unread semantics and explicit details", () => {
  for (const lang of ["ar", "fr", "en"]) {
    const state = stateFor({ lang, notificationUnreadCount: 1, notificationsOpen: true, notifications: [notification] });
    const control = notificationControl(state);
    const panel = notificationsPanel(state);
    assert.match(control, /aria-expanded="true"/);
    assert.match(control, /aria-controls="notifications-panel"/);
    assert.match(control, /data-icon="bell"/);
    assert.match(panel, /notification-item--unread/);
    assert.match(panel, /aria-labelledby="notifications-title"/);
    assert.doesNotMatch(panel, /notifications-guidance/);
    assert.match(panel, /notification-open/);
  }
});

test("notification overlay preserves layout, supports keyboard dismissal and fits all languages on mobile", async () => {
  const serve = createStaticHandler(fileURLToPath(new URL("../../", import.meta.url)));
  let holdResponse = false;
  let finishResponse;
  const server = createServer((req, res) => {
    if (req.url === "/api/auth/session") { res.writeHead(401, { "Content-Type": "application/json" }); res.end(JSON.stringify({ csrfToken: "synthetic" })); return; }
    if (req.url === "/api/notifications") {
      res.writeHead(200, { "Content-Type": "application/json" });
      const finish = () => res.end(JSON.stringify({ notifications: [notification, { ...notification, id: 19, entityType: "LEAVE_REQUEST", readAt: notification.createdAt }], unreadCount: 1 }));
      if (holdResponse) finishResponse = finish;
      else finish();
      return;
    }
    void serve(req, res, new URL(req.url, "http://localhost").pathname);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await withBrowser(async ({ send, evaluate, waitFor, click }) => {
      await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
      await waitFor("document.querySelector('#login-form')!==null");
      await evaluate(`(async()=>{
        const {state}=await import('/src/app/state.js');
        const {presentationState}=await import('/src/presentation/state.js');
        const {render}=await import('/src/views.js');
        window.s=state;
        Object.assign(state,presentationState('employee','en'),{presentationMode:false});
        document.querySelector('#app').innerHTML=render(state);
        document.documentElement.lang='en';document.documentElement.dir='ltr';
      })()`);
      const trigger = '[data-action="notification-toggle"]';
      const close = '[data-action="notification-close"]';
      for (const lang of ["en", "fr", "ar"]) {
        await click(`[data-action="language"][data-lang="${lang}"]`);
        const before = await evaluate("document.querySelector('#main').getBoundingClientRect().top");
        await click(trigger);
        await waitFor("s.notificationsOpen && !s.notificationsLoading && document.querySelectorAll('.notification-item').length===2");
        assert.equal(await evaluate("document.querySelector('#main').getBoundingClientRect().top"), before);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('#notifications-panel')).position"), "fixed");
        assert.equal(await evaluate("document.activeElement.dataset.action"), "notification-close");
        assert.equal(await evaluate("document.querySelectorAll('.notification-item--unread').length"), 1);
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab" });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab" });
        assert.equal(await evaluate("document.activeElement.dataset.action"), "notification-open");
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
        assert.equal(await evaluate("!s.notificationsOpen && document.activeElement.dataset.action==='notification-toggle'"), true);
        await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
        await click(trigger);
        await waitFor("!s.notificationsLoading");
        assert.equal(await evaluate("(()=>{const r=document.querySelector('#notifications-panel').getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight})()"), true);
        await click(close);
        assert.equal(await evaluate("document.activeElement.dataset.action"), "notification-toggle");
        await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
        await click(trigger);
        await waitFor("!s.notificationsLoading");
        await evaluate("document.querySelector('#main').click()");
        assert.equal(await evaluate("s.notificationsOpen"), false);
      }
      holdResponse = true;
      await click(trigger);
      await waitFor("s.notificationsLoading");
      await click(close);
      assert.equal(await evaluate("document.activeElement.dataset.action"), "notification-toggle");
      finishResponse();
      await waitFor("!s.notificationsLoading");
      assert.equal(await evaluate("document.activeElement.dataset.action"), "notification-toggle");
      finishResponse = undefined;
      await click(trigger);
      await waitFor("s.notificationsLoading");
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", modifiers: 8 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", modifiers: 8 });
      const outsideHref = await evaluate("document.activeElement.getAttribute('href')");
      assert.ok(outsideHref);
      finishResponse();
      await waitFor("!s.notificationsLoading");
      assert.equal(await evaluate("document.activeElement.getAttribute('href')"), outsideHref);
      await click(close);
      holdResponse = false;
      await click(trigger);
      await waitFor("!s.notificationsLoading");
      const coordinates = await evaluate("(()=>{const r=document.querySelector('[data-action=language][data-lang=fr]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
      await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...coordinates });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...coordinates });
      assert.equal(await evaluate("s.lang==='fr' && !s.notificationsOpen"), true);
    });
  } finally { await new Promise(resolve => server.close(resolve)); }
});
