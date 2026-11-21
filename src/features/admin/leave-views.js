import { t, matchesSearch } from "../../shared/i18n.js";
import { leaveDurationPolicy } from "../../shared/leave-rules.js";
import { h, button, dialogCloseButton, pageHeading, card } from "../../ui/components.js";

import { adminEditorActions, adminEditorDialog, adminNameFields, adminNameSummary } from "./management-views.js";
import { managementLabel as label } from "./management-labels.js";

const unavailableReasonKey = reason => ({
  LEAVE_TYPE_UNCONFIGURED: "leaveMaximumUnconfigured",
  LEAVE_TYPE_UNAVAILABLE: "leaveTypeUnavailable",
  LEAVE_TEMPLATE_UNAVAILABLE: "leaveTemplateUnavailable"
}[reason] || "leaveNotRequestable");

function fieldError(s, key) {
  return (s.leaveErrorFields || []).includes(key) ? 'aria-invalid="true"' : "";
}

export function leaveResults(s) {
  if (!s.leaveTypes.length) return `<div class="empty-state" role="status">${t(s.lang, "noLeaveTypes")}</div>`;
  const items = s.leaveTypes.filter(type =>
    (s.leaveStatusFilter === "all" || (type.active ? "active" : "retired") === s.leaveStatusFilter) &&
    matchesSearch(s.leaveSearch, ...Object.values(type.names)));
  if (!items.length) return `<div class="empty-state" role="status">${t(s.lang, "noMatchingLeaveTypes")}</div>`;
  return `<p class="filter-count" role="status">${t(s.lang, "resultCount").replace("{count}", items.length)}</p>
    <div class="table-wrap"><table><thead><tr>${["leaveTypes", "leaveDefaultDays", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${items.map(type => {
    const policy = leaveDurationPolicy(type);
    const days = policy.fixedDays ?? policy.maxDays;
    const requestable = type.requestable !== false && !type.unavailableReason && policy.configured;
    const duration = days === null ? t(s.lang, "leaveMaximumUnconfigured") :
      t(s.lang, policy.fixedDays !== null ? "leaveFixedDaysCount" : "leaveMaxDaysCount").replace("{count}", h(days));
    const unavailable = type.active && !requestable ? `<small class="leave-type-unavailable">${t(s.lang, unavailableReasonKey(type.unavailableReason))}</small>` : "";
    return `<tr id="leave-type-${h(type.id)}" tabindex="-1" data-leave-type-id="${h(type.id)}" data-updated="${s.leaveRevealTypeId === type.id ? "true" : "false"}">
      <td data-label="${t(s.lang, "leaveTypes")}">${h(type.names[s.lang] || type.names.fr)}${unavailable}</td>
      <td data-label="${t(s.lang, "leaveMaxDays")}">${duration}</td>
      <td data-label="${t(s.lang, "status")}"><span class="status-pill ${type.active ? "status--approved" : "status--cancelled"}">${t(s.lang, type.active ? "catalogActive" : "catalogRetiredStatus")}</span>${type.active && !requestable ? `<span class="status-pill status--pending">${t(s.lang, "leaveNotRequestable")}</span>` : ""}</td>
      <td data-label="${t(s.lang, "action")}">${type.active ? `${button(t(s.lang, "editLeaveType"), "edit-leave-type", "secondary", `${s.leaveBusy ? "disabled" : ""} data-id="${h(type.id)}"`)} <button type="button" class="text-button text-button--danger" data-action="delete-leave-type" data-id="${h(type.id)}" ${s.leaveBusy ? "disabled" : ""}>${t(s.lang, "deleteLeaveType")}</button>` : "—"}</td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
}

export function leaveTypes(s) {
  const heading = pageHeading(t(s.lang, "leaveTypes"), t(s.lang, "leaveIntro"),
    button(t(s.lang, "addLeaveType"), "show-leave-form", "primary", s.leaveLoading || s.leaveBusy ? "disabled" : ""));
  if (s.leaveLoading) return heading + card(`<p role="status">${t(s.lang, "checkingSession")}</p>`);
  const filters = `<div class="filters"><div class="field field--search"><label for="leave-search">${t(s.lang, "search")}</label><input class="filter-input" id="leave-search" type="search" value="${h(s.leaveSearch)}" placeholder="${t(s.lang, "leaveSearchHint")}"></div>
    <div class="field"><label for="leave-status">${t(s.lang, "status")}</label><select class="filter-input" id="leave-status">${["active", "retired", "all"].map(status => `<option value="${status}" ${s.leaveStatusFilter === status ? "selected" : ""}>${t(s.lang, status === "all" ? "catalogAllStatuses" : status === "active" ? "catalogActive" : "catalogRetiredStatus")}</option>`).join("")}</select></div></div>`;
  const list = card(`<div class="card-heading"><h2>${t(s.lang, "leaveTypes")}</h2>${button(t(s.lang, "reload"), "reload-leave-types", "secondary", s.leaveLoading || s.leaveBusy ? "disabled" : "")}</div>${filters}<div id="leave-results">${leaveResults(s)}</div>`);
  const draft = s.leaveDraft;
  const editing = !!draft.editTypeId;
  const selected = editing && s.leaveTypes.find(type => type.id === draft.editTypeId);
  const policy = leaveDurationPolicy(selected);
  const fixed = editing && policy.fixedDays !== null;
  const balanceGroupType = editing && selected?.balanceGroup ? s.leaveTypes.find(type => type.id === selected.balanceGroup) : null;
  const balanceGroup = editing && selected?.balanceGroup ? balanceGroupType?.names?.[s.lang] || balanceGroupType?.names?.fr || selected.balanceGroup : "";
  const { lang } = s;
  const disabled = s.leaveBusy ? "disabled" : "";
  const feedback = s.leaveError ? `<p class="form-error" role="alert">${t(lang, s.leaveError)}</p>` : "";
  const durationLabel = t(lang, fixed ? "leaveExactDays" : "leaveMaxDays");
  const duration = fixed ? policy.fixedDays : draft.defaultDays;
  const form = s.leaveFormOpen && !s.leaveConfirmAction ? adminEditorDialog(s, {
    id: "leave-form-title", title: t(lang, editing ? "editLeaveTypeTitle" : "addLeaveType"),
    close: "cancel-leave-form", busy: s.leaveBusy,
    content: `<form id="leave-form">
      ${adminNameFields(s, "leave", draft, s.leaveErrorFields, disabled)}
      <fieldset class="admin-editor-group"><legend>${h(label(lang, "leaveRules"))}</legend>
        <div class="field"><label for="leave-default-days">${durationLabel}</label><input id="leave-default-days" name="defaultDays" type="number" min="1" max="3650" step="1" value="${h(duration)}" required ${fixed ? 'readonly aria-describedby="leave-duration-help"' : ""} ${fieldError(s, editing ? "maxDays" : "defaultDays")} ${disabled}>${fixed ? `<small id="leave-duration-help" class="help-text">${t(lang, "leaveFixedDurationReadOnly")}</small>` : ""}</div>
        <label class="choice-option"><input name="requiresBalance" type="checkbox" ${draft.requiresBalance ? "checked" : ""} ${disabled}><span><strong>${t(lang, "leaveRequiresBalance")}</strong></span></label>
        ${balanceGroup ? `<p class="admin-leave-balance-group"><strong>${t(lang, "leaveBalanceGroup")}</strong> ? ${h(balanceGroup)}</p>` : ""}
      </fieldset>
      ${editing ? `<div class="field"><label for="leave-reason">${t(s.lang, "leaveEditReason")}</label><textarea id="leave-reason" name="reason" minlength="5" maxlength="500" required aria-describedby="leave-edit-reason-help" ${fieldError(s, "reason")} ${s.leaveBusy ? "disabled" : ""}>${h(draft.reason || "")}</textarea><small id="leave-edit-reason-help" class="help-text">${t(s.lang, "leaveEditReasonHelp")}</small></div>` : ""}
      ${feedback}
      ${adminEditorActions(`<button class="button button--primary" type="submit" ${disabled}>${h(label(lang, "reviewAction"))}</button>`,
        button(t(lang, "cancel"), "cancel-leave-form", "danger", disabled))}
    </form>`
  }) : "";
  const confirmType = s.leaveTypes.find(type => type.id === s.leaveConfirmTypeId);
  const name = confirmType?.names[lang] || confirmType?.names.fr;
  const edit = s.leaveConfirmAction === "edit";
  let confirmation = "";
  if (edit || s.leaveConfirmAction === "create") {
    confirmation = adminEditorDialog(s, { id: "leave-confirm-title",
      title: t(lang, edit ? "confirmLeaveEdit" : "confirmLeaveCreate"), close: "cancel-leave-confirm", busy: s.leaveBusy,
      content: `${adminNameSummary(lang, draft)}
        <dl class="detail-grid admin-editor-summary">
          <div><dt>${durationLabel}</dt><dd>${h(duration)}</dd></div>
          <div><dt>${t(lang, "leaveRequiresBalance")}</dt><dd>${h(label(lang, draft.requiresBalance ? "yes" : "no"))}</dd></div>
          ${balanceGroup ? `<div><dt>${t(lang, "leaveBalanceGroup")}</dt><dd>${h(balanceGroup)}</dd></div>` : ""}
        </dl>
        ${edit ? `<div class="admin-editor-reason"><strong>${t(lang, "leaveEditReason")}</strong><p>${h(draft.reason)}</p></div>` : ""}
        ${feedback}
        ${adminEditorActions(button(edit ? label(lang, "saveChanges") : t(lang, "confirmLeaveCreate"), "confirm-leave-action", "success", disabled),
          button(label(lang, "editDetails"), "cancel-leave-confirm", "secondary", `data-action-style ${disabled}`))}` });
  } else if (s.leaveConfirmAction === "retire" && name) {
    confirmation = `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--danger" role="dialog" aria-modal="true" aria-labelledby="leave-confirm-title" aria-describedby="leave-confirm-description">
      ${dialogCloseButton(s, "cancel-leave-confirm", s.leaveBusy)}
      <h2 id="leave-confirm-title">${t(lang, "confirmLeaveDelete")}</h2>
      <p id="leave-confirm-description">${t(lang, "confirmLeaveDeleteText").replace("{name}", h(name))}</p>
      ${feedback}
      <div class="button-row button-row--end">${button(t(lang, "cancel"), "cancel-leave-confirm", "secondary", disabled)}${button(t(lang, "confirmLeaveDelete"), "confirm-leave-action", "danger", disabled)}</div>
    </section></div>`;
  }
  const updatedNotice = s.leaveRevealTypeId ? `<span class="sr-only" role="status" aria-live="polite">${t(s.lang, "leaveUpdated")}</span>` : "";
  return heading + `<div class="layout-stack">${s.leaveError === "leaveUnavailable" ? `<p class="form-error" role="alert">${t(s.lang, "leaveUnavailable")}</p>` : ""}${list}${updatedNotice}</div>${form}${confirmation}`;
}
