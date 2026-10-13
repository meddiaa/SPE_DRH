import { t, matchesSearch } from "../../shared/i18n.js";
import { h, button, dialogCloseButton, pageHeading, card } from "../../ui/components.js";

export function leaveResults(s) {
  if (!s.leaveTypes.length) return `<div class="empty-state" role="status">${t(s.lang, "noLeaveTypes")}</div>`;
  const items = s.leaveTypes.filter(type =>
    (s.leaveStatusFilter === "all" || (type.active ? "active" : "retired") === s.leaveStatusFilter) &&
    matchesSearch(s.leaveSearch, ...Object.values(type.names)));
  if (!items.length) return `<div class="empty-state" role="status">${t(s.lang, "noMatchingLeaveTypes")}</div>`;
  return `<p class="filter-count" role="status">${t(s.lang, "resultCount").replace("{count}", items.length)}</p>
    <div class="table-wrap"><table><thead><tr>${["leaveTypes", "leaveDefaultDays", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${items.map(type => `<tr>
      <td data-label="${t(s.lang, "leaveTypes")}">${h(type.names[s.lang] || type.names.fr)}</td>
      <td data-label="${t(s.lang, "leaveDefaultDays")}">${type.defaultDays == null ? t(s.lang, "leaveVariableDuration") : t(s.lang, "leaveDaysCount").replace("{count}", h(type.defaultDays))}</td>
      <td data-label="${t(s.lang, "status")}"><span class="status-pill ${type.active ? "status--approved" : "status--cancelled"}">${t(s.lang, type.active ? "catalogActive" : "catalogRetiredStatus")}</span></td>
      <td data-label="${t(s.lang, "action")}">${type.active ? `<button type="button" class="text-button text-button--danger" data-action="delete-leave-type" data-id="${h(type.id)}">${t(s.lang, "deleteLeaveType")}</button>` : "—"}</td>
    </tr>`).join("")}</tbody></table></div>`;
}

export function leaveTypes(s) {
  const heading = pageHeading(t(s.lang, "leaveTypes"), t(s.lang, "leaveIntro"),
    button(t(s.lang, "addLeaveType"), "show-leave-form", "primary", s.leaveLoading ? "disabled" : ""));
  if (s.leaveLoading) return heading + card(`<p role="status">${t(s.lang, "checkingSession")}</p>`);
  const filters = `<div class="filters"><div class="field field--search"><label for="leave-search">${t(s.lang, "search")}</label><input class="filter-input" id="leave-search" type="search" value="${h(s.leaveSearch)}" placeholder="${t(s.lang, "leaveSearchHint")}"></div>
    <div class="field"><label for="leave-status">${t(s.lang, "status")}</label><select class="filter-input" id="leave-status">${["active", "retired", "all"].map(status => `<option value="${status}" ${s.leaveStatusFilter === status ? "selected" : ""}>${t(s.lang, status === "all" ? "catalogAllStatuses" : status === "active" ? "catalogActive" : "catalogRetiredStatus")}</option>`).join("")}</select></div></div>`;
  const list = card(`<div class="card-heading"><h2>${t(s.lang, "leaveTypes")}</h2>${button(t(s.lang, "reload"), "reload-leave-types", "secondary")}</div>${filters}<div id="leave-results">${leaveResults(s)}</div>`);
  const draft = s.leaveDraft;
  const form = s.leaveFormOpen && !s.leaveConfirmAction ? `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form" role="dialog" aria-modal="true" aria-labelledby="leave-form-title">${dialogCloseButton(s, "cancel-leave-form", s.leaveBusy)}<h2 id="leave-form-title">${t(s.lang, "addLeaveType")}</h2>
    <form id="leave-form"><div class="form-grid">${[["nameFr", "catalogNameFr"], ["nameEn", "catalogNameEn"], ["nameAr", "catalogNameAr"]].map(([name, label]) => `<div class="field"><label for="leave-${name}">${t(s.lang, label)}</label><input id="leave-${name}" name="${name}" value="${h(draft[name])}" minlength="3" maxlength="120" required></div>`).join("")}</div>
      <div class="field"><label for="leave-default-days">${t(s.lang, "leaveDefaultDays")}</label><input id="leave-default-days" name="defaultDays" type="number" min="1" max="3650" step="1" value="${h(draft.defaultDays)}" required></div>
      <label class="choice-option"><input name="requiresBalance" type="checkbox" ${draft.requiresBalance ? "checked" : ""}><span><strong>${t(s.lang, "leaveRequiresBalance")}</strong></span></label>
      <p class="section-note">${t(s.lang, "leavePeriodHint")}</p>
      ${s.leaveError ? `<p class="form-error" role="alert">${t(s.lang, s.leaveError)}</p>` : ""}
      <div class="button-row"><button class="button button--primary" type="submit" ${s.leaveBusy ? "disabled" : ""}>${t(s.lang, "addLeaveType")}</button>${button(t(s.lang, "cancel"), "cancel-leave-form", "secondary")}</div>
    </form></section></div>` : "";
  const selected = s.leaveTypes.find(type => type.id === s.leaveConfirmTypeId);
  const name = s.leaveConfirmAction === "create" ? draft.nameFr : selected?.names[s.lang] || selected?.names.fr;
  const messageKey = s.leaveConfirmAction === "create" ? "confirmLeaveCreateText" : "confirmLeaveDeleteText";
  const confirmation = s.leaveConfirmAction && name ? `<div class="modal-backdrop"><section class="confirm-dialog ${s.leaveConfirmAction === "retire" ? "confirm-dialog--danger" : ""}" role="dialog" aria-modal="true" aria-labelledby="leave-confirm-title" aria-describedby="leave-confirm-description">
    ${dialogCloseButton(s, "cancel-leave-confirm", s.leaveBusy)}
    <h2 id="leave-confirm-title">${t(s.lang, s.leaveConfirmAction === "create" ? "confirmLeaveCreate" : "confirmLeaveDelete")}</h2>
    <p id="leave-confirm-description">${t(s.lang, messageKey).replace("{name}", h(name)).replace("{days}", h(draft.defaultDays))}</p>
    <div class="button-row button-row--end">${button(t(s.lang, "cancel"), "cancel-leave-confirm", "secondary", s.leaveBusy ? "disabled" : "")}${button(t(s.lang, s.leaveConfirmAction === "create" ? "confirmLeaveCreate" : "confirmLeaveDelete"), "confirm-leave-action", s.leaveConfirmAction === "create" ? "primary" : "danger", s.leaveBusy ? "disabled" : "")}</div>
  </section></div>` : "";
  return heading + `<div class="layout-stack">${s.leaveError === "leaveUnavailable" ? `<p class="form-error" role="alert">${t(s.lang, "leaveUnavailable")}</p>` : ""}${list}</div>${form}${confirmation}`;
}
