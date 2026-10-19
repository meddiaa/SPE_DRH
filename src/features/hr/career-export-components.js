import { hasPermission } from "../../app/access.js";
import { t } from "../../shared/i18n.js";
import { dialogCloseButton, h } from "../../ui/components.js";

const pages = new Set(["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]);
const sections = Object.freeze({ careerCivilStatus: "civil", careerInitialSituation: "initial", careerCurrentSituation: "current" });
const canUse = state => state.signedIn && state.role === "hr" && hasPermission(state, "employees.view") && hasPermission(state, "employees.export") &&
  !state.presentationMode && pages.has(state.page);
const recordPhase = state => state.page === "careerCivilStatus" ? state.civilStatusPhase : state.careerAdministrativePhase;

export function careerExportButton(state) {
  if (!canUse(state) || state.careerSectionMode !== "list") return "";
  return `<button type="button" class="button button--success" data-action="career-export-request"${state.careerExportBusy ? " disabled" : ""}>${h(t(state.lang, "careerExportButton"))}</button>`;
}

export function careerPrintButton(state) {
  const record = state.careerRecords?.[sections[state.page]];
  const step = state.page === "careerCivilStatus" ? state.civilStatusStep : state.careerAdministrativeStep;
  if (!canUse(state) || state.careerSectionMode !== "form" || state.careerRecordMode !== "edit" ||
      !/^\d+$/u.test(String(state.careerSelectedEmployeeId ?? "")) || !(Number(state.careerRecordVersion) > 0) ||
      !(Number(record?.version) > 0) || recordPhase(state) !== "edit" || (step ?? 1) !== 1) return "";
  return `<button type="button" class="button button--print" data-action="career-print-request"${state.careerExportBusy ? " disabled" : ""}>${h(t(state.lang, "careerPrintButton"))}</button>`;
}

export function careerExportErrorView(state) {
  return state.careerExportError ? `<p class="form-error" role="alert">${h(t(state.lang, state.careerExportError))}</p>` : "";
}

export function careerExportConfirmation(state) {
  const action = state.careerExportAction;
  if (!canUse(state) || !["export", "print"].includes(action)) return "";
  const print = action === "print";
  const title = print ? "careerPrintConfirmTitle" : "careerExportConfirmTitle";
  const text = print ? "careerPrintConfirmText" : "careerExportConfirmText";
  return `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="career-export-confirm-title" aria-describedby="career-export-confirm-text">
    ${dialogCloseButton(state, "career-export-cancel", state.careerExportBusy)}
    <h2 id="career-export-confirm-title">${h(t(state.lang, title))}</h2>
    <p id="career-export-confirm-text">${h(t(state.lang, text))}</p>
    <div class="button-row"><button type="button" class="button button--primary" data-action="career-export-confirm"${state.careerExportBusy ? " disabled" : ""}>${h(t(state.lang, "careerExportConfirm"))}</button><button type="button" class="button button--secondary" data-action="career-export-cancel"${state.careerExportBusy ? " disabled" : ""}>${h(t(state.lang, "careerExportCancel"))}</button></div>
  </section></div>`;
}
