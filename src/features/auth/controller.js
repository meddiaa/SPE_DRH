import { rolePages } from "../../app/state.js";
import { getSession, login, logout } from "./api.js";
import { restorePageLocation, pageLocation } from "../../app/location.js";

export function createAuthController({ state, draw, go, flash, onAdminSession, onSession, onClearSession }) {
  function clearEmployeeLeaveState() {
    state.employeeLeaveFlowVersion += 1;
    state.employeeLeaveCatalog = [];
    state.employeeLeaveCatalogLoading = false;
    state.employeeLeaveCatalogError = "";
    state.employeeLeaveBalanceLoading = false;
    state.employeeLeaveBalanceError = "";
    state.employeeLeaveBalanceShortages = [];
    state.employeeLeaveErrorFields = [];
    state.employeeLeaveDraft = { typeId: "", startDate: "", endDate: "", reason: "", details: {} };
    state.employeeLeaveRequests = [];
    state.leaveBalances = [];
    state.employeeLeaveStep = 1;
    state.employeeLeaveCreatedId = null;
    state.employeeLeaveSubmitBusy = false;
    state.employeeLeaveError = "";
  }

  function clearEmployeeDirectoryState() {
    state.hrEmployees = [];
    state.employeeSearch = "";
    state.employeePage = 1;
    state.employeePageSize = 25;
    state.employeeTotal = 0;
    state.employeeLoading = false;
    state.employeeDetailLoading = false;
    state.employeeSelectedId = null;
    state.employeeDetail = null;
    state.employeeError = "";
  }

  function clearCareerState() {
    state.careerRecordMode = "list";
    state.careerRecordConfirm = false;
    state.careerRecordBusy = false;
    state.careerRecordReason = "";
    state.careerRecordError = "";
    state.careerRecordVersion = 0;
    state.careerRecordCivilVersion = 0;
    state.careerRecords = null;
    state.careerRecordChoosingEmployee = false;
    state.careerRecordSelectingEmployeeId = null;
    state.careerRecordSavingEmployeeId = null;
    state.careerRecordSaved = false;
    state.careerRecordSavedVersion = null;
    state.careerChooseSearch = "";
    state.careerChoosePage = 1;
    state.careerChoosePageSize = 25;
    state.careerChooseTotal = 0;
    state.careerMenuOpen = false;
    state.careerProgressionMenuOpen = false;
    state.careerProfessionalMenuOpen = false;
    state.careerSectionMode = "list";
    state.careerActionConfirmation = null;
    state.careerActionBaseline = null;
    state.careerWorkbookContext = {};
    state.careerCalculationErrors = {};
    state.careerNameFilter = "";
    state.careerCodeFilter = "";
    state.careerStatusFilter = "";
    state.civilStatusDraft = {};
    state.civilStatusPhase = "edit";
    state.civilStatusError = "";
    state.civilStatusFieldErrors = {};
    state.civilStatusStep = 1;
    state.civilStatusRegistry = null;
    state.careerAdministrativeDraft = {};
    state.careerAdministrativePhase = "edit";
    state.careerAdministrativeError = "";
    state.careerAdministrativeFieldErrors = {};
    state.careerAdministrativeStep = 1;
    state.careerSearch = "";
    state.careerPage = 1;
    state.careerPageSize = 25;
    state.careerTotal = 0;
    state.careerEmployees = [];
    state.careerLoading = false;
    state.careerError = "";
    state.careerSelectedEmployeeId = null;
    state.careerDetail = null;
    state.careerDetailLoading = false;
    state.careerOptions = null;
    state.careerOptionsLoading = false;
    state.careerFormOpen = false;
    state.careerFormPhase = "edit";
    state.careerBusy = false;
    state.careerDraft = null;
  }

  function clearSession() {
    state.requestFailure = null;
    onClearSession?.();
    state.authEpoch += 1;
    state.signedIn = false;
    state.user = null;
    state.role = null;
    state.csrfToken = null;
    state.requests = [];
    state.documentRequestPage = null;
    state.leaveRequestPage = null;
    state.paperJobs = {};
    state.documentFlowVersion += 1;
    state.documentRequestsLoading = false;
    state.documentDetailLoading = false;
    state.documentDetailError = "";
    state.leaveDetailLoading = false;
    state.documentRequestsError = "";
    state.documentSubmitBusy = false;
    state.documentSubmitError = "";
    state.documentRequestDetails = {};
    state.paperIssueDraft = {};
    state.paperIssueDraftKey = null;
    state.paperReviewConfirmed = false;
    state.confirmAction = null;
    state.rejectReason = "";
    state.search = "";
    state.manualSignatureTarget = null;
    state.manualSignatureBusy = false;
    state.manualSignatureError = false;
    state.userSearch = "";
    state.userRole = "all";
    state.accessUsers = [];
    state.accessUserPage = null;
    state.documentCatalog = [];
    state.catalogLoading = false;
    state.catalogBusy = false;
    state.catalogError = "";
    state.catalogDraft = { kind: "attestation", nameFr: "", nameEn: "", nameAr: "" };
    state.catalogFormOpen = false;
    state.catalogConfirmAction = null;
    state.catalogConfirmTypeId = null;
    state.catalogSearch = "";
    state.catalogKindFilter = "all";
    state.catalogStatusFilter = "active";
    state.catalogDuplicateTypeId = null;
    state.catalogSelectedTypeId = null;
    state.catalogRevealTypeId = null;
    state.leaveTypes = [];
    state.leaveLoading = false;
    state.leaveBusy = false;
    state.leaveError = "";
    state.leaveDraft = { nameFr: "", nameEn: "", nameAr: "", defaultDays: "", requiresBalance: true };
    state.leaveFormOpen = false;
    state.leaveConfirmAction = null;
    state.leaveConfirmTypeId = null;
    state.leaveSearch = "";
    state.leaveStatusFilter = "active";
    clearEmployeeLeaveState();
    state.leaveRequestsLoading = false;
    state.leaveRequestsError = "";
    state.leaveRequestSearch = "";
    state.leaveRequestStatus = "all";
    state.selectedLeaveId = null;
    state.leaveDecision = null;
    state.leaveDecisionReason = "";
    state.leaveDecisionBusy = false;
    state.leaveAllocationYear = "";
    state.leaveAllocationDays = "";
    state.leaveAllocationReason = "";
    clearEmployeeDirectoryState();
    clearCareerState();
    state.accessError = "";
    state.accessLoading = false;
    state.selectedId = null;
    state.careerSearch = "";
    state.careerSelectedEmployeeId = null;
    state.page = "login";
    window.history.replaceState(null, "", "/");
  }

  function applySession(body, restorePage = false) {
    const user = body?.user;
    if (!user || !rolePages[user.role] || typeof body.csrfToken !== "string") return false;
    state.requestFailure = null;
    onClearSession?.();
    clearEmployeeLeaveState();
    clearEmployeeDirectoryState();
    clearCareerState();
    state.user = user;
    state.authEpoch += 1;
    state.role = user.role;
    state.csrfToken = body.csrfToken;
    state.signedIn = true;
    state.authError = "";
    state.requests = [];
    state.documentRequestPage = null;
    state.leaveRequestPage = null;
    state.paperJobs = {};
    state.paperIssueDraft = {};
    state.paperIssueDraftKey = null;
    state.paperReviewConfirmed = false;
    state.page = restorePage ? restorePageLocation(state, window.location?.hash) : "dashboard";
    window.history.replaceState(null, "", pageLocation(state));
    if (user.role === "admin") void onAdminSession();
    void onSession();
    return true;
  }

  async function initializeAuth() {
    let restoredPage;
    try {
      const result = await getSession();
      if (result.ok && applySession(result.body, true)) {
        // The server, not the browser, chooses the role.
        restoredPage = state.page;
      } else {
        clearSession();
        if (result.failure && result.status !== 401) state.requestFailure = { ...result.failure, epoch: state.authEpoch };
        state.csrfToken = result.body?.csrfToken || null;
        state.authError = result.status === 401 ? "" : "loginUnavailable";
        window.history.replaceState(null, "", "/");
      }
    } catch {
      state.authError = "loginUnavailable";
    }
    state.loading = false;
    if (restoredPage) go(restoredPage);
    else draw();
  }

  async function signOut() {
    if (state.authBusy || !state.signedIn) return;
    state.authBusy = true;
    try {
      const result = await logout(state.csrfToken);
      if (result.status !== 204) throw new Error("logout failed");
    } catch {
      flash("loginUnavailable");
      state.authBusy = false;
      return;
    }
    clearSession();
    state.authError = "";
    try {
      const guest = await getSession();
      state.csrfToken = guest.body?.csrfToken || null;
    } catch {
      state.authError = "loginUnavailable";
    } finally {
      state.authBusy = false;
      go("login");
    }
  }

  async function refreshGuestToken() {
    if (state.signedIn) return;
    const epoch = state.authEpoch;
    try {
      const result = await getSession();
      if (state.authEpoch === epoch && !state.signedIn) {
        state.csrfToken = result.status === 401 ? result.body?.csrfToken || null : null;
      }
    } catch {
      if (state.authEpoch === epoch && !state.signedIn) state.csrfToken = null;
    }
  }

  async function submitLogin(form) {
    if (state.authBusy || state.signedIn || state.page !== "login") return;
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    if (!username || !password) {
      state.formError = true;
      draw();
      return;
    }
    state.authBusy = true;
    state.formError = false;
    state.authError = "";
    try {
      const result = await login(username, password, state.csrfToken);
      if (result.ok && applySession(result.body)) {
        go("dashboard");
      } else {
        if (result.status === 403) await refreshGuestToken();
        state.authError = result.status === 429 ? "tooManyAttempts" :
          result.status === 401 ? "invalidCredentials" : "loginUnavailable";
        draw();
      }
    } catch {
      state.authError = "loginUnavailable";
      draw();
    } finally {
      state.authBusy = false;
    }
  }

  return { clearSession, initializeAuth, signOut, refreshGuestToken, submitLogin };
}
