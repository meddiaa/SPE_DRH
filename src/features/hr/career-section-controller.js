import { hasPermission } from "../../app/access.js";
import { careerSectionPages } from "./civil-status-controller.js";

export function canUseCareer(state) {
  return state.signedIn && state.role === "hr" &&
    (state.page === "careers" || careerSectionPages.has(state.page)) &&
    hasPermission(state, "employees.manage");
}

export function isCareerList(state) {
  return canUseCareer(state) && (state.page === "careers" || state.careerSectionMode === "list");
}

// Shared by the authenticated portal and the isolated presentation entry point.
// These worksheet previews never save data or allocate official identifiers.
export function createCareerSectionController({ state, civilStatus, administrativeStatus, draw, invalidate = () => {}, records = null }) {
  const currentForm = () => state.page === "careerCivilStatus" ? civilStatus : administrativeStatus;

  function reset() {
    records?.reset();
    invalidate();
    civilStatus.clear();
    administrativeStatus.clear();
    state.careerSectionMode = "list";
    state.careerInspectionMode = false;
    state.careerWorkbookContext = {};
    state.careerCalculationErrors = {};
    state.careerSelectedEmployeeId = null;
    state.careerEmployees = [];
    state.careerTotal = 0;
    state.careerPage = 1;
    state.careerDetail = null;
    state.careerDetailLoading = false;
    state.careerOptions = null;
    state.careerOptionsLoading = false;
    state.careerFormOpen = false;
    state.careerDraft = null;
    state.careerError = "";
    state.careerLoading = false;
  }

  function begin(section) {
    if (!isCareerList(state) || !careerSectionPages.has(state.page) || section !== state.page) return;
    if (records && !state.presentationMode) {
      records.beginNew(section);
      return;
    }
    reset();
    state.careerSectionMode = "form";
    // This counter belongs only to fictional presentation fixtures.
    if (state.presentationMode) state.careerWorkbookContext = { sequenceMaximum: 3 };
    currentForm().refreshComputed();
    draw(true);
  }

  function toggleInspection() {
    if (!canUseCareer(state) || !careerSectionPages.has(state.page) || state.careerSectionMode !== "form") return;
    state.careerInspectionMode = !state.careerInspectionMode;
    // Returning to normal mode starts validation from the first step again.
    currentForm().resetInspection();
    draw(true);
  }

  function inspectStep(step) {
    if (!canUseCareer(state) || state.careerSectionMode !== "form") return;
    currentForm().inspectStep(Number(step));
  }

  return { reset, begin, toggleInspection, inspectStep };
}
