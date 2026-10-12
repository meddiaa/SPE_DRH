import { t } from "../../shared/i18n.js";
import { button, dialogCloseButton } from "../../ui/components.js";
import { civilStatusFields } from "./civil-status-fields.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";

const confirmationKinds = new Set(["discard", "edit"]);

function copyContext(context) {
  return structuredClone(context ?? {});
}

function sameContext(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function fieldsForPage(page) {
  return page === "careerCivilStatus" ? civilStatusFields : administrativeStatusForms[page]?.fields ?? [];
}

function editableValue(field, value) {
  const text = String(value ?? "");
  return field.validationRule ? text : text.trim();
}

export function careerFormHasUnsavedChanges(state) {
  if (state.careerSectionMode !== "form") return false;
  const fields = fieldsForPage(state.page).filter(field => !field.readonly && !field.disabled);
  if (!fields.length) return false;
  const draft = state.page === "careerCivilStatus" ? state.civilStatusDraft : state.careerAdministrativeDraft;
  const baseline = state.presentationMode ? null : state.careerActionBaseline;
  if (!state.presentationMode && (!baseline || baseline.page !== state.page ||
      String(baseline.employeeId ?? "") !== String(state.careerSelectedEmployeeId ?? "") ||
      Number(baseline.recordVersion || 0) !== Number(state.careerRecordVersion || 0))) return false;
  return fields.some(field => editableValue(field, draft?.[field.name]) !== editableValue(field, baseline?.data?.[field.name]));
}

// This controller only gates in-memory career form actions. Persistence remains
// owned by the career record controller and its existing save confirmation.
export function createCareerActionConfirmation({ state, draw, canConfirm, captureDraft, isDirty, getContext, execute, restoreFocus = () => {} }) {
  let pending = null;

  function clear() {
    pending = null;
    state.careerActionConfirmation = null;
  }

  function request(kind, payload) {
    if (pending || !confirmationKinds.has(kind) || !canConfirm()) return false;
    captureDraft();
    if (!canConfirm()) return false;
    if (kind === "discard" && !isDirty()) {
      execute(kind, payload);
      return true;
    }
    pending = { kind, payload, context: copyContext(getContext()) };
    state.careerActionConfirmation = { kind };
    draw();
    return true;
  }

  function cancel() {
    if (!pending) return;
    clear();
    draw();
    restoreFocus();
  }

  function confirm() {
    if (!pending) return;
    const action = pending;
    const contextStillCurrent = sameContext(action.context, getContext());
    clear();
    draw();
    if (!contextStillCurrent || !canConfirm()) return;
    execute(action.kind, action.payload);
  }

  function invalidate() {
    if (!pending) return;
    clear();
    draw();
  }

  return { request, confirm, cancel, invalidate };
}

export function careerActionConfirmationView(state) {
  const kind = state.careerActionConfirmation?.kind;
  if (!confirmationKinds.has(kind)) return "";
  const titleKey = kind === "edit" ? "careerEditConfirmationTitle" : "careerDiscardConfirmationTitle";
  const explanationKey = kind === "edit" ? "careerEditConfirmationText" : "careerDiscardConfirmationText";
  return `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="career-action-confirmation-title" aria-describedby="career-action-confirmation-text">
    ${dialogCloseButton(state, "career-action-cancel")}
    <h2 id="career-action-confirmation-title">${t(state.lang, titleKey)}</h2>
    <p id="career-action-confirmation-text">${t(state.lang, explanationKey)}</p>
    <div class="button-row">${button(t(state.lang, "careerActionConfirm"), "career-action-confirm", "primary")}${button(t(state.lang, "cancel"), "career-action-cancel", "secondary")}</div>
  </section></div>`;
}
