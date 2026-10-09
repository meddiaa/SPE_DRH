import { t } from "../../shared/i18n.js";
import { formStepper, h } from "../../ui/components.js";
import { careerCalculationHint } from "./career-calculations.js";
import { resolveCivilStatusField, isSingleMaritalStatus } from "./civil-status-rules.js";
import { careerSelectOptions } from "./career-select-options.js";
import { algeriaToday } from "../../shared/career-dates.js";
import { resolveCareerReferenceField } from "./career-reference-fields.js";
import { normalizeWorkbookOption } from "./career-workbook-logic.js";
import { isValidCareerDate } from "../../shared/career-dates.js";

const langFor = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
function administrativeField(state, field) {
  const references = state.careerWorkbookContext?.references;
  return resolveCareerReferenceField(field, references, { requireSnapshot: !state.presentationMode });
}

const inspectionCopy = {
  fr: {
    summaryReview: "Aperçu incomplet : les champs requis peuvent manquer, formulaire non prêt à enregistrer.",
    summaryEdit: "Mode inspection : les étapes consultées restent incomplètes.",
    active: "Mode inspection activé. Vous pouvez parcourir les étapes. Suivant et Vérifier le formulaire contrôlent les champs saisis.",
    inactive: "Mode inspection désactivé. Le formulaire doit satisfaire les validations requises avant la vérification.",
    enable: "Activer le mode inspection",
    disable: "Désactiver le mode inspection"
  },
  en: {
    summaryReview: "Incomplete preview: required fields may be missing; this form is not ready to save.",
    summaryEdit: "Inspection mode: visited steps remain incomplete.",
    active: "Inspection mode is on. You can browse the steps. Next and Review form still validate the entered fields.",
    inactive: "Inspection mode is off. The form must meet required validation before review.",
    enable: "Enable inspection mode",
    disable: "Disable inspection mode"
  },
  ar: {
    summaryReview: "عرض غير مكتمل: قد تكون بعض الحقول المطلوبة ناقصة والنموذج غير جاهز للحفظ.",
    summaryEdit: "وضع الفحص: تظل الخطوات المعاينة غير مكتملة.",
    active: "وضع الفحص مفعل. يمكنك استعراض الخطوات. يبقى التحقق من الحقول المدخلة إلزامياً عند الضغط على التالي أو مراجعة النموذج.",
    inactive: "وضع الفحص معطل. يجب استيفاء الحقول المطلوبة قبل المراجعة.",
    enable: "تفعيل وضع الفحص",
    disable: "تعطيل وضع الفحص"
  }
};

export function careerFormField(state, field, draft, prefix, now = new Date()) {
  const originallyRequired = field.required;
  if (prefix === "civil-status") field = resolveCivilStatusField(field, draft);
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
  const common = `id="${h(id)}" name="${h(field.name)}" dir="${h(direction)}"${descriptionId ? ` aria-describedby="${h(descriptionId)}"` : ""}${invalid ? ' aria-invalid="true"' : ""}${field.inputMode ? ` inputmode="${h(field.inputMode)}"` : ""}${field.required ? " required" : ""}${field.readonly ? " readonly" : ""}${field.disabled ? " disabled" : ""}`;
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
  const calculation = hint ? `<small class="help-text" id="${h(hintId)}" role="status">${h(hint)}</small>` : "";
  const error = !field.readonly ? `<small class="field-error" id="${h(errorId)}"${invalid ? ' role="alert"' : " hidden"}>${invalid ? h(t(lang, "careerFormCheckField")) : ""}</small>` : "";
  return `<div class="field"><label for="${h(id)}">${h(field.label[lang])}${originallyRequired ? ` <span class="required-mark"${field.required ? "" : " hidden"} aria-label="${t(lang, "careerFormRequiredLabel")}">*</span>` : ""}</label>${input}${calculation}${error}</div>`;
}

export function careerReviewGroups(state, fields, groups, draft) {
  const lang = langFor(state);
  const byName = new Map(fields.map(field => [field.name, field]));
  return groups.map(group => `<section class="civil-status-group"><h2 class="section-title">${h(group.title[lang])}</h2><dl class="detail-grid">${group.fields.map(name => {
    const original = byName.get(name);
    const field = state.page === "careerCivilStatus" ? resolveCivilStatusField(original, draft) : administrativeField(state, original);
    const raw = draft?.[name] ?? "";
    const selected = field.options?.find(option => option.value === raw ||
      normalizeWorkbookOption(option.value) === normalizeWorkbookOption(raw));
    const value = selected?.label[lang] ?? (raw || (field.pending ? field.pendingLabel?.[lang] : ""));
    const calculation = field.readonly && (!raw || state.careerCalculationErrors?.[field.name])
      ? careerCalculationHint(state, field, raw) : "";
    const hint = calculation ? `<small class="help-text">${h(calculation)}</small>` : "";
    return `<div class="detail-item"><dt>${h(field.label[lang])}</dt><dd><bdi dir="${h(field.type === "select" ? lang === "ar" ? "rtl" : "ltr" : field.direction ?? "auto")}">${h(value || t(lang, "careerFormNotProvided"))}</bdi>${hint}</dd></div>`;
  }).join("")}</dl></section>`).join("");
}

export function careerFormProgress(state, steps, step, review = false) {
  const lang = langFor(state);
  if (state.careerInspectionMode === true) {
    const translations = inspectionCopy[lang];
    const summary = review ? translations.summaryReview : translations.summaryEdit;
    return `<div class="request-progress"><p class="request-progress__summary" role="status">${h(summary)}</p><ol class="stepper stepper--career stepper--career-${steps.length}" role="list" aria-label="${h(t(lang, "careerFormSteps"))}">${steps.map((group, index) => {
      const current = step === index + 1 && !review;
      const label = group.title[lang];
      const stateLabel = t(lang, current ? "stepCurrent" : "stepUpcoming");
      return `<li ${current ? 'aria-current="step"' : ""}><button type="button" class="text-button career-inspection-step" data-action="career-inspect-step" data-step="${index + 1}" aria-label="${h(`${label}: ${stateLabel}`)}"${current ? ' aria-current="step"' : ""}><span class="stepper__number" aria-hidden="true">${index + 1}</span><span class="stepper__copy"><span class="stepper__label">${h(label)}</span><span class="stepper__state">${h(stateLabel)}</span></span></button></li>`;
    }).join("")}</ol></div>`;
  }
  return formStepper(state, review ? steps.length + 1 : step, steps.map(group => group.title[lang]), {
    className: `stepper--career stepper--career-${steps.length}`, label: t(lang, "careerFormSteps"),
    summary: review ? t(lang, "review") : undefined
  });
}

export function careerInspectionNotice(state) {
  const lang = langFor(state);
  const translations = inspectionCopy[lang];
  const active = state.careerInspectionMode === true;
  return `<div class="career-inspection-notice"><p class="notice" role="status">${h(translations[active ? "active" : "inactive"])}</p><button type="button" class="button button--secondary" data-action="career-toggle-inspection" aria-pressed="${active}">${h(translations[active ? "disable" : "enable"])}</button></div>`;
}
