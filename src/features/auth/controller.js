import { rolePages } from "../../app/state.js";
import { getSession, login, logout } from "./api.js";
import { restorePageLocation, pageLocation } from "../../app/location.js";

export function createAuthController({ state, draw, go, flash, onAdminSession, onSession, onClearSession }) {
  function clearEmployeeLeaveState() {
    state.employeeLeaveFlowVersion += 1;
    state.employeeLeaveCatalog = [];
    state.employeeLeaveCatalogLoading = false;
    state.employeeLeaveCatalogError = "";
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
    state.careerRecordSavingEmployeeId = null;
    state.careerRecordSaved = false;
    state.careerRecordSavedVersion = null;
    state.careerChooseSearch = "";
    state.careerChoosePage = 1;
    state.careerChoosePageSize = 25;
    state.careerChooseTotal = 0;
    state.careerMenuOpen = false;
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
    onClearSession?.();
    state.authEpoch += 1;
    state.registrationLoadVersion += 1;
    state.signedIn = false;
    state.user = null;
    state.role = null;
    state.csrfToken = null;
    state.authDetail = "";
    state.requests = [];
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
    state.paperReviewConfirmed = false;
    state.manualSignatureTarget = null;
    state.manualSignatureBusy = false;
    state.manualSignatureError = false;
    state.registrationRequests = [];
    state.accountRequestSearch = "";
    state.accountRequestStatus = "all";
    state.userSearch = "";
    state.userRole = "all";
    state.accessUsers = [];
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
    state.selectedApprovalRoleId = "";
    state.registrationRoleError = false;
    state.registrationLoading = false;
    state.selectedId = null;
    state.selectedRegistrationId = null;
    state.careerSearch = "";
    state.careerSelectedEmployeeId = null;
    state.payrollSearch = "";
    state.payrollPeriod = "";
    state.payrollSelectedRecordId = null;
    state.page = "login";
    window.history.replaceState(null, "", "/");
  }

  function applySession(body, restorePage = false) {
    const user = body?.user;
    if (!user || !rolePages[user.role] || typeof body.csrfToken !== "string") return false;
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
    state.authDetail = "";
    state.requests = [];
    state.registrationDraft = {};
    state.registrationError = "";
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
    state.authDetail = "";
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
    if (state.authBusy || state.signedIn || state.page !== "login" ||
        ["accountPendingLogin", "accountRejectedLogin"].includes(state.authError)) return;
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
    state.authDetail = "";
    try {
      const result = await login(username, password, state.csrfToken);
      if (result.ok && applySession(result.body)) {
        go("dashboard");
      } else {
        const accountStatus = result.status === 403 && ["account_pending", "account_rejected"].includes(result.body?.error);
        if (result.status === 403 && !accountStatus) await refreshGuestToken();
        state.authError = result.status === 429 ? "tooManyAttempts" :
          result.status === 401 ? "invalidCredentials" :
          result.body?.error === "account_pending" ? "accountPendingLogin" :
          result.body?.error === "account_rejected" ? "accountRejectedLogin" : "loginUnavailable";
        state.authDetail = result.body?.error === "account_rejected" && typeof result.body.reason === "string" ? result.body.reason : "";
        draw();
      }
    } catch {
      state.authError = "loginUnavailable";
      draw();
    } finally {
      state.authBusy = false;
    }
  }

  function dismissAccountStatus() {
    if (!["accountPendingLogin", "accountRejectedLogin"].includes(state.authError)) return;
    state.authError = "";
    state.authDetail = "";
    draw();
  }

  return { clearSession, initializeAuth, signOut, refreshGuestToken, submitLogin, dismissAccountStatus };
}
