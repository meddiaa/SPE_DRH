import { civilStatusFields, civilStatusGroups } from "./civil-status-fields.js";
import { createCareerFormController } from "./career-form-controller.js";
import { deriveCareerForm } from "./career-calculations.js";
import { resolveCivilStatusField, normalizeCivilStatusDraft } from "./civil-status-rules.js";

export const careerSectionPages = new Set([
  "careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"
]);

export function createCivilStatusController({ state, draw, now }) {
  return createCareerFormController({
    state,
    draw,
    page: "careerCivilStatus",
    fields: civilStatusFields,
    steps: civilStatusGroups.filter(group => group.id !== "code"),
    draftKey: "civilStatusDraft",
    phaseKey: "civilStatusPhase",
    errorKey: "civilStatusError",
    fieldErrorsKey: "civilStatusFieldErrors",
    stepKey: "civilStatusStep",
    derive: draft => deriveCareerForm(state, "careerCivilStatus", draft),
    resolveField: (field, values) => resolveCivilStatusField(field, values,
      state.careerWorkbookContext?.formReferences, { requireCatalog: !state.presentationMode }),
    normalizeDraft: normalizeCivilStatusDraft,
    now
  });
}
