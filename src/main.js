import { t, readLanguagePreference, saveLanguagePreference } from "./shared/i18n.js";
import { createTooltips } from "./ui/tooltips.js";
import { render, queueResults } from "./views.js";
import { createEmployeeProfileController } from "./features/employee/profile-controller.js";
import { createActivityController } from "./features/activity/controller.js";
import { createCareerController } from "./features/hr/career-controller.js";
import { createCareerHistoryController } from "./features/hr/career-history-controller.js";
import { careerHistoryPages } from "./features/hr/career-history-api.js";
import { createCareerSupplementController } from "./features/hr/career-supplement-controller.js";
import { careerSupplementPages } from "./features/hr/career-supplement-api.js";
import { createCareerDossierNavigation } from "./features/hr/career-dossier-navigation.js";
import { createCivilStatusController, careerSectionPages } from "./features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "./features/hr/administrative-status-controller.js";
import { updateCareerFilter, readCareerFilters, resetCareerFilters } from "./features/hr/career-registry-filters.js";
import { refreshCareerComputedControls } from "./features/hr/career-calculations.js";
import { createCareerSectionController, isCareerList } from "./features/hr/career-section-controller.js";
import { createCareerRecordController } from "./features/hr/career-record-controller.js";
import { createCareerReferenceManagement } from "./features/admin/career-reference-management.js";
import { createCareerActionConfirmation, careerFormHasUnsavedChanges } from "./features/hr/career-action-confirmation.js";
import { createEmployeeController } from "./features/hr/employee-controller.js";
import { state, rolePages } from "./app/state.js";
import { canPage, hasPermission } from "./app/access.js";
import { createAuthController } from "./features/auth/controller.js";
import { createDocumentController } from "./features/documents/controller.js";
import { createAccessController } from "./features/access/controller.js";
import { createAdminManagement } from "./features/admin/management-controller.js";
import { createLeaveController } from "./features/leaves/controller.js";
import { createEmployeeLeaveController } from "./features/leaves/employee-request-controller.js";
import { createLeaveJourneyController } from "./features/leaves/journey-controller.js";
import { updatePaperDetail } from "./features/documents/paper-fields.js";
import { isPaperJobActive, paperJobKey } from "./features/documents/paper-jobs.js";
import { createNotificationsController } from "./features/notifications/controller.js";
import { createNotificationPanel } from "./features/notifications/panel.js";
import { createManualSignatureController } from "./features/documents/manual-signature.js";
import { catalogResults } from "./features/admin/views.js";
import { leaveResults } from "./features/admin/leave-views.js";
import { userResults } from "./features/access/views.js";
import { createMenuController, createWorkspaceScrolling, focusCareerMenu, setCareerMenuForPage, toggleCareerMenu, careerMenuActions, focusFormStep } from "./ui/navigation.js";
import { rememberPageLocation } from "./app/location.js";
import { createCareerExportController } from "./features/hr/career-export-controller.js";
import { createActionConfirmation } from "./ui/action-confirmation.js";
import { setRequestFailureHandler } from "./api/request.js";
import { createRequestFeedback } from "./ui/request-feedback.js";

state.lang = readLanguagePreference();
const app = document.getElementById("app");
const requestFeedback = createRequestFeedback({ state, root: app });
setRequestFailureHandler(requestFeedback.report);
const tooltips = createTooltips({ root: app });
const workspaceScrolling = createWorkspaceScrolling({ root: app });
const menu = createMenuController({ state, root: app });
let toastTimer;
let requestSearchTimer, leaveSearchTimer, userSearchTimer;
const requestKinds = new Set(["attestation", "certificat", "autre"]);
const auth = createAuthController({ state, draw, go, flash, onAdminSession: () => {
  void access.loadUsers();
  void leaves.loadTypes();
}, onSession: () => { void documents.loadCatalog(); void documents.loadRequests(); void leaveJourney.loadRequests(); void profile.load(); void notifications.load(); startNotificationPolling(); },
  onClearSession: () => { documents.cancelPaperJobPolling(); leaveJourney.cancelPaperJobPolling(); adminManagement.reset(); actionConfirmation.invalidate(); stopNotificationPolling(); notifications.reset(); careerExports.reset(); careerReferences.reset(); careerHistory.reset(); careerSupplements.reset(); careerRecords.reset(); profile.reset(); activity.reset(); } });
window.addEventListener?.("portal:session-expired", () => {
  if (!state.signedIn) return;
  auth.clearSession();
  state.page = "login";
  state.authError = "sessionExpired";
  draw();
});
const documents = createDocumentController({ state, flash, draw });
const access = createAccessController({ state, draw });
const adminManagement = createAdminManagement({ state, draw, reloadUsers: () => access.loadUsers(), reloadCatalog: () => documents.loadCatalog() });
const leaves = createLeaveController({ state, flash, draw });
const employeeLeaves = createEmployeeLeaveController({ state, draw });
const leaveJourney = createLeaveJourneyController({ state, draw });
const employees = createEmployeeController({ state, draw });
const career = createCareerController({ state, draw });
const careerHistory = createCareerHistoryController({ state, draw });
careerHistory.reset();
const careerSupplements = createCareerSupplementController({ state, draw });
careerSupplements.reset();
const civilStatus = createCivilStatusController({ state, draw });
const administrativeStatus = createAdministrativeStatusController({ state, draw });
const careerRecords = createCareerRecordController({ state, civilStatus, administrativeStatus, draw });
const careerDossier = createCareerDossierNavigation({ state, records: careerRecords, history: careerHistory, supplements: careerSupplements });
const careerExports = createCareerExportController({ state, draw });
const careerSections = createCareerSectionController({ state, civilStatus, administrativeStatus, draw, invalidate: career.invalidate, records: careerRecords });
const careerReferences = createCareerReferenceManagement({ state, draw });
const profile = createEmployeeProfileController({ state, draw });
const activity = createActivityController({ state, draw });
const notifications = createNotificationsController({ state, draw });
const notificationPanel = createNotificationPanel({ root: app, state, close: () => notifications.close() });
document.addEventListener?.("click", event => notificationPanel.outside(event));
window.addEventListener?.("resize", () => notificationPanel.position());
window.addEventListener?.("scroll", () => notificationPanel.position(), { passive: true });
const manualSignature = createManualSignatureController({ state, draw,
  refreshDocument: () => documents.refreshSelected(), refreshLeave: () => leaveJourney.refreshSelected() });
let actionReturnFocus = null;
const actionConfirmation = createActionConfirmation({ state, draw,
  getContext: () => ({ epoch: state.authEpoch, userId: state.user?.id, role: state.role,
    signedIn: state.signedIn, page: state.page, selectedId: state.selectedId,
    requestStatus: state.requests.find(item => item.id === state.selectedId)?.status,
    documentFlow: state.documentFlowVersion, type: state.formType, step: state.step,
    leaveFlow: state.employeeLeaveFlowVersion, leaveStep: state.employeeLeaveStep,
    selectedLeaveId: state.selectedLeaveId, leaveDraft: state.employeeLeaveDraft,
    catalogDraft: state.catalogDraft, leaveTypeDraft: state.leaveDraft,
    careerEmployee: state.careerSelectedEmployeeId, careerVersion: state.careerRecordVersion,
    referenceVersion: state.careerReferenceVersion }),
  execute: ({ action, dataset }) => handleActionClick({ target: { closest: () => ({ dataset: { ...dataset, action } }) } }, true),
  restoreFocus: () => {
    const target = actionReturnFocus;
    actionReturnFocus = null;
    if (target?.id) app.querySelector(`#${target.id}`)?.focus({ preventScroll: true });
    else if (target?.action) app.querySelector(`[data-action="${target.action}"]`)?.focus({ preventScroll: true });
  }
});

function captureDialogDrafts() {
  adminManagement.capture(app.querySelector("#management-form"));
  careerSupplements.capture(app.querySelector("#career-supplement-form"));
  careerSections.capture(app.querySelector("#civil-status-form, #administrative-status-form"));
  const catalogForm = app.querySelector("#catalog-form");
  if (state.catalogFormOpen && catalogForm) for (const key of ["kind", "nameFr", "nameEn", "nameAr", "templateLanguage", "templateTitle", "templateBody"]) {
    state.catalogDraft[key] = catalogForm.elements[key]?.value ?? state.catalogDraft[key];
  }
  const leaveForm = app.querySelector("#leave-form");
  if (state.leaveFormOpen && leaveForm) {
    for (const key of ["nameFr", "nameEn", "nameAr", "defaultDays"]) state.leaveDraft[key] = leaveForm.elements[key]?.value ?? state.leaveDraft[key];
    state.leaveDraft.requiresBalance = leaveForm.elements.requiresBalance?.checked ?? state.leaveDraft.requiresBalance;
    if (leaveForm.elements.reason) state.leaveDraft.reason = leaveForm.elements.reason.value;
  }
}

function hasUnsavedEntry() {
  if (adminManagement.dirty()) return true;
  if (state.careerSupplements?.modal === "edit" &&
      JSON.stringify(state.careerSupplements.draft) !== JSON.stringify(state.careerSupplements.baseline)) return true;
  if (careerFormHasUnsavedChanges(state)) return true;
  if (state.page === "newRequest" && state.step < 3 && state.formType) return true;
  if (state.page === "leaveRequest" && state.employeeLeaveStep < 3 &&
      Object.values(state.employeeLeaveDraft || {}).some(value => typeof value === "string" && value)) return true;
  if (state.catalogFormOpen && ["nameFr", "nameEn", "nameAr", "templateTitle", "templateBody"].some(key => state.catalogDraft[key]?.trim())) return true;
  if (state.leaveFormOpen) {
    const draft = state.leaveDraft || {};
    if (draft.editTypeId) {
      const baseline = draft.baseline || {};
      if (draft.nameFr !== baseline.names?.fr || draft.nameEn !== baseline.names?.en || draft.nameAr !== baseline.names?.ar ||
          draft.defaultDays !== baseline.defaultDays || draft.requiresBalance !== baseline.requiresBalance || !!draft.reason?.trim()) return true;
    } else if (["nameFr", "nameEn", "nameAr", "defaultDays"].some(key => String(draft[key] || "").trim())) return true;
  }
  if (state.careerFormOpen && state.careerDraft) return true;
  return !!(state.careerReferenceOpen && state.careerReferenceDraft &&
    (JSON.stringify(state.careerReferenceDraft) !== JSON.stringify(state.careerReferenceActive?.data) || state.careerReferenceReason?.trim()));
}

function requestActionConfirmation(action, target) {
  if (!state.signedIn || state.authBusy || state.documentSubmitBusy || state.employeeLeaveSubmitBusy ||
      state.catalogBusy || state.leaveBusy || state.careerBusy || state.careerReferenceBusy) return false;
  captureDialogDrafts();
  let kind = null;
  if (action === "sign-out") kind = hasUnsavedEntry() ? "discard" : "logout";
  else if ((action === "request-submit" && state.step === 2) ||
      (action === "leave-submit" && state.employeeLeaveStep === 2) || ["take", "approve"].includes(action)) kind = "submit";
  else if ((action === "request-back" && state.step === 2) || (action === "leave-back" && state.employeeLeaveStep === 2)) kind = "back";
  else if ((action === "civil-status-back" && state.civilStatusStep > 1) ||
      (action === "administrative-status-back" && state.careerAdministrativeStep > 1)) kind = "back";
  else if (["edit-career-event", "career-reference-edit"].includes(action)) kind = "edit";
  else if (["cancel-catalog-form", "cancel-leave-form", "career-reference-close", "cancel-career-form"].includes(action) && hasUnsavedEntry()) kind = "discard";
  else if (["navigate", "dashboard", "users", "requests", "my-requests", "my-documents", "new-request", "history",
    "page-return", "leave-request", "my-leaves", "leave-queue", "document-catalog", "leave-types", "new-leave-request"].includes(action) &&
    !careerSectionPages.has(state.page) && hasUnsavedEntry()) kind = "discard";
  if (!kind) return false;
  actionReturnFocus = { id: target.id, action };
  return actionConfirmation.request(kind, { action, dataset: { ...target.dataset } });
}
let notificationTimer;
function stopNotificationPolling() { clearInterval(notificationTimer); notificationTimer = null; }
function startNotificationPolling() {
  stopNotificationPolling();
  if (!notifications.canUse()) return;
  notificationTimer = setInterval(() => {
    if (document.visibilityState === "hidden" || state.notificationsLoading || state.notificationBusyId !== null ||
        state.confirmAction || state.employeeLeaveSubmitBusy ||
        !["dashboard", "myRequests", "myLeaves", "myDocuments"].includes(state.page) ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    void notifications.load();
  }, 60000);
  notificationTimer.unref?.();
}
let careerActionReturnFocus = null;
const careerActionConfirmation = createCareerActionConfirmation({
  state, draw,
  canConfirm: () => state.signedIn && state.role === "hr" && careerSectionPages.has(state.page) &&
    state.careerSectionMode === "form" && canPage(state, state.page) && hasPermission(state, "employees.manage") &&
    !state.authBusy && !state.careerRecordBusy && !state.careerRecordChoosingEmployee && !["loading", "unavailable"].includes(state.careerRecordMode),
  captureDraft: () => careerSections.capture(app.querySelector("#civil-status-form, #administrative-status-form")),
  isDirty: () => careerFormHasUnsavedChanges(state),
  getContext: () => ({ authEpoch: state.authEpoch, signedIn: state.signedIn, userId: state.user?.id ?? null, role: state.role, page: state.page,
    employeeId: state.careerSelectedEmployeeId ?? null, recordVersion: Number(state.careerRecordVersion) || 0,
    sectionMode: state.careerSectionMode, permission: hasPermission(state, "employees.manage") }),
  execute: (_kind, payload) => performConfirmedCareerAction(payload),
  restoreFocus: restoreCareerActionFocus
});

function restoreCareerActionFocus() {
  const previous = careerActionReturnFocus;
  careerActionReturnFocus = null;
  if (!previous) return;
  const focusTarget = previous.id ? app.querySelector(`#${previous.id}`) :
    [...(app.querySelectorAll?.("[data-action]") || [])].find(element => element.dataset.action === previous.action &&
      Object.entries(previous.data).every(([key, value]) => element.dataset[key] === value));
  focusTarget?.focus({ preventScroll: true });
}

let adminEditorOpener = null;
const adminEditorSelector = ".admin-editor-dialog";
const adminEditorControls = 'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], summary';

function draw(focusHeading = false) {
  notificationPanel.capture();
  const oldEditor = app.querySelector(adminEditorSelector);
  const previousControl = document.activeElement;
  const searchSelection = ["management-search", "user-search"].includes(previousControl?.id)
    ? [previousControl.selectionStart, previousControl.selectionEnd, previousControl.selectionDirection] : null;
  const previousScroll = window.scrollY || 0;
  const sidebarScroll = app.querySelector(".sidebar__links")?.scrollTop || 0;
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = `${t(state.lang, "portal")} · ${t(state.lang, "ministry")}`;
  app.innerHTML = render(state);
  requestFeedback.sync();
  tooltips.sync(state.lang);
  adminManagement.restoreCredentials(app.querySelector("#management-form"));
  workspaceScrolling.sync();
  notificationPanel.sync();
  const adminEditor = app.querySelector(adminEditorSelector);
  if (oldEditor && !adminEditor && !state.actionConfirmation) {
    const opener = adminEditorOpener;
    adminEditorOpener = null;
    if (opener) {
      const restored = [...(app.querySelectorAll?.("[data-action]") || [])]
        .find(control => control.dataset.action === opener.action && control.dataset.id === opener.id);
      restored?.focus({ preventScroll: true });
    }
  }

  rememberPageLocation(state);
  const sidebar = app.querySelector(".sidebar__links");
  if (sidebar) sidebar.scrollTop = sidebarScroll;
  if (state.actionConfirmation) {
    app.querySelector('[data-action="action-cancel"]')?.focus({ preventScroll: true });
  } else if (adminEditor?.querySelector) {
    const invalid = adminEditor.querySelector('[aria-invalid="true"]');
    const action = oldEditor?.contains?.(previousControl) && previousControl.dataset?.action;
    const retained = ["management-generate-password", "management-toggle-password"].includes(action)
      ? adminEditor.querySelector(`[data-action="${action}"]`) : null;
    const search = adminEditor.querySelector("#management-search");
    const focus = retained || invalid || search || adminEditor.querySelector("h2");
    focus?.focus({ preventScroll: !invalid || Boolean(retained) });
    if (focus === search && previousControl?.id === search?.id && searchSelection) search.setSelectionRange(...searchSelection);
  } else if (state.careerSupplements?.modal) {
    const control = state.careerSupplements.actionConfirmation
      ? app.querySelector('[data-action="career-supplement-action-confirm"]')
      : state.careerSupplements.confirm ? app.querySelector('[data-action="career-supplement-confirm"]')
      : app.querySelector('.career-supplement-dialog [aria-invalid="true"]') ||
        app.querySelector('.career-supplement-dialog input:not([readonly]):not(:disabled), .career-supplement-dialog select:not(:disabled), .career-supplement-dialog textarea:not(:disabled), .career-supplement-dialog button:not(:disabled)');
    control?.focus({ preventScroll: true });
  } else if (state.careerHistory?.actionConfirmation) {
    app.querySelector('[data-action="career-history-action-confirm"]')?.focus({ preventScroll: true });
  } else if (state.careerHistory?.modal) {
    const control = app.querySelector('.career-history-dialog [aria-invalid="true"]') ||
      (state.careerHistory.confirm ? app.querySelector('[data-action="career-history-confirm"]') :
        app.querySelector('.career-history-dialog form input:not([readonly]):not(:disabled), .career-history-dialog form select:not(:disabled), .career-history-dialog form textarea:not(:disabled)')) ||
      app.querySelector('.career-history-dialog button:not(:disabled)');
    control?.focus({ preventScroll: true });
  } else if (state.careerActionConfirmation) {
    app.querySelector('[data-action="career-action-confirm"]')?.focus({ preventScroll: true });
  } else if (state.manualSignatureTarget) {
    app.querySelector('[data-action="manual-signature-cancel"]')?.focus({ preventScroll: true });
  } else if (state.careerReferenceOpen) {
    app.querySelector('.career-reference-dialog [data-action="career-reference-close"]')?.focus({ preventScroll: true });
  } else if (state.careerFormOpen) {
    const focusTarget = state.careerFormPhase === "confirm" ? '[data-action="edit-career-event"]' :
      state.careerOptionsLoading ? '[data-action="cancel-career-form"]' : "#career-type";
    app.querySelector(focusTarget)?.focus({ preventScroll: true });
  } else if (state.careerRecordConfirm) {
    app.querySelector("#career-record-reason, .confirm-dialog [data-action='career-record-cancel-save']")?.focus({ preventScroll: true });
  } else if (state.catalogConfirmAction || state.leaveConfirmAction) {
    app.querySelector(".confirm-dialog [data-action^='cancel-']")?.focus({ preventScroll: true });
  } else if (state.leaveDecision) {
    app.querySelector('[data-action="cancel-leave-dialog"]')?.focus({ preventScroll: true });
  } else if (state.confirmAction) {
    app.querySelector('[data-action="cancel-confirm"]')?.focus({ preventScroll: true });
  } else if (!focusHeading && state.page === "users" && ["user-search", "user-role"].includes(previousControl?.id)) {
    const filter = document.getElementById(previousControl.id);
    filter?.focus({ preventScroll: true });
    if (searchSelection) filter?.setSelectionRange?.(...searchSelection);
  }
  if (state.catalogRevealTypeId && state.page === "documentCatalog" && !state.catalogLoading &&
      !state.catalogFormOpen && !state.catalogConfirmAction && !state.adminManagement?.mode && !state.actionConfirmation) {
    const row = [...(app.querySelectorAll?.("[data-catalog-type-id]") || [])]
      .find(element => element.dataset.catalogTypeId === state.catalogRevealTypeId);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView?.({ block: "nearest", behavior: "instant" });
      state.catalogRevealTypeId = null;
    }
  }
  if (focusHeading) {
    if (!state.careerRecordConfirm && focusFormStep(app)) return;
    const heading = app.querySelector("main h1");
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    // Keep the dismissed toolbar out of view when switching workspace pages.
    window.scrollTo({ top: state.signedIn ? workspaceScrolling.pageTop(previousScroll) : 0, behavior: "instant" });
  }
}

function go(page) {
  adminManagement.reset();
  const previousPage = state.page;
  clearTimeout(requestSearchTimer); clearTimeout(leaveSearchTimer); clearTimeout(userSearchTimer);
  actionConfirmation.invalidate();
  careerActionConfirmation.invalidate();
  if (state.signedIn && (!rolePages[state.role].has(page) || !canPage(state, page))) return;
  if (!state.signedIn && page !== "login") return;
  if (page !== previousPage) requestFeedback.dismiss();
  documents.cancelPaperJobPolling();
  leaveJourney.cancelPaperJobPolling();
  careerExports.reset();
  if (page !== "history") activity.reset();
  careerSections.reset();
  careerHistory.reset();
  careerSupplements.reset();
  careerReferences.reset();
  setCareerMenuForPage(state, page);
  if (!state.careerMenuOpen) state.careerWorkbookContext = {};
  if (state.page === "newRequest" && page !== "newRequest") {
    state.documentFlowVersion += 1;
    state.documentSubmitBusy = false;
    state.documentSubmitError = "";
  }
  state.employeeSelectedId = null;
  state.employeeDetail = null;
  state.employeeDetailLoading = false;
  state.employeeError = "";
  state.page = page;
  state.notificationsOpen = false;
  state.menuOpen = false;
  state.formError = false;
  state.confirmAction = null;
  state.catalogConfirmAction = null;
  state.catalogConfirmTypeId = null;
  state.catalogFormOpen = false;
  state.leaveConfirmAction = null;
  state.leaveConfirmTypeId = null;
  state.leaveFormOpen = false;
  state.leaveDecision = null;
  state.leaveDecisionReason = "";
  if (page !== "leaveDetail") state.selectedLeaveId = null;
  if (page === "newRequest") {
    state.documentFlowVersion += 1;
    state.documentSubmitBusy = false;
    state.documentSubmitError = "";
    state.step = 1;
    state.formKind = "";
    state.formType = "";
    state.documentRequestDetails = {};
    state.createdId = null;
    state.formError = false;
  }
  if (page === "employees") state.employeePage = 1;
  if (page === "leaveRequest") {
    state.employeeLeaveFlowVersion += 1;
    state.employeeLeaveStep = 1;
    state.employeeLeaveDraft = { typeId: "", startDate: "", endDate: "", reason: "", details: {} };
    state.employeeLeaveCreatedId = null;
    state.employeeLeaveError = "";
    state.employeeLeaveCatalog = [];
    state.employeeLeaveCatalogLoading = false;
    state.employeeLeaveCatalogError = "";
    state.employeeLeaveSubmitBusy = false;
  }
  state.careerCalculationErrors = {};
  draw(true);
  if (page === "newRequest" || page === "documentCatalog") void documents.loadCatalog();
  if (page === "leaveRequest") void employeeLeaves.loadCatalog();
  if (page === "employees") void employees.loadEmployees(1);
  if (page === "profile") void profile.load();
  if (page === "history") void activity.load();
  if (isCareerList(state) && (!careerSectionPages.has(page) || state.presentationMode)) void career.loadEmployees(1);
  if (careerSectionPages.has(page) && !state.presentationMode) void careerRecords.loadList(1);
  if (careerHistoryPages[page]) void careerHistory.loadEmployees(1);
  if (careerSupplementPages[page]) void careerSupplements.loadEmployees(1);
  if (page === "careerTerminationReasons") void careerSupplements.loadReferences();
  if (page === "leaveTypes") void leaves.loadTypes();
  if (page === "myLeaves" || page === "leave") void leaveJourney.loadRequests(previousPage === "leaveDetail" ? state.leaveRequestPage?.page || 1 : 1);
  if (page === "users") void access.loadUsers();
  if (["dashboard", "requests", "myRequests", "myDocuments"].includes(page)) void documents.loadRequests(previousPage === "detail" ? state.documentRequestPage?.page || 1 : 1);
  if (["dashboard", "myDocuments"].includes(page)) void leaveJourney.loadRequests();
}

function performConfirmedCareerAction({ action, page, employeeId, step }) {
  if (action === "civil-status-edit") civilStatus.edit(step ? Number(step) : 1);
  else if (action === "administrative-status-edit") administrativeStatus.edit(step ? Number(step) : 1);
  else if (action === "civil-status-close") {
    if (!canPage(state, "careerCivilStatus") || state.page !== "careerCivilStatus") return;
    if (!state.presentationMode) careerRecords.close();
    else { civilStatus.clear(); go(state.page); }
  } else if (action === "administrative-status-close") {
    if (!["careerInitialSituation", "careerCurrentSituation"].includes(state.page) || !canPage(state, state.page)) return;
    if (!state.presentationMode) careerRecords.close();
    else { administrativeStatus.clear(); go(state.page); }
  } else if (action === "navigate") go(page);
  else if (action === "career-record-link") void careerDossier.openLinked(page, employeeId);
  else if (["dashboard", "users", "requests", "my-requests", "my-documents", "new-request", "history",
    "login", "sign-out", "open-request", "open-leave-request"].includes(action)) {
    if (action === "sign-out") void auth.signOut();
    else if (action === "login") go("login");
    else if (action === "open-request") {
      if (!canPage(state, "detail")) return;
      state.selectedId = Number(employeeId);
      state.confirmAction = null;
      state.page = "detail";
      draw(true);
      void documents.refreshSelected();
    } else if (action === "open-leave-request") {
      const request = state.employeeLeaveRequests.find(item => String(item.id) === String(employeeId));
      if (request && (state.role !== "employee" || request.employeeNumber === state.user.employeeNumber)) {
        state.selectedLeaveId = request.id;
        go("leaveDetail");
        void leaveJourney.refreshSelected();
      }
    } else {
      const destinations = { "my-requests": "myRequests", "my-documents": "myDocuments", "new-request": "newRequest" };
      go(destinations[action] || action);
    }
  } else if (action.startsWith("queue-")) {
    if (!hasPermission(state, "requests.view")) return;
    state.filter = action.slice(6);
    go("requests");
  }
  else if (action === "page-return") {
    if (careerDossier.backToList()) return;
    if (state.page === "detail") go(state.role === "employee" ? "myRequests" : "requests");
    else if (state.page === "leaveDetail") go(state.role === "employee" ? "myLeaves" : "leave");
    else if (careerSectionPages.has(state.page)) go(state.careerSectionMode === "list" ? "dashboard" : state.page);
    else if (state.page !== "dashboard" && !state.employeeLeaveSubmitBusy) go("dashboard");
  }
}

function requestCareerActionConfirmation(action, target) {
  const isEdit = action === "civil-status-edit" || action === "administrative-status-edit";
  const isDiscard = ["civil-status-close", "administrative-status-close", "navigate", "career-record-link", "page-return",
    "dashboard", "users", "requests", "my-requests", "my-documents", "new-request", "history",
    "login", "sign-out", "open-request", "open-leave-request"].includes(action) || action.startsWith("queue-");
  if (!careerSectionPages.has(state.page) || state.careerSectionMode !== "form" || (!isEdit && !isDiscard)) return false;
  if (isEdit && ((action === "civil-status-edit" && state.civilStatusPhase !== "review") ||
      (action === "administrative-status-edit" && state.careerAdministrativePhase !== "review"))) return false;
  const kind = isEdit ? "edit" : "discard";
  careerActionReturnFocus = { id: target.id || "", action, data: { ...target.dataset } };
  const opened = careerActionConfirmation.request(kind, { action, page: target.dataset.page,
    employeeId: target.dataset.employeeId ?? target.dataset.id, step: target.dataset.step });
  if (!state.careerActionConfirmation) careerActionReturnFocus = null;
  return opened;
}

function selectedRequestType() {
  return state.documentCatalog.find(type => type.id === state.formType &&
    type.kind === state.formKind && requestKinds.has(type.kind) && type.active !== false);
}

function flash(key) {
  clearTimeout(toastTimer);
  state.toast = key;
  draw();
  toastTimer = setTimeout(() => { state.toast = ""; draw(); }, 3400);
}

function clearPaperIssueDraft(kind, requestId) {
  const key = paperJobKey(kind, requestId);
  const job = state.paperJobs?.[key];
  if (state.paperIssueDraftKey === key && (isPaperJobActive(job) || job?.status === "failed")) return;
  state.paperIssueDraft = {};
  state.paperIssueDraftKey = null;
  state.paperReviewConfirmed = false;
}

async function openNotification(id) {
  const notice = state.notifications.find(item => String(item.id) === String(id));
  if (!notice || !notifications.canUse()) return;
  const epoch = state.authEpoch;
  if (!await notifications.markRead(id) || state.authEpoch !== epoch || !notifications.canUse()) return;
  notifications.close();
  if (notice.entityType === "DOCUMENT_REQUEST") {
    state.selectedId = Number(notice.entityId);
    go("detail");
    await documents.refreshSelected();
  } else {
    state.selectedLeaveId = Number(notice.entityId);
    go("leaveDetail");
    await leaveJourney.refreshSelected();
  }
}

function handleActionClick(event, confirmed = false) {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if (action === "dismiss-request-failure") { requestFeedback.dismiss(); return; }
  if (action === "action-confirm") { void actionConfirmation.confirm(); return; }
  if (action === "action-cancel") { actionConfirmation.cancel(); return; }
  if (state.actionConfirmation) return;
  if (["create-user-account", "edit-document-template", "edit-shared-letterhead", "show-catalog-form", "show-leave-form", "edit-leave-type"].includes(action) &&
      !app.querySelector(adminEditorSelector)) adminEditorOpener = { action, id: target.dataset.id };
  if (adminManagement.handle(action, target, app.querySelector("#management-form"))) return;
  if (action === "template-insert-field") { adminManagement.insertToken(target.dataset.key, target.closest("form")); return; }
  if (state.adminManagement?.mode && action !== "language") return;
  if (careerSupplements.handleAction(action, target, app.querySelector("#career-supplement-form"))) return;
  if (state.careerSupplements?.modal && !["language"].includes(action)) return;
  if (careerHistory.handleAction(action, target, app.querySelector("#career-history-form"))) return;
  if (state.careerHistory?.modal && !["language"].includes(action)) return;
  if (state.manualSignatureTarget && !["manual-signature-confirm", "manual-signature-cancel"].includes(action)) return;
  if (state.careerExportAction && !["career-export-confirm", "career-export-cancel"].includes(action)) return;
  if (state.careerExportBusy && action.startsWith("career-")) return;
  if (state.careerReferenceOpen && !action.startsWith("career-reference-")) return;
  if (state.catalogConfirmAction && !["cancel-catalog-confirm", "confirm-catalog-action"].includes(action)) return;
  if (state.catalogFormOpen && !state.catalogConfirmAction && !["cancel-catalog-form", "show-existing-catalog-type"].includes(action)) return;
  if (state.leaveConfirmAction && !["cancel-leave-confirm", "confirm-leave-action"].includes(action)) return;
  if (state.leaveFormOpen && !state.leaveConfirmAction && !["cancel-leave-form", "language"].includes(action)) return;
  if (state.leaveDecision && !["cancel-leave-dialog", "confirm-leave-decision", "confirm-leave-allocation", "confirm-leave-issue", "check-paper-job"].includes(action)) return;
  if (state.careerRecordConfirm && !["career-record-cancel-save", "career-record-confirm-save"].includes(action)) return;
  if (state.careerActionConfirmation && !["career-action-cancel", "career-action-confirm"].includes(action)) return;
  if (state.careerBusy) return;
  if (state.careerFormOpen && !["cancel-career-form", "confirm-career-event", "reload-career-options", "edit-career-event"].includes(action)) return;
  if (!confirmed && requestActionConfirmation(action, target)) return;
  if (["language", "menu", ...Object.keys(careerMenuActions)].includes(action)) {
    careerSupplements.capture(app.querySelector("#career-supplement-form"));
    careerHistory.capture(app.querySelector("#career-history-form"));
    careerSections.capture(app.querySelector("#civil-status-form, #administrative-status-form"));
  }
  if (action === "manual-signature-open") {
    manualSignature.open(target.dataset.kind, target.dataset.id);
  } else if (action === "manual-signature-confirm") {
    void manualSignature.confirm();
  } else if (action === "manual-signature-cancel") {
    manualSignature.close();
  } else if (action === "notification-toggle") {
    notifications.toggle();
  } else if (action === "notification-close") {
    notifications.close();
  } else if (action === "notification-open") {
    void openNotification(target.dataset.id);
  } else if (action === "career-export-request") {
    careerExports.requestExport();
  } else if (action === "career-print-request") {
    careerExports.requestPrint();
  } else if (action === "career-export-confirm") {
    void careerExports.confirm();
  } else if (action === "career-export-cancel") {
    careerExports.cancel();
  } else if (action === "career-action-cancel") {
    careerActionConfirmation.cancel();
  } else if (action === "career-action-confirm") {
    careerActionConfirmation.confirm();
  } else if (!confirmed && requestCareerActionConfirmation(action, target)) {
    return;
  } else if (action === "career-reference-open") {
    void careerReferences.open();
  } else if (action === "career-reference-close") {
    careerReferences.close();
  } else if (action === "career-reference-reload") {
    void careerReferences.reload();
  } else if (action === "career-reference-table") {
    careerReferences.selectTable(target.dataset.table);
  } else if (action === "career-reference-edit") {
    careerReferences.edit();
  } else if (action === "career-reference-confirm") {
    void careerReferences.confirm();
  } else if (action === "toggle-password") {
    const field = target.dataset.field;
    if (state.signedIn || state.page !== "login" || field !== "password") return;
    const password = app.querySelector(`#${field}`);
    if (!password) return;
    const visible = password.type === "password";
    password.type = visible ? "text" : "password";
    target.setAttribute("aria-pressed", String(visible));
    const label = t(state.lang, visible ? "hidePassword" : "showPassword");
    target.setAttribute("aria-label", label);
    target.setAttribute("title", label);
  } else if (action === "language") {
    if (!["fr", "en", "ar"].includes(target.dataset.lang)) return;
    adminManagement.capture(app.querySelector("#management-form"));
    state.lang = target.dataset.lang;
    saveLanguagePreference(state.lang);
    draw();
  } else if (action === "menu") {
    menu.toggle();
  } else if (Object.hasOwn(careerMenuActions, action)) {
    if (!state.signedIn || state.role !== "hr" || !canPage(state, "careers")) return;
    const section = careerMenuActions[action];
    toggleCareerMenu(state, section);
    draw();
    focusCareerMenu(app, section);
  } else if (action === "career-new-record") {
    careerSections.begin(target.dataset.section);
  } else if (action === "career-record-save") {
    careerRecords.requestSave();
  } else if (action === "career-record-confirm-save") {
    void careerRecords.confirmSave();
  } else if (action === "career-record-cancel-save") {
    careerRecords.cancelConfirmation();
  } else if (action === "career-record-choose-employee") {
    void careerRecords.chooseCivilEmployee(target.dataset.employeeId);
  } else if (action === "career-record-choice-page") {
    if (!/^\d+$/u.test(target.dataset.page || "")) return;
    void careerRecords.loadCivilChoices(Number(target.dataset.page));
  } else if (action === "career-record-link") {
    void careerDossier.openLinked(target.dataset.page, target.dataset.employeeId);
  } else if (action === "civil-status-registry-lookup") {
    void civilStatus.lookupRegistry(app.querySelector("#civil-status-form"));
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
    if (careerSectionPages.has(state.page) && !state.presentationMode) void careerRecords.loadList(1);
    else void career.loadEmployees(1);
  } else if (action === "administrative-status-close") {
    if (!["careerInitialSituation", "careerCurrentSituation"].includes(state.page) || !canPage(state, state.page)) return;
    if (!state.presentationMode) careerRecords.close();
    else { administrativeStatus.clear(); go(state.page); }
  } else if (action === "civil-status-close") {
    if (!canPage(state, "careerCivilStatus") || state.page !== "careerCivilStatus") return;
    if (!state.presentationMode) careerRecords.close();
    else { civilStatus.clear(); go(state.page); }
  } else if (action === "navigate") {
    go(target.dataset.page);
  } else if (action === "reload-document-requests") {
    void documents.loadRequests();
  } else if (action === "reload-leave-requests") {
    void leaveJourney.loadRequests();
  } else if (action === "page-return") {
    if (careerDossier.backToList()) return;
    if (state.page === "detail") go(state.role === "employee" ? "myRequests" : "requests");
    else if (state.page === "leaveDetail") go(state.role === "employee" ? "myLeaves" : "leave");
    else if (careerSectionPages.has(state.page)) go(state.careerSectionMode === "list" ? "dashboard" : state.page);
    else if (state.page !== "dashboard" && !state.employeeLeaveSubmitBusy) go("dashboard");
  } else if (action === "career-open") {
    if (careerSectionPages.has(state.page) && !state.presentationMode) void careerRecords.open(target.dataset.employeeId);
    else void career.openEmployee(target.dataset.employeeId);
  } else if (action === "career-back") {
    career.backToList();
  } else if (action === "career-page") {
    if (!/^\d+$/u.test(target.dataset.page || "")) return;
    if (careerSectionPages.has(state.page) && !state.presentationMode) void careerRecords.loadList(Number(target.dataset.page));
    else void career.loadEmployees(Number(target.dataset.page));
  } else if (action === "show-career-form") {
    career.beginEvent();
  } else if (action === "cancel-career-form") {
    career.cancelEvent();
  } else if (action === "confirm-career-event") {
    void career.confirmEvent();
  } else if (action === "edit-career-event") {
    career.editEvent();
  } else if (action === "reload-career-options") {
    void career.loadOptions();
  } else if (action === "reload-careers") {
    if (careerSectionPages.has(state.page) && !state.presentationMode) void careerRecords.loadList();
    else if (state.careerSelectedEmployeeId !== null) void career.openEmployee(state.careerSelectedEmployeeId);
    else void career.loadEmployees();
  } else if (action === "reload-activity") {
    void activity.load();
  } else if (action === "activity-page") {
    if (/^[1-9]\d*$/u.test(target.dataset.page || "")) void activity.load(Number(target.dataset.page));
  } else if (action === "employee-open") {
    void employees.openEmployee(target.dataset.employeeId);
  } else if (action === "employee-back") {
    employees.backToList();
  } else if (action === "employee-history-page") {
    if (/^[1-9]\d*$/u.test(target.dataset.page || "")) void employees.loadHistoryPage(target.dataset.kind, Number(target.dataset.page));
  } else if (action === "employee-page") {
    if (!/^\d+$/u.test(target.dataset.page || "")) return;
    void employees.loadEmployees(Number(target.dataset.page));
  } else if (action === "reload-employees") {
    if (state.employeeSelectedId !== null) void employees.openEmployee(state.employeeSelectedId);
    else void employees.loadEmployees();
  } else if (action === "sign-out") {
    void auth.signOut();
  } else if (action === "reload-users") {
    void access.loadUsers();
  } else if (action === "reload-catalog") {
    void documents.loadCatalog();
  } else if (action === "show-catalog-form") {
    if (!state.signedIn || state.page !== "documentCatalog" || state.catalogLoading || !hasPermission(state, "catalog.manage")) return;
    state.catalogFormOpen = true;
    state.catalogError = "";
    state.catalogDuplicateTypeId = null;
    draw();
  } else if (action === "cancel-catalog-form") {
    state.catalogFormOpen = false;
    state.catalogDraft = { kind: "attestation", nameFr: "", nameEn: "", nameAr: "" };
    state.catalogError = "";
    draw();
  } else if (action === "show-existing-catalog-type") {
    documents.showExistingCatalogType();
  } else if (action === "delete-catalog-type") {
    documents.prepareCatalogRetirement(target.dataset.id);
  } else if (action === "cancel-catalog-confirm") {
    documents.cancelCatalogConfirmation();
  } else if (action === "confirm-catalog-action") {
    void documents.confirmCatalogAction();
  } else if (action === "reload-leave-types") {
    void leaves.loadTypes();
  } else if (action === "reload-employee-leave-types") {
    void employeeLeaves.loadCatalog();
  } else if (action === "show-leave-form") {
    if (!state.signedIn || state.page !== "leaveTypes" || state.leaveLoading || !hasPermission(state, "leave_types.manage")) return;
    state.leaveFormOpen = true;
    state.leaveDraft = { nameFr: "", nameEn: "", nameAr: "", defaultDays: "", requiresBalance: true };
    state.leaveError = "";
    draw();
  } else if (action === "edit-leave-type") {
    leaves.prepareEditing(target.dataset.id);
  } else if (action === "cancel-leave-form") {
    leaves.cancelForm();
  } else if (action === "delete-leave-type") {
    leaves.prepareRetirement(target.dataset.id);
  } else if (action === "cancel-leave-confirm") {
    leaves.cancelConfirmation();
  } else if (action === "confirm-leave-action") {
    void leaves.confirmAction().then(() => {
      if (!state.leaveRevealTypeId || state.page !== "leaveTypes" || state.leaveFormOpen || state.leaveConfirmAction) return;
      const row = [...(app.querySelectorAll?.("[data-leave-type-id]") || [])]
        .find(element => element.dataset.leaveTypeId === state.leaveRevealTypeId);
      if (row) {
        row.focus({ preventScroll: true });
        row.scrollIntoView?.({ block: "nearest", behavior: "instant" });
        state.leaveRevealTypeId = null;
      }
    });
  } else if (action === "document-catalog") {
    go("documentCatalog");
  } else if (action === "leave-types") {
    go("leaveTypes");
  } else if (action === "my-leaves") {
    go("myLeaves");
  } else if (action === "leave-queue") {
    go("leave");
  } else if (action === "leave-request") {
    go("leaveRequest");
  } else if (action === "open-leave-request") {
    if (!canPage(state, "leaveDetail")) return;
    const id = Number(target.dataset.id);
    if (!state.employeeLeaveRequests.some(item => item.id === id)) return;
    state.selectedLeaveId = id;
    go("leaveDetail");
    void leaveJourney.refreshSelected();
  } else if (action === "show-leave-approve" || action === "show-leave-reject" || action === "show-leave-allocate") {
    leaveJourney.openDialog({ "show-leave-approve": "approve", "show-leave-reject": "reject",
      "show-leave-allocate": "allocate" }[action]);
  } else if (action === "cancel-leave-dialog") {
    leaveJourney.closeDialog();
  } else if (action === "confirm-leave-decision") {
    void leaveJourney.decide();
  } else if (action === "confirm-leave-allocation") {
    void leaveJourney.allocate();
  } else if (action === "show-leave-issue") {
    leaveJourney.openDialog("issue");
  } else if (action === "confirm-leave-issue") {
    void leaveJourney.issue();
  } else if (action === "download-leave-paper") {
    void leaveJourney.downloadLeavePaper(Number(target.dataset.id));
  } else if (["dashboard", "users", "requests", "my-requests", "my-documents", "new-request", "history"].includes(action)) {
    const destinations = {
      "my-requests": "myRequests", "my-documents": "myDocuments", "new-request": "newRequest"
    };
    go(destinations[action] || action);
  } else if (action.startsWith("queue-")) {
    if (!hasPermission(state, "requests.view")) return;
    state.filter = action.slice(6);
    go("requests");
  } else if (action === "open-request") {
    if (!canPage(state, "detail")) return;
    state.selectedId = Number(target.dataset.id);
    state.page = "detail";
    state.confirmAction = null;
    draw(true);
    void documents.refreshSelected();
  } else if (action === "request-next") {
    if (state.step !== 1) return;
    if (!selectedRequestType() || state.catalogLoading || state.catalogError) { state.formError = true; draw(); return; }
    if (!documents.validateRequestDetails()) { draw(); return; }
    state.formError = false;
    state.step = 2;
    draw(true);
  } else if (action === "request-back") {
    if (state.step !== 2) return;
    state.step = 1;
    draw(true);
  } else if (action === "request-submit") {
    if (!state.signedIn || state.step !== 2 || !hasPermission(state, "requests.create")) return;
    if (!selectedRequestType() || state.catalogLoading || state.catalogError) {
      state.step = 1;
      state.formKind = "";
      state.formType = "";
      state.formError = true;
      draw(true);
      return;
    }
    void documents.submitRequest(state.formType);
  } else if (action === "request-page") {
    const page = Number(target.dataset.page);
    const kind = target.dataset.kind;
    const meta = kind === "user" ? state.accessUserPage : kind === "document" ? state.documentRequestPage : state.leaveRequestPage;
    if (!Number.isSafeInteger(page) || page < 1 || !meta || page > meta.pageCount) return;
    if (kind === "document" && ["requests", "myRequests", "myDocuments"].includes(state.page)) void documents.loadRequests(page);
    else if (kind === "leave" && ["leave", "myLeaves", "myDocuments"].includes(state.page)) void leaveJourney.loadRequests(page);
    else if (kind === "user" && state.page === "users") void access.loadUsers(page);
  } else if (action === "leave-next") {
    employeeLeaves.next();
  } else if (action === "leave-back") {
    employeeLeaves.back();
  } else if (action === "leave-submit") {
    void employeeLeaves.submit();
  } else if (action === "new-leave-request") {
    employeeLeaves.startNewRequest();
  } else if (action === "take") {
    documents.transition("in_progress");
  } else if (action === "approve") {
    documents.transition("approved");
  } else if (action === "show-reject") {
    state.confirmAction = "reject";
    state.rejectReason = "";
    state.formError = false;
    draw();
    app.querySelector("#reject-reason")?.focus();
  } else if (action === "show-issue") {
    const request = state.requests.find(item => item.id === state.selectedId);
    if (!request || request.status !== "approved" || !hasPermission(state, "documents.issue")) return;
    const key = paperJobKey("document", request.id);
    const job = state.paperJobs?.[key] || request.generationJob;
    if (state.paperIssueDraftKey !== key || job?.status !== "failed") {
      state.paperIssueDraft = { ...(request.paperData || {}) };
      state.paperReviewConfirmed = false;
      state.paperIssueDraftKey = key;
    }
    state.documentSubmitError = "";
    state.confirmAction = "issue";
    draw();
  } else if (action === "cancel-confirm") {
    const wasIssuing = state.confirmAction === "issue";
    state.confirmAction = null;
    state.rejectReason = "";
    state.formError = false;
    if (wasIssuing) clearPaperIssueDraft("document", state.selectedId);
    else {
      state.paperIssueDraft = {};
      state.paperIssueDraftKey = null;
      state.paperReviewConfirmed = false;
    }
    state.documentSubmitError = "";
    draw();
  } else if (action === "check-paper-job") {
    if (target.dataset.kind === "document") void documents.refreshSelected();
    else if (target.dataset.kind === "leave") void leaveJourney.refreshSelected();
  } else if (action === "confirm-reject") {
    if (!state.rejectReason.trim()) {
      state.formError = true;
      draw();
      app.querySelector("#reject-reason")?.focus();
    } else documents.transition("rejected", state.rejectReason.trim());
  } else if (action === "confirm-issue") {
    documents.transition("issued");
  } else if (action === "download") {
    documents.downloadDemo(Number(target.dataset.id));
  }
}
app.addEventListener("click", event => handleActionClick(event));

app.addEventListener("change", event => {
  if (event.target.closest?.("#management-form")) {
    adminManagement.capture(event.target.form);
    if (event.target.name !== "templateLanguage") return;
  }
  if (event.target.name === "templateLanguage" && event.target.closest?.("#management-form, #catalog-form")) {
    const language = event.target.value;
    for (const name of ["templateTitle", "templateBody"]) {
      const input = event.target.form.elements.namedItem(name);
      input.lang = language;
      input.dir = language === "ar" ? "rtl" : "ltr";
    }
    return;
  }
  if (event.target.closest?.("#career-supplement-form")) { careerSupplements.capture(event.target.form); return; }
  if (state.actionConfirmation) return;
  if (event.target.closest?.("#career-history-form")) {
    careerHistory.capture(event.target.form);
    if (event.target.tagName === "SELECT") {
      const id = event.target.id;
      draw();
      document.getElementById(id)?.focus({ preventScroll: true });
    }
    return;
  }
  if (updatePaperInput(event.target)) return;
  if (updateCareerReferenceInput(event.target)) return;
  if (event.target.id === "career-reference-row") {
    careerReferences.selectRow(event.target.value);
    return;
  }
  if (updateCareerFilter(state, event.target)) return;
  if (event.target.id?.startsWith("administrative-status-")) {
    administrativeStatus.updateField(event.target.name, event.target.value);
    refreshCareerComputedControls(state, app);
    return;
  }
  if (event.target.id?.startsWith("civil-")) {
    updateCivilStatusInput(event.target);
    return;
  }
  if (event.target.id === "leave-type") {
    employeeLeaves.chooseType(event.target.value);
    app.querySelector("#leave-type")?.focus({ preventScroll: true });
  } else if (event.target.id === "leave-start-date" || event.target.id === "leave-end-date") {
    employeeLeaves.updateField(event.target.id === "leave-start-date" ? "startDate" : "endDate", event.target.value);
    const endDate = app.querySelector("#leave-end-date");
    if (endDate) endDate.value = state.employeeLeaveDraft.endDate;
  } else if (event.target.id === "leave-request-status") {
    state.leaveRequestStatus = event.target.value;
    if (state.leaveRequestPage) void leaveJourney.loadRequests(); else draw();
  } else if (event.target.id === "leave-allocation-year") {
    state.leaveAllocationYear = event.target.value;
  } else if (event.target.id === "request-category") {
    const value = event.target.value;
    if (value && (!requestKinds.has(value) || !state.documentCatalog.some(type => type.kind === value && type.active !== false))) return;
    if (state.formKind === value) return;
    state.formKind = value;
    state.formType = "";
    state.documentRequestDetails = {};
    state.formError = false;
    draw();
    app.querySelector("#request-category")?.focus({ preventScroll: true });
  } else if (event.target.name === "documentType") {
    const value = event.target.value;
    if (!value) {
      state.formType = "";
      state.documentRequestDetails = {};
      state.formError = false;
      state.documentSubmitError = "";
      draw();
      app.querySelector("#request-document-type")?.focus({ preventScroll: true });
      return;
    }
    const type = state.documentCatalog.find(item => item.id === value && item.active !== false && item.kind === state.formKind);
    if (!type) return;
    state.formType = value;
    state.documentRequestDetails = {};
    state.formError = false;
    state.documentSubmitError = "";
    draw();
    app.querySelector("#request-document-type")?.focus({ preventScroll: true });
  } else if (event.target.id === "queue-status") {
    state.filter = event.target.value;
    if (state.documentRequestPage) void documents.loadRequests();
    else document.getElementById("queue-results").innerHTML = queueResults(state);
  } else if (event.target.id === "user-role") {
    state.userRole = event.target.value;
    if (state.accessUserPage) void access.loadUsers();
    else document.getElementById("user-results").innerHTML = userResults(state);
  } else if (event.target.id === "catalog-kind-filter" || event.target.id === "catalog-status") {
    if (event.target.id === "catalog-kind-filter") state.catalogKindFilter = event.target.value;
    else state.catalogStatusFilter = event.target.value;
    document.getElementById("catalog-results").innerHTML = catalogResults(state);
  } else if (event.target.id === "leave-status") {
    state.leaveStatusFilter = event.target.value;
    document.getElementById("leave-results").innerHTML = leaveResults(state);
  } else if (event.target.name && ["effectiveDate", "decisionNumber", "decisionDate", "description", "directionId", "positionId", "gradeId", "type"].includes(event.target.name)) {
    career.updateDraft(event.target.name, event.target.value);
  }
});

app.addEventListener("submit", async event => {
  if (event.target.id === "management-employee-search") {
    event.preventDefault(); adminManagement.capture(app.querySelector("#management-form"));
    void adminManagement.loadEmployees(1, event.target.elements.q.value); return;
  }
  if (event.target.id === "management-form") { event.preventDefault(); adminManagement.review(event.target); return; }
  if (event.target.id === "career-supplement-search") {
    event.preventDefault();
    state.careerSupplements.search = String(event.target.elements.search.value || "").trim().slice(0, 100);
    void careerSupplements.loadEmployees(1); return;
  }
  if (event.target.id === "career-supplement-form") { event.preventDefault(); careerSupplements.review(event.target); return; }
  if (state.actionConfirmation) { event.preventDefault(); return; }
  if (event.target.id === "activity-search-form" && state.signedIn && state.role === "admin" && canPage(state, "history")) {
    event.preventDefault();
    const fields = event.target.elements;
    activity.setFilters({ q: fields.search.value, action: fields.action.value, from: fields.from.value,
      to: fields.to.value, status: fields.status.value });
    void activity.load(1);
    return;
  }
  if (event.target.id === "career-history-search") {
    event.preventDefault();
    state.careerHistory.search = String(event.target.elements.search.value || "").trim().slice(0, 100);
    void careerHistory.loadEmployees(1);
    return;
  }
  if (event.target.id === "career-history-form") { event.preventDefault(); careerHistory.review(event.target); return; }
  if (state.careerActionConfirmation) { event.preventDefault(); return; }
  if (event.target.id === "career-reference-form") {
    event.preventDefault();
    careerReferences.review(event.target);
    return;
  }
  if (event.target.id === "administrative-status-form") {
    event.preventDefault();
    administrativeStatus.review(event.target);
    return;
  }
  if (event.target.id === "civil-status-form") {
    event.preventDefault();
    civilStatus.review(event.target);
    return;
  }
  if (event.target.id === "employee-leave-form") {
    event.preventDefault();
    employeeLeaves.next();
    return;
  }
  if (event.target.id === "employee-search-form" && state.signedIn && state.role === "hr" && state.page === "employees" && canPage(state, "employees")) {
    event.preventDefault();
    void employees.loadEmployees(1);
    return;
  }
  if (event.target.id === "career-search-form" && isCareerList(state)) {
    event.preventDefault();
    readCareerFilters(state, event.target);
    if (careerSectionPages.has(state.page) && !state.presentationMode) void careerRecords.loadList(1);
    else void career.loadEmployees(1);
    return;
  }
  if (event.target.id === "career-civil-choice-search" && state.careerRecordChoosingEmployee && state.signedIn && state.role === "hr") {
    event.preventDefault();
    state.careerChooseSearch = event.target.querySelector("#career-civil-choice-q")?.value?.trim().slice(0, 100) || "";
    void careerRecords.loadCivilChoices(1);
    return;
  }
  if (event.target.id === "career-event-form") {
    event.preventDefault();
    career.prepareEvent(event.target);
    return;
  }
  if (event.target.id === "catalog-form") {
    event.preventDefault();
    documents.prepareCatalogType(event.target);
    return;
  }
  if (event.target.id === "leave-form") {
    event.preventDefault();
    leaves.prepareType(event.target);
    return;
  }
  if (event.target.id !== "login-form") return;
  event.preventDefault();
  await auth.submitLogin(event.target);
});

function updateCareerReferenceInput(control) {
  if (control.dataset?.referenceTable) {
    careerReferences.updateField(control.dataset.referenceTable, control.dataset.referenceRow,
      control.dataset.referenceField, control.value, control.dataset.referenceIndex);
    return true;
  }
  if (["careerReferenceSource", "careerReferenceReason", "careerReferenceEffectiveFrom"].includes(control.name)) {
    careerReferences.updateMetadata(control.name, control.value);
    return true;
  }
  return false;
}

function updatePaperInput(control) {
  if (control.id === "paper-review-confirmed" && state.signedIn && state.role === "hr") {
    state.paperReviewConfirmed = control.checked;
    return true;
  }
  const key = control.dataset?.paperDetail;
  if (!key) return false;
  if (state.signedIn && state.role === "hr" &&
      (state.confirmAction === "issue" || state.leaveDecision === "issue")) {
    const request = state.leaveDecision === "issue" ? state.employeeLeaveRequests.find(item => item.id === state.selectedLeaveId) :
      state.requests.find(item => item.id === state.selectedId);
    state.paperIssueDraft = updatePaperDetail(request?.issueFields, state.paperIssueDraft, key, control.value);
  } else if (state.page === "leaveRequest") employeeLeaves.updateDetail(key, control.value);
  else if (state.page === "newRequest") documents.updateRequestDetail(key, control.value);
  return true;
}

function updateCivilStatusInput(control) {
  const status = state.civilStatusRegistry;
  civilStatus.updateField(control.name, control.value);
  if (state.civilStatusRegistry !== status) {
    const { selectionStart, selectionEnd, selectionDirection } = control;
    draw();
    const input = document.getElementById(control.id);
    input?.focus({ preventScroll: true });
    if (selectionStart !== null) input?.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  }
  refreshCareerComputedControls(state, app);
}

app.addEventListener("compositionend", event => {
  if (event.target.id === "management-search") adminManagement.queueEmployeeSearch(event.target.value);
});

app.addEventListener("input", event => {
  if (event.target.id === "management-search") {
    if (!event.isComposing) adminManagement.queueEmployeeSearch(event.target.value);
    return;
  }
  if (event.target.closest?.("#management-form")) { adminManagement.capture(event.target.form); return; }
  if (event.target.closest?.("#career-supplement-form")) { careerSupplements.capture(event.target.form); return; }
  if (state.actionConfirmation) return;
  if (event.target.closest?.("#career-history-form")) { careerHistory.capture(event.target.form); return; }
  if (updatePaperInput(event.target)) return;
  if (state.careerActionConfirmation) return;
  if (updateCareerReferenceInput(event.target)) return;
  if (updateCareerFilter(state, event.target)) return;
  if (event.target.id?.startsWith("administrative-status-")) {
    administrativeStatus.updateField(event.target.name, event.target.value);
    refreshCareerComputedControls(state, app);
    return;
  }
  if (event.target.id?.startsWith("civil-")) {
    updateCivilStatusInput(event.target);
    return;
  }
  if (event.target.id === "queue-search") {
    state.search = event.target.value;
    if (state.documentRequestPage) {
      clearTimeout(requestSearchTimer);
      const epoch = state.authEpoch;
      requestSearchTimer = setTimeout(() => { if (state.authEpoch === epoch && state.page === "requests") void documents.loadRequests(); }, 250);
    } else document.getElementById("queue-results").innerHTML = queueResults(state);
  } else if (event.target.id === "employee-search" && state.signedIn && state.role === "hr" && state.page === "employees" && canPage(state, "employees")) {
    state.employeeSearch = event.target.value;
  } else if (event.target.id === "user-search") {
    state.userSearch = event.target.value;
    if (state.accessUserPage) {
      clearTimeout(userSearchTimer);
      const epoch = state.authEpoch;
      userSearchTimer = setTimeout(() => { if (state.authEpoch === epoch && state.page === "users") void access.loadUsers(); }, 250);
    } else document.getElementById("user-results").innerHTML = userResults(state);
  } else if (event.target.id === "catalog-search") {
    state.catalogSearch = event.target.value;
    document.getElementById("catalog-results").innerHTML = catalogResults(state);
  } else if (event.target.id === "leave-search") {
    state.leaveSearch = event.target.value;
    document.getElementById("leave-results").innerHTML = leaveResults(state);
  } else if (event.target.id === "leave-reason") {
    employeeLeaves.updateField("reason", event.target.value);
  } else if (event.target.id === "leave-request-search") {
    state.leaveRequestSearch = event.target.value;
    if (state.leaveRequestPage) {
      clearTimeout(leaveSearchTimer);
      const epoch = state.authEpoch;
      leaveSearchTimer = setTimeout(() => { if (state.authEpoch === epoch && ["leave", "myLeaves"].includes(state.page)) void leaveJourney.loadRequests(); }, 250);
    } else draw();
  } else if (event.target.id === "leave-decision-reason") {
    state.leaveDecisionReason = event.target.value;
  } else if (event.target.id === "leave-allocation-days") {
    state.leaveAllocationDays = event.target.value;
  } else if (event.target.id === "leave-allocation-reason") {
    state.leaveAllocationReason = event.target.value;
  } else if (event.target.id === "career-civil-choice-q") {
    if (typeof event.target.value === "string" && event.target.value.length <= 100) state.careerChooseSearch = event.target.value;
  } else if (event.target.id === "career-record-reason") {
    state.careerRecordReason = event.target.value;
  } else if (event.target.name && ["effectiveDate", "decisionNumber", "decisionDate", "description", "directionId", "positionId", "gradeId", "type"].includes(event.target.name) &&
      state.signedIn && state.role === "hr" && state.page === "careers" && canPage(state, "careers")) {
    career.updateDraft(event.target.name, event.target.value);
  } else if (event.target.id === "reject-reason") {
    state.rejectReason = event.target.value;
  }
});

app.addEventListener("keydown", event => {
  if (event.key === "Escape" && state.requestFailure) {
    event.preventDefault();
    requestFeedback.dismiss();
    return;
  }
  const dialogOpen = state.adminManagement?.mode || state.actionConfirmation || state.catalogConfirmAction || state.catalogFormOpen ||
    state.leaveConfirmAction || state.leaveFormOpen || state.leaveDecision || state.confirmAction || state.careerRecordConfirm ||
    state.careerActionConfirmation || state.careerExportAction || state.careerFormOpen || state.careerReferenceOpen || state.manualSignatureTarget || state.careerHistory?.modal || state.careerSupplements?.modal;
  if (event.key === "Escape" && state.notificationsOpen && !dialogOpen) {
    event.preventDefault();
    notifications.close();
    app.querySelector('[data-action="notification-toggle"]')?.focus({ preventScroll: true });
    return;
  }
  if (event.key === "Escape" && state.menuOpen && !dialogOpen) {
    event.preventDefault();
    menu.close();
    return;
  }
  if (!dialogOpen) return;
  if (event.key === "Escape") {
    event.preventDefault();
    if (state.actionConfirmation) actionConfirmation.cancel();
    else if (state.adminManagement?.mode) { adminManagement.capture(app.querySelector("#management-form")); adminManagement.close(); }
    else if (state.careerSupplements?.modal) { careerSupplements.capture(app.querySelector("#career-supplement-form")); careerSupplements.close(); }
    else if (state.careerHistory?.modal) { careerHistory.capture(app.querySelector("#career-history-form")); careerHistory.close(); }
    else if (state.manualSignatureTarget) manualSignature.close();
    else if (state.careerExportAction) careerExports.cancel();
    else if (state.careerReferenceOpen) handleActionClick({ target: { closest: () => ({ dataset: { action: "career-reference-close" } }) } });
    else if (state.careerActionConfirmation) careerActionConfirmation.cancel();
    else if (state.catalogConfirmAction) documents.cancelCatalogConfirmation();
    else if (state.catalogFormOpen && !state.catalogBusy) handleActionClick({ target: { closest: () => ({ dataset: { action: "cancel-catalog-form" } }) } });
    else if (state.leaveConfirmAction) leaves.cancelConfirmation();
    else if (state.leaveDecision) leaveJourney.closeDialog();
    else if (state.confirmAction && !state.documentSubmitBusy) {
      const wasIssuing = state.confirmAction === "issue";
      state.confirmAction = null;
      state.rejectReason = "";
      if (wasIssuing) clearPaperIssueDraft("document", state.selectedId);
      else {
        state.paperIssueDraft = {};
        state.paperIssueDraftKey = null;
        state.paperReviewConfirmed = false;
      }
      draw();
    }
    else if (state.careerRecordConfirm) careerRecords.cancelConfirmation();
    else if (state.leaveFormOpen && !state.leaveBusy) handleActionClick({ target: { closest: () => ({ dataset: { action: "cancel-leave-form" } }) } });
    else if (state.careerFormOpen) handleActionClick({ target: { closest: () => ({ dataset: { action: "cancel-career-form" } }) } });
  } else if (event.key === "Tab") {
    const confirmation = state.actionConfirmation ? app.querySelector('[aria-labelledby="action-confirmation-title"]') : null;
    const editor = !confirmation && app.querySelector(adminEditorSelector);
    const selectors = state.careerSupplements?.modal ? ".career-supplement-dialog button:not(:disabled), .career-supplement-dialog input:not(:disabled), .career-supplement-dialog select:not(:disabled), .career-supplement-dialog textarea:not(:disabled)" :
      state.careerHistory?.modal && !state.careerHistory.actionConfirmation ? ".career-history-dialog button:not(:disabled), .career-history-dialog input:not(:disabled), .career-history-dialog select:not(:disabled), .career-history-dialog textarea:not(:disabled)" : ".confirm-dialog button:not(:disabled), .confirm-dialog input:not(:disabled), .confirm-dialog select:not(:disabled), .confirm-dialog textarea:not(:disabled)";
    const controls = confirmation ? [...confirmation.querySelectorAll("button:not(:disabled)")] :
      editor?.querySelectorAll ? [...editor.querySelectorAll(adminEditorControls)].filter(control => control.getClientRects().length &&
        !(control.type === "radio" && !control.checked)) : [...(app.querySelectorAll?.(selectors) || [])];
    if (!controls.length) {
      if (editor) event.preventDefault();
      return;
    }
    if (!controls.includes(document.activeElement)) { event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0]).focus(); }
    else if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
    else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
  }
});

draw();
window.addEventListener?.("focus", () => {
  if (!state.signedIn || state.presentationMode || state.catalogBusy || state.catalogFormOpen || state.catalogConfirmAction ||
      state.adminManagement?.mode || state.actionConfirmation || state.documentSubmitBusy) return;
  if ((state.role === "employee" && state.page === "newRequest" && state.step === 1 && canPage(state, "newRequest")) ||
      (state.role === "admin" && state.page === "documentCatalog" && canPage(state, "documentCatalog"))) void documents.loadCatalog();
});
window.addEventListener?.("pagehide", () => {
  adminManagement.reset();
  actionConfirmation.invalidate();
  careerHistory.reset();
  careerSupplements.reset();
  stopNotificationPolling();
  notifications.reset();
  careerExports.reset();
  profile.reset();
  activity.reset();
  careerActionConfirmation.invalidate();
  careerReferences.reset();
  careerSections.reset();
  career.invalidate();
  state.careerWorkbookContext = {};
  draw();
});
window.addEventListener?.("beforeunload", event => {
  captureDialogDrafts();
  careerSections.capture(app.querySelector("#civil-status-form, #administrative-status-form"));
  if (!hasUnsavedEntry()) return;
  event.preventDefault();
  event.returnValue = "";
});
void auth.initializeAuth();
