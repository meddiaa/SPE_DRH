import { rolePages } from "../app/state.js";
import { canPage } from "../app/access.js";
import { render } from "../views.js";
import { t, readLanguagePreference, saveLanguagePreference } from "../shared/i18n.js";
import { createCivilStatusController, careerSectionPages } from "../features/hr/civil-status-controller.js";
import { careerHistoryPages } from "../features/hr/career-history-api.js";
import { careerSupplementPages } from "../features/hr/career-supplement-api.js";
import { createAdministrativeStatusController } from "../features/hr/administrative-status-controller.js";
import { presentationRoles, presentationState } from "./state.js";
import { loadPresentationPersonnel } from "./career-registry.js";
import { updateCareerFilter, readCareerFilters, resetCareerFilters } from "../features/hr/career-registry-filters.js";
import { refreshCareerComputedControls } from "../features/hr/career-calculations.js";
import { createCareerSectionController, isCareerList } from "../features/hr/career-section-controller.js";
import { createCareerActionConfirmation, careerFormHasUnsavedChanges } from "../features/hr/career-action-confirmation.js";
import { restorePageLocation, rememberPageLocation } from "../app/location.js";
import { focusFormStep, focusCareerMenu, createWorkspaceScrolling } from "../ui/navigation.js";
import { updatePaperDetail, validatePaperDetails } from "../features/documents/paper-fields.js";
import { isValidLeaveDateRange } from "../features/leaves/employee-request-controller.js";

const app = document.getElementById("app");
const workspaceScrolling = createWorkspaceScrolling({ root: app });
const initialRole = location.hash.slice(1).split("/")[0];
let state = presentationState(presentationRoles.includes(initialRole) ? initialRole : "employee", readLanguagePreference());
state.page = restorePageLocation(state, location.hash, true);
state.careerMenuOpen = careerSectionPages.has(state.page) || state.page === "careers";
state.careerProgressionMenuOpen = !!careerHistoryPages[state.page] || !!careerSupplementPages[state.page] || state.page === "careerTerminationReasons";
if (isCareerList(state)) loadPresentationPersonnel(state);
let civilStatus = createCivilStatusController({ state, draw });
let administrativeStatus = createAdministrativeStatusController({ state, draw });
let careerSections = createCareerSectionController({ state, civilStatus, administrativeStatus, draw });
let careerActionConfirmation;
let careerActionReturnFocus = null;
let noticeTimer;

function draw(focusHeading = false) {
  const sidebarScroll = app.querySelector(".sidebar__links")?.scrollTop || 0;
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = `${t(state.lang, "portal")} · ${t(state.lang, "ministry")}`;
  app.innerHTML = render(state);
  workspaceScrolling.sync();
  const sidebar = app.querySelector(".sidebar__links");
  if (sidebar) sidebar.scrollTop = sidebarScroll;
  rememberPageLocation(state, true);
  if (state.careerActionConfirmation) {
    app.querySelector('[data-action="career-action-confirm"]')?.focus({ preventScroll: true });
  } else if (focusHeading) {
    if (focusFormStep(app)) return;
    const heading = app.querySelector("main h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView?.({ block: "start", behavior: "instant" });
    }
  }
}

function go(page) {
  careerActionConfirmation?.invalidate();
  if (!rolePages[state.role].has(page) || !canPage(state, page)) return;
  const previousPage = state.page;
  if (previousPage !== page && (previousPage === "newRequest" || page === "newRequest")) {
    state.step = 1;
    state.formKind = "";
    state.formType = "";
    state.documentRequestDetails = {};
    state.documentSubmitError = "";
    state.formError = false;
  }
  if (previousPage !== page && (previousPage === "leaveRequest" || page === "leaveRequest")) {
    state.employeeLeaveStep = 1;
    state.employeeLeaveDraft = { typeId: "", startDate: "", endDate: "", reason: "", details: {} };
    state.employeeLeaveError = "";
  }
  careerSections.reset();
  state.careerMenuOpen = careerSectionPages.has(page) || page === "careers";
  state.careerProgressionMenuOpen = !!careerHistoryPages[page] || !!careerSupplementPages[page] || page === "careerTerminationReasons";
  if (!state.careerMenuOpen) state.careerWorkbookContext = {};
  state.page = page;
  if (isCareerList(state)) loadPresentationPersonnel(state);
  else { state.careerEmployees = []; state.careerTotal = 0; }
  state.menuOpen = false;
  draw();
  window.scrollTo({ top: workspaceScrolling.pageTop(), behavior: "instant" });
}

function readOnlyNotice() {
  clearTimeout(noticeTimer);
  state.toast = "actionUnavailable";
  draw();
  noticeTimer = setTimeout(() => { state.toast = ""; draw(); }, 3000);
}

function performConfirmedCareerAction({ action, page, step }) {
  if (action === "civil-status-edit") civilStatus.edit(step ? Number(step) : 1);
  else if (action === "administrative-status-edit") administrativeStatus.edit(step ? Number(step) : 1);
  else if (action === "civil-status-close") { civilStatus.clear(); go(state.page); }
  else if (action === "administrative-status-close") { administrativeStatus.clear(); go(state.page); }
  else if (action === "navigate" || action === "page-return") go(page);
  else if (action === "presentation-role") switchPresentationRole(page);
}

function createCareerConfirmationController() {
  return createCareerActionConfirmation({
    state, draw,
    canConfirm: () => state.presentationMode && state.role === "hr" && careerSectionPages.has(state.page) &&
      state.careerSectionMode === "form" && canPage(state, state.page) && !state.careerRecordBusy &&
      !state.careerRecordChoosingEmployee,
    captureDraft: () => careerSections.capture(app.querySelector("#civil-status-form, #administrative-status-form")),
    isDirty: () => careerFormHasUnsavedChanges(state),
    getContext: () => ({ role: state.role, userId: state.user?.id ?? null, page: state.page, employeeId: state.careerSelectedEmployeeId ?? null,
      authEpoch: state.authEpoch, permission: canPage(state, state.page), sectionMode: state.careerSectionMode }),
    execute: (_kind, payload) => { careerActionReturnFocus = null; performConfirmedCareerAction(payload); },
    restoreFocus: restoreCareerActionFocus
  });
}

function restoreCareerActionFocus() {
  const previous = careerActionReturnFocus;
  careerActionReturnFocus = null;
  if (!previous) return;
  const focusTarget = previous.id ? app.querySelector(`#${previous.id}`) :
    [...(app.querySelectorAll?.("[data-action]") || [])].find(element => element.dataset.action === previous.action &&
      Object.entries(previous.data).every(([key, value]) => element.dataset[key] === value));
  focusTarget?.focus({ preventScroll: true });
}

careerActionConfirmation = createCareerConfirmationController();

function requestCareerActionConfirmation(action, target) {
  const isEdit = action === "civil-status-edit" || action === "administrative-status-edit";
  const isDiscard = ["civil-status-close", "administrative-status-close", "navigate", "career-record-link", "page-return"].includes(action);
  if (!careerSectionPages.has(state.page) || state.careerSectionMode !== "form" || (!isEdit && !isDiscard)) return false;
  if (isEdit && ((action === "civil-status-edit" && state.civilStatusPhase !== "review") ||
      (action === "administrative-status-edit" && state.careerAdministrativePhase !== "review"))) return false;
  careerActionReturnFocus = { id: target.id || "", action, data: { ...target.dataset } };
  const opened = careerActionConfirmation.request(isEdit ? "edit" : "discard", { action, page: target.dataset.page,
    employeeId: target.dataset.employeeId, step: target.dataset.step });
  if (!state.careerActionConfirmation) careerActionReturnFocus = null;
  return opened;
}

function switchPresentationRole(role) {
  if (!presentationRoles.includes(role)) return;
  clearTimeout(noticeTimer);
  careerActionConfirmation?.invalidate();
  civilStatus.clear();
  administrativeStatus.clear();
  state = presentationState(role, state.lang);
  civilStatus = createCivilStatusController({ state, draw });
  administrativeStatus = createAdministrativeStatusController({ state, draw });
  careerSections = createCareerSectionController({ state, civilStatus, administrativeStatus, draw });
  careerActionConfirmation = createCareerConfirmationController();
  history.replaceState(null, "", `#${state.role}`);
  draw();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function updatePaperDraft(control) {
  const key = control.dataset?.paperDetail;
  if (!key) return false;
  if (state.page === "newRequest") {
    const type = state.documentCatalog.find(item => item.id === state.formType && item.active !== false);
    if (type?.templateKey) state.documentRequestDetails = updatePaperDetail(type.requestFields, state.documentRequestDetails || {}, key, control.value);
  } else if (state.page === "leaveRequest") {
    const type = state.employeeLeaveCatalog.find(item => item.id === state.employeeLeaveDraft.typeId && item.active === true);
    if (type?.templateKey) state.employeeLeaveDraft.details = updatePaperDetail(type.requestFields, state.employeeLeaveDraft.details || {}, key, control.value);
    state.employeeLeaveError = "";
  }
  return true;
}

function nextLeaveStep() {
  if (state.role !== "employee" || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
  const draft = state.employeeLeaveDraft;
  const type = state.employeeLeaveCatalog.find(item => item.id === draft.typeId && item.active === true);
  if (!type) state.employeeLeaveError = "leaveTypeRequired";
  else if (!isValidLeaveDateRange(draft.startDate, draft.endDate)) state.employeeLeaveError = "leaveDatesInvalid";
  else if (draft.reason.length > 1000) state.employeeLeaveError = "leaveReasonTooLong";
  else {
    const today = new Date().toISOString().slice(0, 10);
    state.employeeLeaveError = type.templateKey ? validatePaperDetails(type.requestFields, draft.details || {}, { today, rejectFuture: true }) : "";
  }
  if (state.employeeLeaveError) { draw(); return; }
  draft.reason = draft.reason.trim();
  state.employeeLeaveStep = 2;
  draw(true);
}

app.addEventListener("change", event => {
  if (state.careerActionConfirmation) return;
  if (updateCareerFilter(state, event.target)) return;
  if (event.target.id === "presentation-role" && presentationRoles.includes(event.target.value)) {
    if (careerSectionPages.has(state.page) && state.careerSectionMode === "form") {
      careerActionReturnFocus = { id: event.target.id, action: "", data: {} };
      if (careerActionConfirmation.request("discard", { action: "presentation-role", page: event.target.value })) {
        if (!state.careerActionConfirmation) careerActionReturnFocus = null;
        return;
      }
      careerActionReturnFocus = null;
    }
    switchPresentationRole(event.target.value);
  } else if (event.target.id === "request-category") {
    if (event.target.value && !state.documentCatalog.some(type => type.kind === event.target.value && type.active !== false)) return;
    state.formKind = event.target.value;
    state.formType = "";
    state.documentRequestDetails = {};
    state.documentSubmitError = "";
    state.formError = false;
    draw();
  } else if (event.target.id === "request-document-type") {
    const type = state.documentCatalog.find(item => item.id === event.target.value && item.active !== false && item.kind === state.formKind);
    if (event.target.value && !type) return;
    state.formType = type?.id || "";
    state.documentRequestDetails = {};
    state.documentSubmitError = "";
    state.formError = false;
    draw();
  } else if (event.target.id === "leave-type") {
    const type = state.employeeLeaveCatalog.find(item => item.id === event.target.value && item.active === true);
    if (event.target.value && !type) return;
    state.employeeLeaveDraft.typeId = type?.id || "";
    state.employeeLeaveDraft.details = {};
    state.employeeLeaveError = "";
    draw();
  } else if (event.target.id === "leave-start-date" || event.target.id === "leave-end-date") {
    state.employeeLeaveDraft[event.target.id === "leave-start-date" ? "startDate" : "endDate"] = event.target.value;
    state.employeeLeaveError = "";
  } else if (event.target.id?.startsWith("civil-")) {
    civilStatus.updateField(event.target.name, event.target.value);
    refreshCareerComputedControls(state, app);
  } else if (event.target.id?.startsWith("administrative-status-")) {
    administrativeStatus.updateField(event.target.name, event.target.value);
    refreshCareerComputedControls(state, app);
  }
});

app.addEventListener("input", event => {
  if (state.careerActionConfirmation) return;
  if (updatePaperDraft(event.target)) return;
  if (updateCareerFilter(state, event.target)) return;
  if (event.target.id === "leave-reason") {
    state.employeeLeaveDraft.reason = event.target.value;
    state.employeeLeaveError = "";
  } else if (event.target.id?.startsWith("civil-")) civilStatus.updateField(event.target.name, event.target.value);
  else if (event.target.id?.startsWith("administrative-status-")) administrativeStatus.updateField(event.target.name, event.target.value);
  refreshCareerComputedControls(state, app);
});

app.addEventListener("click", event => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action } = target.dataset;
  if (state.careerActionConfirmation && !["career-action-cancel", "career-action-confirm"].includes(action)) return;
  if (["language", "menu", "toggle-career-menu", "toggle-career-progression-menu"].includes(action)) {
    careerSections.capture(app.querySelector("#civil-status-form, #administrative-status-form"));
  }
  if (action === "career-action-cancel") {
    careerActionConfirmation.cancel();
  } else if (action === "career-action-confirm") {
    careerActionConfirmation.confirm();
  } else if (requestCareerActionConfirmation(action, target)) {
    return;
  } else if (action === "language" && ["fr", "en", "ar"].includes(target.dataset.lang)) {
    state.lang = target.dataset.lang;
    saveLanguagePreference(state.lang);
    draw();
  } else if (action === "menu") {
    state.menuOpen = !state.menuOpen;
    draw();
  } else if (["toggle-career-menu", "toggle-career-progression-menu"].includes(action)) {
    if (state.role !== "hr" || !canPage(state, "careers")) return;
    const progression = action === "toggle-career-progression-menu";
    if (progression) { state.careerProgressionMenuOpen = !state.careerProgressionMenuOpen; state.careerMenuOpen = false; }
    else { state.careerMenuOpen = !state.careerMenuOpen; state.careerProgressionMenuOpen = false; }
    draw();
    focusCareerMenu(app, progression ? "progression" : "management");
  } else if (action === "career-new-record") {
    careerSections.begin(target.dataset.section);
  } else if (action === "civil-status-edit") {
    civilStatus.edit(target.dataset.step ? Number(target.dataset.step) : 1);
  } else if (action === "civil-status-back") {
    civilStatus.back(app.querySelector("#civil-status-form"));
  } else if (action === "administrative-status-edit") {
    administrativeStatus.edit(target.dataset.step ? Number(target.dataset.step) : 1);
  } else if (action === "administrative-status-back") {
    administrativeStatus.back(app.querySelector("#administrative-status-form"));
  } else if (action === "career-reset-filters") {
    if (!isCareerList(state)) return;
    resetCareerFilters(state);
    loadPresentationPersonnel(state);
    draw();
  } else if (action === "career-open") {
    if (!isCareerList(state)) return;
    const employee = state.careerEmployees.find(item => String(item.id) === target.dataset.employeeId);
    if (!employee) return;
    state.careerSectionMode = "dossier";
    state.careerSelectedEmployeeId = employee.id;
    state.careerDetail = structuredClone(employee);
    state.careerWorkbookContext = { employeeId: employee.id, internalCode: employee.internalCode || "" };
    draw(true);
  } else if (action === "career-back" || action === "reload-careers") {
    if (!canPage(state, state.page) || (state.page !== "careers" && !careerSectionPages.has(state.page))) return;
    state.careerSectionMode = "list";
    loadPresentationPersonnel(state);
    draw();
  } else if (action === "administrative-status-close") {
    if (!["careerInitialSituation", "careerCurrentSituation"].includes(state.page) || !canPage(state, state.page)) return;
    administrativeStatus.clear();
    go(state.page);
  } else if (action === "civil-status-close") {
    if (state.page !== "careerCivilStatus" || !canPage(state, "careerCivilStatus")) return;
    civilStatus.clear();
    go(state.page);
  } else if (action === "navigate") {
    go(target.dataset.page);
  } else if (action === "page-return") {
    go(target.dataset.page);
  } else if (action === "open-request") {
    const request = state.requests.find(item => String(item.id) === target.dataset.id);
    if (request && (state.role !== "employee" || request.employee === "self")) {
      state.selectedId = request.id;
      go("detail");
    }
  } else if (action === "open-leave-request") {
    const request = state.employeeLeaveRequests.find(item => String(item.id) === target.dataset.id);
    if (request && (state.role !== "employee" || request.employeeNumber === state.user.employeeNumber)) {
      state.selectedLeaveId = request.id;
      go("leaveDetail");
    }
  } else if (action === "request-next") {
    const type = state.documentCatalog.find(item => item.id === state.formType && item.kind === state.formKind && item.active !== false);
    if (!type) { state.formError = true; draw(); }
    else {
      const error = type.templateKey ? validatePaperDetails(type.requestFields, state.documentRequestDetails || {}) : "";
      if (error) { state.documentSubmitError = error; draw(); }
      else { state.documentSubmitError = ""; state.step = 2; draw(); }
    }
  } else if (action === "request-back") {
    if (state.step === 2) { state.step = 1; draw(); }
  } else if (action === "leave-next") {
    nextLeaveStep();
  } else if (action === "leave-back") {
    if (state.role === "employee" && state.page === "leaveRequest" && state.employeeLeaveStep === 2) {
      state.employeeLeaveStep = 1;
      state.employeeLeaveError = "";
      draw(true);
    }
  } else if (action === "payroll-open" && state.role === "hr") {
    state.payrollSelectedRecordId = target.dataset.recordId;
    draw();
  } else if (action === "payroll-back" && state.role === "hr") {
    state.payrollSelectedRecordId = null;
    draw();
  } else {
    const destinations = {
      dashboard: "dashboard", "new-request": "newRequest", "leave-request": "leaveRequest",
      "my-requests": "myRequests", "my-leaves": "myLeaves", "document-requests": "myRequests",
      users: "users", "document-catalog": "documentCatalog",
      "leave-types": "leaveTypes", "queue-submitted": "requests", "queue-in_progress": "requests",
      "queue-approved": "requests", requests: "requests"
    };
    if (destinations[action]) go(destinations[action]);
    else readOnlyNotice();
  }
});

app.addEventListener("submit", event => {
  event.preventDefault();
  if (state.careerActionConfirmation) return;
  if (event.target?.id === "career-search-form") {
    if (!isCareerList(state)) return;
    readCareerFilters(state, event.target);
    loadPresentationPersonnel(state);
    draw();
    return;
  }
  if (event.target?.id === "administrative-status-form") {
    administrativeStatus.review(event.target);
    return;
  }
  if (event.target?.id === "civil-status-form") {
    civilStatus.review(event.target);
    return;
  }
  if (event.target?.id === "employee-leave-form") {
    nextLeaveStep();
    return;
  }
  readOnlyNotice();
});

window.addEventListener?.("pagehide", () => {
  careerActionConfirmation.invalidate();
  careerSections.reset();
  draw();
});
app.addEventListener("keydown", event => {
  if (!state.careerActionConfirmation) return;
  if (event.key === "Escape") {
    event.preventDefault();
    careerActionConfirmation.cancel();
  } else if (event.key === "Tab") {
    const controls = [...(app.querySelectorAll?.(".confirm-dialog button:not(:disabled)") || [])];
    if (!controls.length) return;
    if (!controls.includes(document.activeElement)) { event.preventDefault(); controls[0].focus(); }
    else if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
    else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
  }
});
draw();
