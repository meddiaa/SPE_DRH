import { t } from "../../shared/i18n.js";
import { formStepper, h } from "../../ui/components.js";
import { careerCalculationHint, careerCalculationIsHelp } from "./career-calculations.js";
import { resolveCivilStatusField, isSingleMaritalStatus } from "./civil-status-rules.js";
import { civilRegistryFieldLocked, civilRegistryRequired } from "./civil-status-controller.js";
import { careerSelectOptions } from "./career-select-options.js";
import { algeriaToday } from "../../shared/career-dates.js";
import { resolveCareerReferenceField } from "./career-reference-fields.js";
import { normalizeWorkbookOption } from "./career-workbook-logic.js";
import { isValidCareerDate } from "../../shared/career-dates.js";
import { resolveFormReferenceField } from "./form-reference-fields.js";

const langFor = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
function administrativeField(state, field) {
  const references = state.careerWorkbookContext?.references;
  const careerField = resolveCareerReferenceField(field, references, { requireSnapshot: !state.presentationMode });
  return resolveFormReferenceField(careerField, state.careerWorkbookContext?.formReferences,
    state.careerAdministrativeDraft ?? {}, { requireCatalog: !state.presentationMode });
}

export function careerFormField(state, field, draft, prefix, now = new Date()) {
  const originallyRequired = field.required;
  if (prefix === "civil-status") field = resolveCivilStatusField(field, draft, state.careerWorkbookContext?.formReferences,
    { requireCatalog: !state.presentationMode, registry: civilRegistryRequired(state) });
  else if (prefix === "administrative-status") field = administrativeField(state, field);
  const lang = langFor(state);
  const id = `${prefix}-${field.name}`;
  const value = field.name === "childrenCount" && isSingleMaritalStatus(draft?.maritalStatus) ? "0" : draft?.[field.name] ?? "";
  const direction = field.type === "select" ? lang === "ar" ? "rtl" : "ltr" : field.direction ?? "auto";
  const hintId = `${id}-calculation`;
  const hint = field.readonly ? careerCalculationHint(state, field, value) : "";
  const errorId = `${id}-error`;
  const errors = prefix === "civil-status" ? state.civilStatusFieldErrors : state.careerAdministrativeFieldErrors;
  const invalid = !!errors?.[field.name];
  const descriptionId = hint ? hintId : !field.readonly ? errorId : "";
  const registryLocked = prefix === "civil-status" && civilRegistryFieldLocked(state, field.name);
  const readonly = field.readonly || (registryLocked && field.type !== "select");
  const disabled = field.disabled || (registryLocked && field.type === "select");
  const common = `id="${h(id)}" name="${h(field.name)}" dir="${h(direction)}"${descriptionId ? ` aria-describedby="${h(descriptionId)}"` : ""}${invalid ? ' aria-invalid="true"' : ""}${field.inputMode ? ` inputmode="${h(field.inputMode)}"` : ""}${field.required ? " required" : ""}${readonly ? " readonly" : ""}${disabled ? " disabled" : ""}`;
  const length = field.maxLength !== undefined ? ` maxlength="${field.maxLength}"` : "";
  const dateMax = field.type === "date" ? ` max="${h(algeriaToday(now))}"` : "";
  const dateOfBirth = prefix === "administrative-status" ? state.careerWorkbookContext?.dateOfBirth : undefined;
  const dateMin = field.type === "date" && dateOfBirth && isValidCareerDate(dateOfBirth, now)
    ? ` min="${h(dateOfBirth)}"` : "";
  let input;
  if (field.type === "select") {
    input = `<select ${common}>${careerSelectOptions(state, field, value)}</select>`;
  } else if (field.type === "textarea") {
    input = `<textarea ${common}${length} rows="3">${h(value)}</textarea>`;
  } else {
    input = `<input ${common} type="${h(field.type ?? "text")}" value="${h(value)}"${length}${dateMax}${dateMin || (field.min !== undefined ? ` min="${field.min}"` : "")}${field.step !== undefined ? ` step="${h(field.step)}"` : ""}${field.pendingLabel ? ` placeholder="${h(field.pendingLabel[lang])}"` : ""}>`;
  }
  const calculation = hint ? `<small class="help-text" id="${h(hintId)}"${careerCalculationIsHelp(state, field, value) ? "" : ' role="status"'}>${h(hint)}</small>` : "";
  const error = !field.readonly ? `<small class="field-error" id="${h(errorId)}"${invalid ? ' role="alert"' : " hidden"}>${invalid ? h(t(lang, "careerFormCheckField")) : ""}</small>` : "";
  return `<div class="field"><label for="${h(id)}">${h(field.label[lang])}${originallyRequired ? ` <span class="required-mark"${field.required ? "" : " hidden"} aria-label="${t(lang, "careerFormRequiredLabel")}">*</span>` : ""}</label>${input}${calculation}${error}</div>`;
}

export function careerReviewGroups(state, fields, groups, draft, { headingLevel = 2, showCalculationHints = true } = {}) {
  const lang = langFor(state);
  const heading = headingLevel === 3 ? "h3" : "h2";
  const byName = new Map(fields.map(field => [field.name, field]));
  return groups.map(group => `<section class="civil-status-group civil-status-group--review"><${heading} class="section-title">${h(group.title[lang])}</${heading}><dl class="detail-grid">${group.fields.map(name => {
    const original = byName.get(name);
    const field = state.page === "careerCivilStatus" ? resolveCivilStatusField(original, draft,
      state.careerWorkbookContext?.formReferences, { requireCatalog: !state.presentationMode }) : administrativeField(state, original);
    const raw = draft?.[name] ?? "";
    const selected = field.options?.find(option => option.value === raw ||
      normalizeWorkbookOption(option.value) === normalizeWorkbookOption(raw));
    const value = selected?.label[lang] ?? (raw !== "" ? raw : (field.pending ? field.pendingLabel?.[lang] : ""));
    const calculation = showCalculationHints && field.readonly && (raw === "" || state.careerCalculationErrors?.[field.name])
      ? careerCalculationHint(state, field, raw) : "";
    const hint = calculation ? `<small class="help-text" role="status">${h(calculation)}</small>` : "";
    return `<div class="detail-item"><dt>${h(field.label[lang])}</dt><dd><bdi dir="${h(field.type === "select" ? lang === "ar" ? "rtl" : "ltr" : field.direction ?? "auto")}">${h(value === "" || value === undefined ? t(lang, "careerFormNotProvided") : value)}</bdi>${hint}</dd></div>`;
  }).join("")}</dl></section>`).join("");
}

export function careerFormProgress(state, steps, step, review = false) {
  const lang = langFor(state);
  return formStepper(state, review ? steps.length + 1 : step, steps.map(group => group.title[lang]), {
    className: `stepper--career stepper--career-${steps.length}`, label: t(lang, "careerFormSteps"),
    summary: review ? t(lang, "review") : undefined
  });
}
