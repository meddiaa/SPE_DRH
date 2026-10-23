import { calculateCareerFields } from "./career-workbook-logic.js";
import { civilStatusFields } from "./civil-status-fields.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";
import { t } from "../../shared/i18n.js";
import { resolveCivilStatusField } from "./civil-status-rules.js";
import { careerSelectOptions } from "./career-select-options.js";
import { isCareerReferenceField, resolveCareerReferenceField } from "./career-reference-fields.js";
import { resolveFormReferenceField } from "./form-reference-fields.js";

const copy = {
  inheritedCode: ["Repris du dossier du personnel sélectionné.", "Taken from the selected personnel record.", "مأخوذ من ملف الموظف المحدد."],
  previewCode: ["Aperçu fictif : compteur sur 6 chiffres + année sur 2 chiffres + acte sur 4 chiffres. Aucun code officiel n’est attribué.", "Fictional preview: 6-digit counter + 2-digit birth year + 4-digit birth-act number. No official code is assigned.", "معاينة وهمية: عداد من 6 أرقام + سنة الميلاد من رقمين + رقم العقد من 4 أرقام. لا يُخصص رمز رسمي."],
  automatic: ["Calculé automatiquement à partir du classeur.", "Calculated automatically from the workbook.", "يُحسب تلقائياً من المصنف."],
  sourceError: ["Calcul indisponible : la référence du classeur doit être vérifiée.", "Calculation unavailable: the workbook reference needs review.", "الحساب غير متاح: يجب مراجعة مرجع المصنف."],
  awaitingInput: ["Renseignez les champs associés pour calculer cette valeur.", "Fill in the related fields to calculate this value.", "املأ الحقول المرتبطة لحساب هذه القيمة."]
};

export function careerCalculationHint(state, field, value) {
  const locale = { fr: 0, en: 1, ar: 2 }[state.lang] ?? 0;
  const error = state.careerCalculationErrors?.[field.name];
  if (field.name === "birthActNumber") return "";
  if (value && field.name === "internalCode") return copy[state.careerWorkbookContext?.employeeId ? "inheritedCode" : "previewCode"][locale];
  if (error && !["MISSING_INPUT", "INTERNAL_CODE_PENDING"].includes(error)) return copy.sourceError[locale];
  if (!value && field.pendingLabel) return field.pendingLabel[["fr", "en", "ar"][locale]];
  return copy[value ? "automatic" : "awaitingInput"][locale];
}

export function careerCalculationIsHelp(state, field, value) {
  return value !== "" && value !== null && value !== undefined && !field.pending &&
    !state.careerCalculationErrors?.[field.name] &&
    !(field.name === "internalCode" && !state.careerWorkbookContext?.employeeId);
}

export function deriveCareerForm(state, page, draft) {
  const result = calculateCareerFields(page, draft, state.careerWorkbookContext ?? {});
  state.careerCalculationErrors = result.errors;
  const context = state.careerWorkbookContext ?? {};
  const identity = context.employeeId ? { firstName: context.firstName || "", familyName: context.familyName || "" } : {};
  return { ...draft, ...identity, ...result.values };
}

// Update computed outputs and generic field feedback without redrawing or losing focus.
export function refreshCareerComputedControls(state, root) {
  if (!state.signedIn || state.role !== "hr" || !state.user?.permissions?.includes("employees.manage")) return;
  const civil = state.page === "careerCivilStatus";
  const form = Object.hasOwn(administrativeStatusForms, state.page) ? administrativeStatusForms[state.page] : null;
  if (!civil && !form) return;
  const fields = civil ? civilStatusFields : form.fields;
  const draft = civil ? state.civilStatusDraft : state.careerAdministrativeDraft;
  const errors = civil ? state.civilStatusFieldErrors : state.careerAdministrativeFieldErrors;
  const prefix = civil ? "civil-status" : "administrative-status";
  for (const baseField of fields) {
    const formReferences = state.careerWorkbookContext?.formReferences;
    const field = civil ? resolveCivilStatusField(baseField, draft ?? {}, formReferences,
      { requireCatalog: !state.presentationMode }) : resolveFormReferenceField(resolveCareerReferenceField(baseField,
      state.careerWorkbookContext?.references, { requireSnapshot: !state.presentationMode }), formReferences,
      draft ?? {}, { requireCatalog: !state.presentationMode });
    const control = root.querySelector?.(`#${prefix}-${field.name}`);
    if (control && !civil && isCareerReferenceField(baseField)) {
      const optionsKey = JSON.stringify([state.lang, state.careerWorkbookContext?.referenceVersionId ?? null,
        field.options?.map(option => option.value) ?? []]);
      if (control.dataset?.optionsKey !== optionsKey) {
        control.innerHTML = careerSelectOptions(state, field, draft?.[field.name] ?? "");
        if (control.dataset) control.dataset.optionsKey = optionsKey;
      }
      control.value = draft?.[field.name] ?? "";
    }
    if (control && civil && ["birthDaira", "birthCommune"].includes(field.name)) {
      const optionsKey = JSON.stringify([state.lang, state.careerWorkbookContext?.formReferenceVersionId ?? null,
        draft?.birthWilaya, field.name === "birthCommune" ? draft?.birthDaira : ""]);
      // Keep the mounted select and its focus while updating dependent choices.
      if (control.dataset?.optionsKey !== optionsKey) {
        control.innerHTML = careerSelectOptions(state, field, draft?.[field.name] ?? "");
        if (control.dataset) control.dataset.optionsKey = optionsKey;
      }
      control.disabled = !!field.disabled;
      control.required = !!field.required;
      control.value = draft?.[field.name] ?? "";
    }
    if (control && civil && field.name === "childrenCount") {
      control.disabled = !!field.disabled;
      control.required = !!field.required;
      const requiredMark = root.querySelector?.(`label[for="${prefix}-${field.name}"] .required-mark`);
      if (requiredMark) requiredMark.hidden = !field.required;
    }
    if (control && (field.readonly || field.disabled)) control.value = draft?.[field.name] ?? "";
    const hint = root.querySelector?.(`#${prefix}-${field.name}-calculation`);
    if (hint) {
      hint.textContent = careerCalculationHint(state, field, draft?.[field.name]);
      const role = careerCalculationIsHelp(state, field, draft?.[field.name])
        ? hint.classList?.contains("help-tip__content") ? "tooltip" : null : "status";
      if (role && hint.getAttribute?.("role") !== role) hint.setAttribute?.("role", role);
      else if (!role) hint.removeAttribute?.("role");
    }
    const error = root.querySelector?.(`#${prefix}-${field.name}-error`);
    if (error) {
      const invalid = !!errors?.[field.name];
      error.hidden = !invalid;
      error.textContent = invalid ? t(state.lang, "careerFormCheckField") : "";
      if (invalid) control?.setAttribute("aria-invalid", "true");
      else control?.removeAttribute("aria-invalid");
    }
  }
}
