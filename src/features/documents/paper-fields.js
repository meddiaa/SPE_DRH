import { t } from "../../shared/i18n.js";
import { h, detailGrid } from "../../ui/components.js";
import { paperValueMatchesScript, validPaperDate } from "../../shared/ministry-papers.js";
import { algeriaToday } from "../../shared/career-dates.js";

const usableFields = fields => Array.isArray(fields) ? fields.filter(field =>
  field && typeof field.key === "string" && typeof field.labelKey === "string" &&
  ["text", "date"].includes(field.type)) : [];

export function renderPaperFields(fields, details = {}, lang = "fr", idPrefix = "paper-field", { disabled = false, invalidFields = [], errorId = "" } = {}) {
  const values = details && typeof details === "object" && !Array.isArray(details) ? details : {};
  return usableFields(fields).map(field => {
    const id = `${idPrefix}-${field.key}`;
    const value = typeof values[field.key] === "string" ? values[field.key] : "";
    const maxLength = Number.isInteger(field.maxLength) && field.maxLength > 0 ? ` maxlength="${field.maxLength}"` : "";
    const maxDate = field.type === "date" ? ` max="${algeriaToday()}"` : "";
    const required = field.required ? " required" : "";
    const invalid = invalidFields.includes(field.key) ? ` aria-invalid="true"${errorId ? ` aria-describedby="${h(errorId)}"` : ""}` : "";
    const scriptAttrs = field.script ? ` dir="${field.script === "arabic" ? "rtl" : "ltr"}" lang="${field.script === "arabic" ? "ar" : "fr"}"` : "";
    return `<div class="field"><label for="${h(id)}">${h(t(lang, field.labelKey))}${field.required ? ' <span class="required-mark">*</span>' : ""}</label><input id="${h(id)}" name="${h(field.key)}" data-paper-detail="${h(field.key)}" type="${field.type}" autocomplete="off" value="${h(value)}"${scriptAttrs}${maxDate}${maxLength}${required}${invalid}${disabled ? " disabled" : ""}></div>`;
  }).join("");
}

export function renderPaperDetails(fields, details = {}, lang = "fr") {
  const values = details && typeof details === "object" && !Array.isArray(details) ? details : {};
  const items = usableFields(fields).map(field => [h(t(lang, field.labelKey)), h(values[field.key] ?? "—")]);
  return items.length ? detailGrid(items) : "";
}

export function updatePaperDetail(fields, details, key, value) {
  if (!usableFields(fields).some(field => field.key === key)) return details;
  return { ...details, [key]: String(value ?? "") };
}

export function paperFieldValues(fields, values = {}) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return {};
  return Object.fromEntries(usableFields(fields).filter(field => Object.hasOwn(values, field.key) && typeof values[field.key] === "string")
    .map(field => [field.key, values[field.key]]));
}

export function validatePaperDetails(fields, details = {}, { today, rejectFuture = false } = {}) {
  const definitions = usableFields(fields);
  if (!details || typeof details !== "object" || Array.isArray(details) ||
      Object.keys(details).some(key => !definitions.some(field => field.key === key))) return "paperFieldInvalid";
  for (const field of definitions) {
    const value = typeof details[field.key] === "string" ? details[field.key] : "";
    if (field.required && !value.trim()) return "paperFieldRequired";
    if (Number.isInteger(field.maxLength) && field.maxLength > 0 && [...value].length > field.maxLength) return "paperFieldTooLong";
    if (field.type === "text" && value && (value !== value.trim() || /[\p{Cc}\p{Cf}<>]/u.test(value))) return "paperFieldInvalid";
    if (field.script && value && !paperValueMatchesScript(value, field.script)) return "paperFieldInvalid";
    if (field.type === "date" && value && (!validPaperDate(value, rejectFuture ? (today || undefined) : "2100-12-31") ||
        (rejectFuture && today && value > today))) return "paperDateInvalid";
  }
  return "";
}
