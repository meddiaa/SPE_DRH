import { canPage, hasPermission } from "../../app/access.js";
import { t, dateText } from "../../shared/i18n.js";
import {
  supplementFields,
  supplementReferenceList, supplementReferenceOptions
} from "../../shared/career-supplements.js";
import { algeriaToday } from "../../shared/career-dates.js";
import { careerEmployeeChoiceCards, careerEmployeeIdentity, careerRecordLinks } from "./career-record-components.js";
import { careerSupplementPages, careerSupplementReferencePages } from "./career-supplement-api.js";
import { emptyCareerSupplements } from "./career-supplement-controller.js";
import { button, card, dialogCloseButton, h, pageHeading } from "../../ui/components.js";

const kindForState = state => careerSupplementPages[state.page] || "";

function activeReference(data, entry = null) {
  const source = data?.references;
  const version = Number(entry?.referenceVersionId ?? entry?.referenceVersion ?? 0);
  return (version && Array.isArray(source?.snapshots)
    ? source.snapshots.find(item => Number(item.id ?? item.versionId) === version)
    : null) ?? source?.active ?? source;
}

function fieldOptions(state, data, kind, field, entry = null) {
  const references = activeReference(data, entry);
  return supplementReferenceOptions(kind, field.name, references);
}

function valueText(state, data, kind, field, value, entry = null) {
  if (value === undefined || value === null || value === "") return "—";
  if (field.type === "select") {
    const option = fieldOptions(state, data, kind, field, entry).find(item => item.value === String(value));
    return option?.label?.[state.lang] ?? option?.label?.fr ?? option?.sourceValue ?? String(value);
  }
  if (field.type === "date" && /^\d{4}-\d{2}-\d{2}$/u.test(String(value))) {
    try { return dateText(state.lang, value); } catch { return String(value); }
  }
  return String(value);
}

function fieldError(state, code) {
  const key = ({
    FUTURE_DATE: "careerSupplementFutureDate",
    INVALID_DATE: "careerSupplementInvalidDate",
    REQUIRED: "careerSupplementRequired",
    BEFORE_BIRTH: "careerSupplementBeforeBirth",
    BEFORE_START: "careerSupplementBeforeStart",
    REFERENCE_UNAVAILABLE: "careerSupplementReferencesUnavailable",
    REFERENCE_NOT_FOUND: "careerSupplementReferenceNotFound",
    INVALID_VALUE: "careerSupplementFieldInvalid",
    invalid: "careerSupplementCorrectionReasonInvalid",
    required: "careerSupplementCorrectionReasonRequired"
  })[code] || "careerSupplementFieldInvalid";
  return t(state.lang, key);
}

function editableField(state, data, kind, field, entry) {
  const value = String(data.draft?.[field.name] ?? "");
  const id = `career-supplement-${field.name}`;
  const error = data.errors?.[field.name];
  const attributes = `id="${id}" name="${h(field.name)}"${field.required ? ' required aria-required="true"' : ""}${error ? ` aria-invalid="true" aria-describedby="${id}-error"` : ""}`;
  let control;
  if (field.type === "select") {
    const options = fieldOptions(state, data, kind, field, entry);
    control = `<select ${attributes}${options.length ? "" : " disabled"}><option value=""${value ? " disabled" : ""}>${h(t(state.lang, "careerSupplementSelect"))}</option>${value && !options.some(option => option.value === value) ? `<option value="${h(value)}" selected>${h(value)}</option>` : ""}${options.map(option => `<option value="${h(option.value)}"${option.value === value ? " selected" : ""}>${h(option.label?.[state.lang] ?? option.label?.fr ?? option.sourceValue ?? option.value)}</option>`).join("")}</select>${!options.length ? `<p class="help-text" role="status">${h(t(state.lang, "careerSupplementReferencesUnavailable"))}</p>` : ""}`;
  } else if (field.type === "textarea") {
    control = `<textarea ${attributes} maxlength="${Number(field.maxLength) || 180}">${h(value)}</textarea>`;
  } else {
    const dateAttributes = field.type === "date" ? ` max="${algeriaToday()}"${data.employee?.birthDate ? ` min="${h(data.employee.birthDate)}"` : ""}` : "";
    control = `<input ${attributes} type="${field.type === "date" ? "date" : "text"}" value="${h(value)}" maxlength="${Number(field.maxLength) || 180}"${dateAttributes}>`;
  }
  return `<div class="field"><label for="${id}">${h(field.label?.[state.lang] ?? field.label?.fr ?? field.name)}${field.required ? ' <span aria-hidden="true">*</span>' : ""}</label>${control}${error ? `<p class="field-error" id="${id}-error">${h(fieldError(state, error))}</p>` : ""}</div>`;
}

function fieldSummary(state, data, kind, field, entry = null) {
  return `<div><dt>${h(field.label?.[state.lang] ?? field.label?.fr ?? field.name)}</dt><dd><bdi${field.type === "date" ? ' dir="ltr"' : ""}>${h(valueText(state, data, kind, field, data.draft?.[field.name], entry))}</bdi></dd></div>`;
}

function employeePager(state, data) {
  const last = Math.ceil(data.employeeTotal / data.employeePageSize);
  if (last <= 1) return "";
  return `<div class="pagination" aria-label="${h(t(state.lang, "employeePagination"))}">${data.employeePage > 1 ? button(t(state.lang, "previousPage"), "career-supplement-page", "secondary", `data-page="${data.employeePage - 1}"`) : ""}<span>${h(t(state.lang, "employeePageNumber").replace("{page}", String(data.employeePage)))}</span>${data.employeePage < last ? button(t(state.lang, "nextPage"), "career-supplement-page", "primary", `data-page="${data.employeePage + 1}"`) : ""}</div>`;
}

function entryPager(state, data) {
  const last = Math.ceil(data.total / data.pageSize);
  if (last <= 1) return "";
  return `<div class="pagination" aria-label="${h(t(state.lang, "careerSupplementPages"))}">${data.page > 1 ? button(t(state.lang, "previousPage"), "career-supplement-page", "secondary", `data-page="${data.page - 1}"`) : ""}<span>${h(t(state.lang, "employeePageNumber").replace("{page}", String(data.page)))}</span>${data.page < last ? button(t(state.lang, "nextPage"), "career-supplement-page", "primary", `data-page="${data.page + 1}"`) : ""}</div>`;
}

function employeeChoices(state, data) {
  const busy = data.loading;
  const rows = careerEmployeeChoiceCards(state, data.employees, {
    action: "career-supplement-choose", busy, selectedId: data.selectingEmployeeId
  });
  return `<p class="help-text">${h(t(state.lang, "careerSupplementChooseHint"))}</p><form id="career-supplement-search" class="filter-bar"><div class="field"><label for="career-supplement-search-input">${h(t(state.lang, "search"))}</label><input id="career-supplement-search-input" name="search" type="search" maxlength="100" autocomplete="off" value="${h(data.search)}"></div><button type="submit" class="button button--primary"${busy ? " disabled" : ""}>${h(t(state.lang, "search"))}</button></form>${data.error ? `<p class="form-error" role="alert">${h(t(state.lang, data.error))}</p>${button(t(state.lang, "retry"), "career-supplement-retry", "secondary")}` : ""}${busy ? `<p role="status">${h(t(state.lang, "employeeDossierLoading"))}</p>` : data.employees.length ? `${rows}${employeePager(state, data)}` : `<p class="empty-state" role="status">${h(t(state.lang, "careerSupplementNoEmployees"))}</p>`}`;
}

function entryTable(state, data, kind) {
  const fields = supplementFields(kind);
  if (!data.entries.length) return `<p class="empty-state" role="status">${h(t(state.lang, "careerSupplementEmpty"))}</p>`;
  const rows = data.entries.map(entry => `<tr>${fields.map(field => `<td data-field="${h(field.name)}" data-label="${h(field.label?.[state.lang] ?? field.label?.fr ?? field.name)}"><bdi${field.type === "date" ? ' dir="ltr"' : ""}>${h(valueText(state, data, kind, field, entry.data?.[field.name], entry))}</bdi></td>`).join("")}<td class="table-actions" data-label="${h(t(state.lang, "action"))}">${button(t(state.lang, "careerSupplementView"), "career-supplement-view", "secondary", `data-id="${h(entry.id)}"`)}</td></tr>`).join("");
  return `<div class="table-wrap career-register-scroll"><table class="career-register-table"><thead><tr>${fields.map(field => `<th scope="col">${h(field.label?.[state.lang] ?? field.label?.fr ?? field.name)}</th>`).join("")}<th scope="col">${h(t(state.lang, "action"))}</th></tr></thead><tbody>${rows}</tbody></table></div>${entryPager(state, data)}`;
}

function entries(state, data, kind) {
  return `${careerRecordLinks(state, { employeeId: data.employee.id, employee: data.employee })}<div class="career-history-toolbar"><h2 class="section-title">${h(t(state.lang, "careerSupplementEntries"))}</h2><div class="button-row">${button(t(state.lang, "careerSupplementChooseOther"), "career-supplement-back", "secondary", data.loading || data.busy ? "disabled" : "")}${button(t(state.lang, "careerSupplementNew"), "career-supplement-new", "primary", data.loading || data.busy || data.referenceError ? "disabled" : "")}</div></div>${data.saved ? `<p class="notice" role="status">${h(t(state.lang, "careerSupplementSaved"))}</p>` : ""}${data.error ? `<p class="form-error" role="alert">${h(t(state.lang, data.error))}</p>${button(t(state.lang, "retry"), "career-supplement-retry", "secondary")}` : ""}${data.referenceError ? `<p class="notice" role="alert">${h(t(state.lang, data.referenceError))}</p>` : ""}${data.loading ? `<p role="status">${h(t(state.lang, "careerSupplementLoading"))}</p>` : entryTable(state, data, kind)}`;
}

function referenceList(state, data) {
  const options = supplementReferenceList("termination-reasons", activeReference(data));
  const rows = options.map((option, index) => `<tr><td>${index + 1}</td><td>${h(option.label?.[state.lang] ?? option.label?.fr ?? option.sourceValue)}</td></tr>`).join("");
  const content = `${data.referenceError ? `<p class="form-error" role="alert">${h(t(state.lang, data.referenceError))}</p>${button(t(state.lang, "retry"), "career-supplement-retry", "secondary")}` : ""}${data.referenceLoading ? `<p role="status">${h(t(state.lang, "careerSupplementReferencesLoading"))}</p>` : options.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">${h(t(state.lang, "careerSupplementNumber"))}</th><th scope="col">${h(t(state.lang, "careerTerminationReasons"))}</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="empty-state" role="status">${h(t(state.lang, "careerSupplementReferencesUnavailable"))}</p>`}`;
  return `${pageHeading(t(state.lang, "careerTerminationReasons"), t(state.lang, "careerSupplementReferenceIntro"))}${card(content)}`;
}

function employeePage(state, data, kind) {
  return `${pageHeading(t(state.lang, state.page), t(state.lang, "careerSupplementIntro"))}${card(data.employee ? entries(state, data, kind) : employeeChoices(state, data), "civil-status-card")}`;
}

function entryIdentity(data) {
  return data.entries.find(entry => String(entry.id) === String(data.entryId)) ?? null;
}

export function careerSupplementDialog(state) {
  const kind = kindForState(state);
  const data = state.careerSupplements;
  if (!kind || !data?.modal || !canPage(state, state.page) || state.presentationMode) return "";
  const entry = entryIdentity(data);
  if (data.actionConfirmation) {
    const editing = data.actionConfirmation === "edit";
    return `<div class="modal-backdrop"><section class="confirm-dialog career-supplement-dialog" role="dialog" aria-modal="true" aria-labelledby="career-supplement-action-title">${dialogCloseButton(state, "career-supplement-close", data.busy)}<h2 id="career-supplement-action-title">${h(t(state.lang, editing ? "careerSupplementEditConfirmTitle" : "careerSupplementDiscardTitle"))}</h2><p>${h(t(state.lang, editing ? "careerSupplementEditConfirmText" : "careerSupplementDiscardText"))}</p><div class="button-row">${button(t(state.lang, "careerSupplementConfirm"), "career-supplement-action-confirm", "success", data.busy ? "disabled" : "")}${button(t(state.lang, "cancel"), "career-supplement-close", "danger", data.busy ? "disabled" : "")}</div></section></div>`;
  }
  const readOnly = data.modal === "view" || data.confirm;
  const body = readOnly
    ? `<dl class="detail-grid">${supplementFields(kind).map(field => fieldSummary(state, data, kind, field, entry)).join("")}${data.confirm && entry ? `<div><dt>${h(t(state.lang, "careerSupplementCorrectionReason"))}</dt><dd>${h(data.reason)}</dd></div>` : ""}</dl>`
    : `<div class="form-grid">${supplementFields(kind).map(field => editableField(state, data, kind, field, entry)).join("")}</div>${entry ? `<div class="field"><label for="career-supplement-correction-reason">${h(t(state.lang, "careerSupplementCorrectionReason"))} <span aria-hidden="true">*</span></label><textarea id="career-supplement-correction-reason" name="correctionReason" minlength="5" maxlength="500" required aria-required="true"${data.errors.correctionReason ? ' aria-invalid="true" aria-describedby="career-supplement-correction-reason-error"' : ""}>${h(data.reason)}</textarea>${data.errors.correctionReason ? `<p class="field-error" id="career-supplement-correction-reason-error">${h(fieldError(state, data.errors.correctionReason))}</p>` : ""}</div>` : ""}`;
  const formActions = data.confirm
    ? `${button(t(state.lang, "careerSupplementConfirm"), "career-supplement-confirm", "success", data.busy ? "disabled" : "")}${button(t(state.lang, "careerSupplementRevise"), "career-supplement-revise", "secondary", data.busy ? "disabled" : "")}`
    : data.modal === "view"
      ? `${hasPermission(state, "employees.manage") ? button(t(state.lang, "careerSupplementEdit"), "career-supplement-edit", "primary") : ""}`
      : `<button type="submit" class="button button--primary"${data.busy ? " disabled" : ""}>${h(t(state.lang, "careerSupplementReview"))}</button>`;
  const confirmNotice = data.confirm ? `<p class="notice" role="status">${h(t(state.lang, "careerSupplementReviewHint"))}</p>` : "";
  const errors = data.error ? `<p class="form-error" role="alert">${h(t(state.lang, data.error))}</p>` : "";
  return `<div class="modal-backdrop"><section class="career-history-dialog career-supplement-dialog" role="dialog" aria-modal="true" aria-labelledby="career-supplement-dialog-title"${data.busy ? ' aria-busy="true"' : ""}>${dialogCloseButton(state, "career-supplement-close", data.busy)}<h2 id="career-supplement-dialog-title">${h(t(state.lang, data.confirm ? "careerSupplementSaveConfirmTitle" : data.modal === "view" ? "careerSupplementView" : entry ? "careerSupplementEdit" : "careerSupplementNew"))}</h2>${careerEmployeeIdentity(state, data.employee)}${data.confirm ? `<p>${h(t(state.lang, "careerSupplementSaveConfirmText"))}</p>` : ""}${confirmNotice}${errors}<form id="career-supplement-form" novalidate>${body}<div class="button-row">${formActions}${button(t(state.lang, "cancel"), "career-supplement-close", "danger", data.busy ? "disabled" : "")}</div></form></section></div>`;
}

export function careerSupplements(state) {
  if (!canPage(state, state.page)) return "";
  const data = state.careerSupplements || emptyCareerSupplements();
  if (careerSupplementReferencePages[state.page]) return referenceList(state, data);
  const kind = kindForState(state);
  if (!kind) return "";
  if (state.presentationMode) return `${pageHeading(t(state.lang, state.page))}${card(`<p class="notice" role="note">${h(t(state.lang, "presentationNotice"))}</p>`)}`;
  return employeePage(state, data, kind);
}
