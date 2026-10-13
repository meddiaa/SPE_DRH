import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";

const validId = value => (typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/u.test(value)) ||
  (Number.isSafeInteger(value) && value > 0);
const validDate = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const entityTypes = new Set(["DOCUMENT_REQUEST", "LEAVE_REQUEST"]);

export function createNotificationsController({ state, draw, request = apiRequest }) {
  let version = 0;
  let sequence = 0;

  const canUse = () => !state.presentationMode && state.signedIn && state.role === "employee" &&
    hasPermission(state, "requests.view_own");
  const current = (requestVersion, epoch) => requestVersion === version && epoch === state.authEpoch && canUse();

  function reset() {
    version += 1;
    state.notifications = [];
    state.notificationUnreadCount = 0;
    state.notificationsLoading = false;
    state.notificationsError = "";
    state.notificationsOpen = false;
    state.notificationBusyId = null;
  }

  async function load() {
    if (!canUse() || state.notificationBusyId !== null) return false;
    const requestVersion = version;
    const requestSequence = ++sequence;
    const epoch = state.authEpoch;
    const owns = () => requestVersion === version && requestSequence === sequence && epoch === state.authEpoch && canUse();
    state.notificationsLoading = true;
    state.notificationsError = "";
    draw();
    try {
      const result = await request("/api/notifications");
      if (!owns()) return false;
      const body = result?.body;
      if (!result?.ok || !Array.isArray(body?.notifications) || !Number.isSafeInteger(body.unreadCount) || body.unreadCount < 0 ||
          body.notifications.some(item => !item || !validId(item.id) || !entityTypes.has(item.entityType) ||
            !validId(item.entityId) || !validDate(item.createdAt) || (item.readAt !== null && !validDate(item.readAt)))) {
        throw new Error("notifications unavailable");
      }
      state.notifications = body.notifications.map(({ id, entityType, entityId, createdAt, readAt }) =>
        ({ id, entityType, entityId, createdAt, readAt }));
      state.notificationUnreadCount = body.unreadCount;
      return true;
    } catch {
      if (owns()) state.notificationsError = "notificationsUnavailable";
      return false;
    } finally {
      if (owns()) {
        state.notificationsLoading = false;
        draw();
      }
    }
  }

  function open() {
    if (!canUse()) return false;
    state.notificationsOpen = true;
    draw();
    if (!state.notificationsLoading) void load();
    return true;
  }

  function close() {
    state.notificationsOpen = false;
    draw();
  }

  function toggle() {
    return state.notificationsOpen ? (close(), false) : open();
  }

  async function markRead(id) {
    if (!canUse() || !validId(id) || state.notificationsLoading || state.notificationBusyId !== null) return false;
    const notification = (state.notifications || []).find(item => String(item.id) === String(id));
    if (!notification) return false;
    if (notification.readAt) return true;

    const requestVersion = version;
    const epoch = state.authEpoch;
    state.notificationBusyId = id;
    draw();
    try {
      const result = await request(`/api/notifications/${encodeURIComponent(String(id))}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken || "" },
        body: "{}"
      });
      if (!current(requestVersion, epoch)) return false;
      if (!result?.ok) throw new Error("notification unavailable");
      const readAt = result.body?.notification?.readAt;
      notification.readAt = validDate(readAt) ? readAt : new Date().toISOString();
      state.notificationUnreadCount = Math.max(0, Number(state.notificationUnreadCount) - 1);
      return true;
    } catch {
      if (current(requestVersion, epoch)) state.notificationsError = "notificationsUnavailable";
      return false;
    } finally {
      if (current(requestVersion, epoch) && String(state.notificationBusyId) === String(id)) {
        state.notificationBusyId = null;
        draw();
      }
    }
  }

  return { load, open, close, toggle, markRead, reset, canUse };
}
