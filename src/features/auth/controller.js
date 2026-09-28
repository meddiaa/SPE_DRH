import { demoRequests } from "../../demo/data.js";
import { rolePages } from "../../app/state.js";
import { getSession, login, logout } from "./api.js";

export function createAuthController({ state, draw, go, flash, onAdminSession, onSession }) {
  function clearSession() {
    state.authEpoch += 1;
    state.registrationLoadVersion += 1;
    state.signedIn = false;
    state.user = null;
    state.role = null;
    state.csrfToken = null;
    state.requests = [];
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
    state.accessError = "";
    state.accessLoading = false;
    state.selectedApprovalRoleId = "";
    state.registrationRoleError = false;
    state.registrationLoading = false;
    state.selectedId = null;
    state.selectedRegistrationId = null;
    state.page = "login";
    window.history.replaceState(null, "", "/");
  }

  function applySession(body) {
    const user = body?.user;
    if (!user || !rolePages[user.role] || typeof body.csrfToken !== "string") return false;
    state.user = user;
    state.authEpoch += 1;
    state.role = user.role;
    state.csrfToken = body.csrfToken;
    state.signedIn = true;
    state.authError = "";
    state.requests = user.role === "employee" && user.username !== "employee@example.com" ? [] : demoRequests();
    state.registrationDraft = {};
    state.registrationError = "";
    state.page = "dashboard";
    window.history.replaceState(null, "", `/${user.role}`);
    if (user.role === "admin") void onAdminSession();
    void onSession();
    return true;
  }

  async function initializeAuth() {
    try {
      const result = await getSession();
      if (result.ok && applySession(result.body)) {
        // The server, not the browser, chooses the role.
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
    draw();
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
    if (state.authBusy || state.signedIn) return;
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
