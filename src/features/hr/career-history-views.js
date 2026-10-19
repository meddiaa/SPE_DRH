import { canPage, hasPermission } from "../../app/access.js";
import { t } from "../../shared/i18n.js";
import { algeriaToday } from "../../shared/career-dates.js";
import { historyEventDate, historyFields, historyReferenceOptions } from "../../shared/career-history.js";
import { button, card, dialogCloseButton, h, pageHeading } from "../../ui/components.js";
import { careerHistoryPages } from "./career-history-api.js";

const label = (s, value) => typeof value === "object" && value ? value[s.lang] ?? value.fr ?? value.ar ?? "" : String(value ?? "");
const valueText = value => value === undefined || value === null || value === "" ? "—" : String(value);
const action = (s, key, name, attrs = "", style = "secondary") => button(h(t(s.lang, key)), `career-history-${name}`, style, attrs);

function identity(s, employee) {
  const values = [["employeeNumber", employee.employeeNumber || employee.internalCode],
    ["careerHistoryLatinName", `${employee.firstName || employee.firstNameLatin || ""} ${employee.lastName || employee.familyNameLatin || ""}`.trim()],
    ["careerHistoryArabicName", `${employee.firstNameAr || employee.firstNameArabic || ""} ${employee.familyNameAr || employee.familyNameArabic || ""}`.trim()]];
  return `<section class="civil-status-group" aria-label="${h(t(s.lang, "careerHistoryIdentity"))}"><h2 class="section-title">${h(t(s.lang, "careerHistoryIdentity"))}</h2><dl class="detail-grid">${values.map(([key, value]) => `<div><dt>${h(t(s.lang, key))}</dt><dd><bdi>${h(valueText(value))}</bdi></dd></div>`).join("")}</dl></section>`;
}

function pagination(s) {
  const data = s.careerHistory;
  return `<div class="pagination" aria-label="${h(t(s.lang, "employeePagination"))}">${data.page > 1 ? action(s, "previousPage", "page", `data-page="${data.page - 1}"`) : ""}<span>${h(t(s.lang, "employeePageNumber").replace("{page}", data.page))}</span>${data.page * data.pageSize < data.total ? action(s, "nextPage", "page", `data-page="${data.page + 1}"`) : ""}</div>`;
}

function choices(s) {
  const data = s.careerHistory;
  const rows = data.employees.map(employee => `<tr><td><bdi>${h(employee.employeeNumber || employee.internalCode || "—")}</bdi></td><td><bdi>${h(`${employee.firstName || employee.firstNameLatin || ""} ${employee.lastName || employee.familyNameLatin || ""}`.trim())}</bdi></td><td><bdi>${h(`${employee.firstNameAr || employee.firstNameArabic || ""} ${employee.familyNameAr || employee.familyNameArabic || ""}`.trim())}</bdi></td><td>${action(s, "careerHistoryChoose", "choose", `data-employee-id="${h(employee.id)}"`, "primary")}</td></tr>`).join("");
  return `<p class="help-text">${h(t(s.lang, "careerHistoryChooseHint"))}</p><form id="career-history-search" class="filter-bar"><div class="field"><label for="career-history-search-input">${h(t(s.lang, "search"))}</label><input id="career-history-search-input" name="search" value="${h(data.search)}" type="search"></div><button type="submit" class="button button--primary">${h(t(s.lang, "search"))}</button></form>${data.loading ? `<p role="status">${h(t(s.lang, "employeeDossierLoading"))}</p>` : !data.employees.length ? `<p class="empty-state" role="status">${h(t(s.lang, "careerHistoryNoEmployees"))}</p>` : `<div class="table-wrap"><table><thead><tr>${["employeeNumber", "careerHistoryLatinName", "careerHistoryArabicName", "action"].map(key => `<th scope="col">${h(t(s.lang, key))}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>${pagination(s)}`}`;
}

function entries(s, kind) {
  const data = s.careerHistory;
  const fields = historyFields(kind);
  const rows = data.entries.slice().sort((a, b) => historyEventDate(kind, a.data).localeCompare(historyEventDate(kind, b.data)) || Number(a.id) - Number(b.id)).map(entry => `<tr>${fields.map(field => `<td data-label="${h(label(s, field.label))}"><bdi${field.type === "date" || field.type === "number" ? ' dir="ltr"' : ""}>${h(valueText(entry.data[field.name]))}</bdi></td>`).join("")}<td class="table-actions">${action(s, "careerHistoryView", "view", `data-id="${h(entry.id)}"`)}</td></tr>`).join("");
  return `${identity(s, data.employee)}<div class="button-row">${action(s, "careerHistoryChooseOther", "back")}${hasPermission(s, "employees.manage") ? action(s, "careerHistoryAdd", "new", "", "primary") : ""}</div><h2 class="section-title">${h(t(s.lang, "careerHistoryEntries"))}</h2><p class="help-text">${h(t(s.lang, "careerHistoryChronology"))}</p>${data.loading ? `<p role="status">${h(t(s.lang, "employeeDossierLoading"))}</p>` : rows ? `<div class="table-wrap career-register-wrap"><table class="career-register"><thead><tr>${fields.map(field => `<th scope="col">${h(label(s, field.label))}</th>`).join("")}<th scope="col">${h(t(s.lang, "action"))}</th></tr></thead><tbody>${rows}</tbody></table></div>${pagination(s)}` : `<p class="empty-state" role="status">${h(t(s.lang, "careerHistoryEmpty"))}</p>`}`;
}

function errorMessage(s, code) {
  return t(s.lang, /^required$/i.test(code) ? "careerHistoryRequired" : /future|date|birth|before/i.test(code) ? "careerHistoryDateError" : "careerHistoryFieldError");
}

function fieldView(s, kind, field, references, readOnly) {
  const data = s.careerHistory;
  const value = String(data.draft[field.name] ?? "");
  const id = `career-history-field-${field.name}`;
  const error = data.errors[field.name];
  if (readOnly) return `<div><dt>${h(label(s, field.label))}</dt><dd><bdi>${h(valueText(value))}</bdi></dd></div>`;
  const locked = field.readonly || field.calculated;
  const attrs = `id="${id}" name="${h(field.name)}" ${data.busy ? "disabled" : ""} ${field.required ? 'aria-required="true"' : ""} ${error ? `aria-invalid="true" aria-describedby="${id}-error"` : ""}`;
  const options = field.type === "select" ? historyReferenceOptions(kind, field.name, references) : [];
  const stale = value && !options.some(option => String(option.value) === value) ? `<option value="${h(value)}" selected>${h(value)}</option>` : "";
  const control = field.type === "select" && !locked ? `<select ${attrs}><option value="">${h(t(s.lang, "careerHistorySelect"))}</option>${stale}${options.map(option => `<option value="${h(option.value)}" ${String(option.value) === value ? "selected" : ""}>${h(label(s, option.label) || option.value)}</option>`).join("")}</select>` : `<input ${attrs} type="${field.type === "select" ? "text" : field.type}" value="${h(value)}" ${locked ? "readonly" : ""} ${field.type === "date" ? `max="${algeriaToday()}"${data.employee.birthDate ? ` min="${h(data.employee.birthDate)}"` : ""}` : field.type === "number" ? ' step="any"' : ` maxlength="${field.maxLength || 180}"`}>`;
  return `<div class="field"><label for="${id}">${h(label(s, field.label))}${field.required ? ' <span aria-hidden="true">*</span>' : ""}</label>${control}${error ? `<p class="field-error" id="${id}-error">${h(errorMessage(s, error))}</p>` : ""}</div>`;
}

export function careerHistoryDialog(s) {
  const data = s.careerHistory;
  const kind = careerHistoryPages[s.page];
  if (!kind || !data?.modal || !canPage(s, s.page) || s.presentationMode) return "";
  if (data.actionConfirmation) {
    const editing = data.actionConfirmation === "edit";
    return `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="career-history-action-title">${dialogCloseButton(s, "career-history-close")}<h2 id="career-history-action-title">${h(t(s.lang, editing ? "careerEditConfirmationTitle" : "careerDiscardConfirmationTitle"))}</h2><p>${h(t(s.lang, editing ? "careerEditConfirmationText" : "careerDiscardConfirmationText"))}</p><div class="button-row">${action(s, "confirm", "action-confirm", "", "success")}${action(s, "cancel", "close", "", "danger")}</div></section></div>`;
  }
  const readOnly = data.modal === "view" || data.confirm;
  const snapshot = data.referenceVersion ? data.references?.snapshots?.find(item => String(item.id) === String(data.referenceVersion)) ??
    (String(data.references?.active?.id) === String(data.referenceVersion) ? data.references.active : null) : data.references?.active;
  const fields = historyFields(kind);
  const groups = kind === "senior-function" ? [fields.filter(field => !field.name.startsWith("end")), fields.filter(field => field.name.startsWith("end"))] : [fields];
  const body = groups.map((group, index) => `<section class="civil-status-group"><h3 class="section-title">${h(t(s.lang, index ? "careerHistoryTermination" : "careerHistoryAppointment"))}</h3><${readOnly ? 'dl class="detail-grid"' : 'div class="form-grid"'}>${group.map(field => fieldView(s, kind, field, snapshot?.data, readOnly)).join("")}</${readOnly ? "dl" : "div"}></section>`).join("");
  const reason = data.entryId && data.modal !== "view" ? readOnly ? `<p><strong>${h(t(s.lang, "careerHistoryReason"))}:</strong> ${h(data.reason)}</p>` : `<div class="field"><label for="career-history-reason">${h(t(s.lang, "careerHistoryReason"))} *</label><textarea id="career-history-reason" name="reason" minlength="5" maxlength="500" aria-required="true" ${data.errors.reason ? 'aria-invalid="true" aria-describedby="career-history-reason-error"' : ""}>${h(data.reason)}</textarea>${data.errors.reason ? `<p class="field-error" id="career-history-reason-error">${h(t(s.lang, "careerHistoryReasonRequired"))}</p>` : ""}</div>` : "";
  const buttons = data.modal === "view" ? action(s, "careerHistoryEditAction", "edit", `data-id="${h(data.entryId)}"`, "primary") : data.confirm ? `${action(s, "confirm", "confirm", data.busy ? "disabled" : "", "success")}${action(s, "back", "revise", data.busy ? "disabled" : "")}` : `<button type="submit" class="button button--primary">${h(t(s.lang, "careerHistoryReview"))}</button>`;
  return `<div class="modal-backdrop"><section class="career-history-dialog" role="dialog" aria-modal="true" aria-labelledby="career-history-dialog-title" ${data.busy ? 'aria-busy="true"' : ""}>${data.busy ? "" : dialogCloseButton(s, "career-history-close")}<h2 id="career-history-dialog-title">${h(t(s.lang, data.confirm ? "careerHistoryConfirmTitle" : data.modal === "view" ? "careerHistoryView" : data.entryId ? "careerHistoryEdit" : "careerHistoryAdd"))}</h2>${identity(s, data.employee)}${data.confirm ? `<p class="notice">${h(t(s.lang, "careerHistoryConfirmHint"))}</p>` : ""}${data.error ? `<p class="form-error" role="alert">${h(t(s.lang, data.error))}</p>` : ""}<form id="career-history-form" novalidate>${body}${reason}<div class="button-row">${buttons}${action(s, "close", "close", data.busy ? "disabled" : "", "danger")}</div></form></section></div>`;
}

export function careerHistory(s) {
  const kind = careerHistoryPages[s.page];
  if (!kind || !canPage(s, s.page)) return "";
  if (s.presentationMode) return `${pageHeading(h(t(s.lang, s.page)))}${card(`<p class="notice" role="note">${h(t(s.lang, "presentationNotice"))}</p><p>${h(t(s.lang, "careerHistoryChooseHint"))}</p>`)}`;
  const data = s.careerHistory;
  return `${pageHeading(h(t(s.lang, s.page)), h(t(s.lang, "careerHistoryIntro")))}${card(`${data.saved ? `<p class="notice" role="status">${h(t(s.lang, "careerHistorySaved"))}</p>` : ""}${data.error && !data.modal ? `<p class="form-error" role="alert">${h(t(s.lang, data.error))}</p>${action(s, "reload", "retry")}` : ""}${data.employee ? entries(s, kind) : choices(s)}`, "civil-status-card")}`;
}
