import { t } from "../../shared/i18n.js";
import { hasPermission } from "../../app/access.js";
import { button, format, h } from "../../ui/components.js";
import { icon } from "../../ui/icons.js";

const visibleToEmployee = s => !s.presentationMode && s.signedIn && s.role === "employee" && hasPermission(s, "requests.view_own");

export function notificationControl(s) {
  if (!visibleToEmployee(s)) return "";
  const count = Math.max(0, Number(s.notificationUnreadCount) || 0);
  const accessible = t(s.lang, "unreadNotifications").replace("{count}", String(count));
  return `<button type="button" class="notification-control" data-action="notification-toggle" aria-label="${h(accessible)}" aria-expanded="${s.notificationsOpen ? "true" : "false"}" aria-controls="notifications-panel" title="${h(t(s.lang, "notifications"))}">
    <span class="notification-bell" data-icon="bell">${icon("bell")}</span>${count ? `<span class="notification-count" aria-hidden="true">${count > 99 ? "99+" : count}</span>` : ""}
  </button>`;
}

export function notificationsPanel(s) {
  if (!visibleToEmployee(s) || !s.notificationsOpen) return "";
  const rows = (s.notifications || []).map(item => {
    const action = button(t(s.lang, "notificationOpen"), "notification-open", "secondary",
      `data-id="${h(item.id)}" data-entity-type="${h(item.entityType)}" ${s.notificationsLoading || s.notificationBusyId !== null ? "disabled" : ""}`);
    return `<li class="notification-item${item.readAt ? "" : " notification-item--unread"}"><div class="notification-item__copy"><strong>${!item.readAt ? `<span class="screen-reader-only">${h(t(s.lang, "notificationUnread"))} · </span>` : ""}${h(t(s.lang, item.entityType === "LEAVE_REQUEST" ? "notificationLeaveReady" : "notificationPaperReady"))}</strong><time datetime="${h(item.createdAt)}">${h(format(s, item.createdAt))}</time>${action}</div></li>`;
  }).join("");
  const content = s.notificationsLoading && !s.notifications?.length
    ? `<p role="status">${h(t(s.lang, "checkingSession"))}</p>`
    : s.notificationsError
      ? `<p class="form-error" role="alert">${h(t(s.lang, s.notificationsError))}</p>`
      : rows
        ? `<ul class="notification-list" role="list">${rows}</ul>`
        : `<p class="empty-state" role="status">${h(t(s.lang, "notificationsEmpty"))}</p>`;
  return `<section id="notifications-panel" class="notifications-panel" aria-labelledby="notifications-title" aria-busy="${s.notificationsLoading}">
    <div class="notifications-panel__heading"><h2 id="notifications-title">${h(t(s.lang, "notifications"))}</h2>${button(t(s.lang, "close"), "notification-close", "danger")}</div>
    <div class="notifications-panel__body">${content}</div>
  </section>`;
}
