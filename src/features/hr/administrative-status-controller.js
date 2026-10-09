import { createCareerFormController } from "./career-form-controller.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";
import { deriveCareerForm } from "./career-calculations.js";
import { resolveCareerReferenceField } from "./career-reference-fields.js";

function resolveAdministrativeField(state, field) {
  const references = state.careerWorkbookContext?.references;
  return resolveCareerReferenceField(field, references, { requireSnapshot: !state.presentationMode });
}

export function createAdministrativeStatusController({ state, draw, now }) {
  const controllers = new Map(Object.entries(administrativeStatusForms).map(([page, form]) => [page,
    createCareerFormController({ state, draw, page, fields: form.fields,
      steps: form.groups,
      derive: draft => deriveCareerForm(state, page, draft),
      resolveField: field => resolveAdministrativeField(state, field),
      minDate: () => state.careerWorkbookContext?.dateOfBirth,
      now,
      draftKey: "careerAdministrativeDraft", phaseKey: "careerAdministrativePhase",
      fieldErrorsKey: "careerAdministrativeFieldErrors",
      errorKey: "careerAdministrativeError", stepKey: "careerAdministrativeStep" })]));
  const current = () => controllers.get(state.page);
  return {
    updateField: (name, value) => current()?.updateField(name, value),
    next: form => current()?.next(form),
    back: () => current()?.back(),
    review: form => current()?.review(form),
    validate: () => current()?.validate() ?? false,
    edit: step => current()?.edit(step),
    refreshComputed: () => current()?.refreshComputed?.(),
    inspectStep: step => current()?.inspectStep(step),
    resetInspection: () => current()?.resetInspection(),
    clear: () => {
      for (const controller of controllers.values()) controller.clear();
      state.careerCalculationErrors = {};
    }
  };
}
