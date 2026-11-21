// Position a non-modal inbox without changing document flow or trapping keyboard users.
export function createNotificationPanel({ root, state, close }) {
  let wasOpen = false;
  let focusedAction = null;
  let focusedId;
  let scrollTop = 0;
  let triggerFocused = false;
  let outsideFocus = null;

  function capture() {
    const panel = root.querySelector("#notifications-panel");
    const active = globalThis.document?.activeElement;
    triggerFocused = active?.dataset?.action === "notification-toggle";
    outsideFocus = null;
    if (wasOpen && !panel?.contains?.(active) && root.contains?.(active)) {
      outsideFocus = { id: active.id, action: active.dataset?.action,
        data: { ...active.dataset }, href: active.getAttribute?.("href") };
    }
    focusedAction = panel?.contains?.(active) ? active?.dataset?.action : null;
    focusedId = focusedAction ? active.dataset.id : undefined;
    scrollTop = panel?.querySelector?.(".notifications-panel__body")?.scrollTop || 0;
  }

  function position() {
    const panel = root.querySelector("#notifications-panel");
    const trigger = root.querySelector('[data-action="notification-toggle"]');
    if (!state.notificationsOpen || !panel?.getBoundingClientRect || !trigger?.getBoundingClientRect) return;
    const width = globalThis.innerWidth;
    const height = globalThis.innerHeight;
    const anchor = trigger.getBoundingClientRect();
    const size = Math.min(420, width - 24);
    const left = Math.max(12, Math.min(width - size - 12, state.lang === "ar" ? anchor.left : anchor.right - size));
    const top = Math.max(12, Math.min(anchor.bottom + 8, height - 160));
    Object.assign(panel.style, { width: `${size}px`, left: `${left}px`, top: `${top}px`, maxHeight: `${height - top - 12}px` });
  }

  function sync() {
    position();
    const panel = root.querySelector("#notifications-panel");
    if (state.notificationsOpen && panel?.querySelector) {
      const body = panel.querySelector(".notifications-panel__body");
      if (body) body.scrollTop = scrollTop;
      if (!wasOpen) panel.querySelector('[data-action="notification-close"]')?.focus({ preventScroll: true });
      else if (focusedAction) {
        const controls = [...(panel.querySelectorAll?.("[data-action]") || [])];
        const control = controls.find(item => item.dataset.action === focusedAction && item.dataset.id === focusedId);
        (control && !control.disabled ? control : panel.querySelector('[data-action="notification-close"]'))?.focus({ preventScroll: true });
      } else if (outsideFocus) {
        const target = outsideFocus.id ? globalThis.document.getElementById(outsideFocus.id) :
          [...root.querySelectorAll("[data-action], a[href]")].find(item => outsideFocus.action
            ? item.dataset.action === outsideFocus.action && Object.entries(outsideFocus.data).every(([key, value]) => item.dataset[key] === value)
            : outsideFocus.href && item.getAttribute("href") === outsideFocus.href);
        target?.focus({ preventScroll: true });
      }
    } else if (wasOpen || triggerFocused) root.querySelector('[data-action="notification-toggle"]')?.focus({ preventScroll: true });
    wasOpen = !!state.notificationsOpen;
  }

  function outside(event) {
    if (!state.notificationsOpen || event.target.closest?.('#notifications-panel, [data-action="notification-toggle"]')) return;
    close();
  }

  return { capture, sync, position, outside };
}
