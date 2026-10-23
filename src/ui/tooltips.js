import { t } from "../shared/i18n.js";
import { icon } from "./icons.js";

// Enhance only optional guidance. Status, errors, warnings and interactive content stay visible.
const optionalGuidance = '[data-help-tip], .help-text:not([role]), .section-note:not([role]), .status-guidance, .page-heading p';
const interactive = "a, button, input, select, textarea, summary";
const fieldTips = {
  nin: "tipNin", socialSecurityNumber: "tipNss", phone: "tipPhone", phoneNumber: "tipPhone",
  firstNameAr: "tipArabicName", familyNameAr: "tipArabicName",
  firstNameLatin: "tipLatinName", familyNameLatin: "tipLatinName",
  birthWilaya: "tipBirthLocation", birthDaira: "tipBirthLocation", birthCommune: "tipBirthLocation",
  internalCode: "tipAutomaticIdentifier",
  templateBody: "tipDocumentText", confirmPassword: "tipConfirmPassword"
};

export function createTooltips({ root }) {
  const doc = root?.ownerDocument, win = doc?.defaultView;
  // Older browsers retain the original inline help rather than losing information.
  if (!win?.HTMLElement?.prototype.showPopover) return { sync() {}, dispose() {} };
  let lang = "ar", serial = 0, active = null, hideTimer, disposed = false;
  const bindings = [];
  const on = (target, name, listener, options) => {
    target.addEventListener(name, listener, options);
    bindings.push(() => target.removeEventListener(name, listener, options));
  };
  const clearTimer = () => { win.clearTimeout(hideTimer); hideTimer = undefined; };
  function close() {
    clearTimer();
    if (active?.tip.matches(":popover-open")) active.tip.hidePopover();
    active = null;
  }
  function position(tip, trigger) {
    const anchor = trigger.getBoundingClientRect(), box = tip.getBoundingClientRect();
    const width = doc.documentElement.clientWidth, height = win.innerHeight;
    const left = Math.max(12, Math.min(anchor.left + anchor.width / 2 - box.width / 2, width - box.width - 12));
    const below = anchor.bottom + 8;
    const top = below + box.height <= height - 12 ? below : Math.max(12, anchor.top - box.height - 8);
    tip.style.left = `${left}px`; tip.style.top = `${top}px`;
  }
  function open(trigger, pinned = false) {
    clearTimer();
    if (active?.trigger === trigger) { active.pinned ||= pinned; return; }
    close();
    const tip = trigger.parentElement.querySelector('[role="tooltip"]');
    if (!tip?.isConnected) return;
    active = { trigger, tip, pinned };
    tip.showPopover(); position(tip, trigger);
  }
  function enhance(note, field = null) {
    if (!note.textContent.trim() || note.closest(".help-tip") || note.matches('[data-help-essential], [role="alert"], [role="status"], [role="note"]') ||
        note.querySelector(`${interactive}, .status-pill, [role="alert"], [role="status"], [data-help-essential]`)) return;
    const wrapper = doc.createElement("span"); wrapper.className = "help-tip";
    const trigger = doc.createElement("button"); trigger.type = "button"; trigger.className = "help-tip__trigger";
    trigger.setAttribute("aria-label", t(lang, "showTip"));
    trigger.innerHTML = icon("info"); // Trusted local icon; guidance is never parsed as HTML.
    if (!note.id) { do { note.id = `ui-help-${++serial}`; } while (doc.getElementById(note.id) && doc.getElementById(note.id) !== note); }
    trigger.setAttribute("aria-describedby", note.id);
    note.replaceWith(wrapper); wrapper.append(trigger, note);
    note.classList.add("help-tip__content"); note.setAttribute("role", "tooltip"); note.setAttribute("popover", "manual");
    // Keep an existing description id stable; put field help beside its label.
    const label = field?.querySelector("label");
    if (label) {
      let row = label.closest(".field__label-row");
      if (!row) { row = doc.createElement("span"); row.className = "field__label-row"; label.replaceWith(row); row.append(label); }
      row.append(wrapper);
      const control = field.querySelector("input, select, textarea");
      if (control) control.setAttribute("aria-describedby", [...new Set([...(control.getAttribute("aria-describedby") || "").split(/\s+/u).filter(Boolean), note.id])].join(" "));
    } else {
      const heading = wrapper.closest(".page-heading")?.querySelector("h1");
      if (heading) {
        let row = heading.closest(".page-heading__title");
        if (!row) { row = doc.createElement("div"); row.className = "page-heading__title"; heading.replaceWith(row); row.append(heading); }
        row.append(wrapper);
      }
    }
  }
  function sync(language = lang) {
    if (disposed) return;
    const changedLanguage = lang !== language;
    lang = ["ar", "fr", "en"].includes(language) ? language : "ar";
    if (active && (!active.trigger.isConnected || changedLanguage)) close();
    for (const note of root.querySelectorAll('.help-tip__content[role="status"], .help-tip__content[role="alert"], .help-tip__content[data-help-essential]')) {
      const wrapper = note.closest(".help-tip"), field = wrapper?.closest(".field");
      if (!wrapper) continue;
      if (active?.tip === note) close();
      note.removeAttribute("popover"); note.classList.remove("help-tip__content");
      if (note.getAttribute("role") === "tooltip") note.removeAttribute("role");
      if (field) field.append(note); else wrapper.before(note);
      wrapper.remove();
    }
    for (const note of root.querySelectorAll(optionalGuidance)) enhance(note, note.closest(".field"));
    for (const field of root.querySelectorAll(".field")) {
      const control = field.querySelector("input, select, textarea"), label = field.querySelector("label");
      if (!control || !label || field.querySelector('.help-tip, [data-help-essential], .help-text[role="status"], .help-text[role="alert"]')) continue;
      const key = fieldTips[control.name] || (/NameAr$/u.test(control.name) ? "tipArabicName" : /NameLatin$/u.test(control.name) ? "tipLatinName" : control.type === "date" ? "tipRecordedDate" :
        control.type === "search" ? "tipSearch" : control.readOnly ? "tipCalculated" :
        control.autocomplete === "new-password" && control.name === "password" ? "tipNewPassword" : "");
      if (!key) continue;
      const note = doc.createElement("span");
      note.dataset.generatedHelp = key;
      note.textContent = t(lang, key).replace("{minimum}", String(control.minLength));
      label.after(note); enhance(note, field);
    }
    for (const trigger of root.querySelectorAll(".help-tip__trigger")) {
      const context = trigger.closest(".field")?.querySelector("label")?.textContent.trim() ||
        trigger.closest(".page-heading")?.querySelector("h1")?.textContent.trim();
      trigger.setAttribute("aria-label", `${t(lang, "showTip")}${context ? `: ${context}` : ""}`);
    }
    for (const note of root.querySelectorAll("[data-generated-help]")) {
      const control = note.closest(".field")?.querySelector("input, select, textarea");
      const text = t(lang, note.dataset.generatedHelp).replace("{minimum}", String(control?.minLength));
      if (note.textContent !== text) note.textContent = text;
    }
  }
  const triggerFor = target => target?.closest?.(".help-tip__trigger");
  on(root, "pointerover", event => {
    const wrapper = event.target.closest?.(".help-tip");
    if (!wrapper || event.pointerType === "touch") return;
    clearTimer(); open(wrapper.querySelector(".help-tip__trigger"));
  });
  on(root, "pointerout", event => {
    if (!active || active.pinned || active.trigger === doc.activeElement || active.trigger.parentElement.contains(event.relatedTarget)) return;
    clearTimer(); hideTimer = win.setTimeout(close, 120);
  });
  on(root, "focusin", event => {
    const trigger = triggerFor(event.target);
    if (trigger?.matches(":focus-visible")) open(trigger);
  });
  on(root, "focusout", event => {
    if (active?.trigger === event.target && !active.trigger.parentElement.contains(event.relatedTarget)) close();
  });
  on(root, "click", event => {
    const trigger = triggerFor(event.target);
    if (trigger) { event.preventDefault(); active?.trigger === trigger && active.pinned ? close() : open(trigger, true); }
    else if (active && !active.trigger.parentElement.contains(event.target)) close();
  });
  on(doc, "keydown", event => {
    if (event.key === "Escape" && active) { close(); event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  on(doc, "pointerdown", event => { if (active && !active.trigger.parentElement.contains(event.target)) close(); }, true);
  on(win, "scroll", event => { if (active && !active.tip.contains(event.target)) close(); }, true);
  on(win, "resize", close);
  const observer = new win.MutationObserver(() => sync());
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["role", "data-help-essential"] });
  return {
    sync,
    dispose() { close(); disposed = true; observer.disconnect(); bindings.splice(0).forEach(remove => remove()); }
  };
}
