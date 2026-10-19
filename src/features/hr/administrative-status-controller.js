import { createCareerFormController } from "./career-form-controller.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";
import { deriveCareerForm } from "./career-calculations.js";
import { resolveCareerReferenceField } from "./career-reference-fields.js";
import { resolveFormReferenceField } from "./form-reference-fields.js";
import { normalizeSeniorFunctionCategory } from "./career-workbook-logic.js";

function resolveAdministrativeField(state, field) {
  const references = state.careerWorkbookContext?.references;
  const careerField = resolveCareerReferenceField(field, references, { requireSnapshot: !state.presentationMode });
  return resolveFormReferenceField(careerField, state.careerWorkbookContext?.formReferences,
    state.careerAdministrativeDraft ?? {}, { requireCatalog: !state.presentationMode });
}

export function createAdministrativeStatusController({ state, draw, now }) {
  const controllers = new Map(Object.entries(administrativeStatusForms).map(([page, form]) => [page,
    createCareerFormController({ state, draw, page, fields: form.fields,
      steps: form.groups,
      derive: draft => deriveCareerForm(state, page, draft),
      resolveField: field => resolveAdministrativeField(state, field),
      normalizeDraft: draft => Object.fromEntries(Object.entries(draft).map(([name, value]) =>
        [name, ["category", "seniorFunctionCategory"].includes(name) ? normalizeSeniorFunctionCategory(value) : value])),
      minDate: () => state.careerWorkbookContext?.dateOfBirth,
      now,
      draftKey: "careerAdministrativeDraft", phaseKey: "careerAdministrativePhase",
      fieldErrorsKey: "careerAdministrativeFieldErrors",
      errorKey: "careerAdministrativeError", stepKey: "careerAdministrativeStep" })]));
  const current = () => controllers.get(state.page);
  return {
    updateField: (name, value) => current()?.updateField(name, value),
    capture: form => current()?.capture(form),
    next: form => current()?.next(form),
    back: form => current()?.back(form),
    review: form => current()?.review(form),
    validate: form => current()?.validate(form) ?? false,
    applyFieldErrors: names => current()?.applyFieldErrors(names),
    edit: step => current()?.edit(step),
    refreshComputed: () => current()?.refreshComputed?.(),
    clear: () => {
      for (const controller of controllers.values()) controller.clear();
      state.careerCalculationErrors = {};
    }
  };
}
