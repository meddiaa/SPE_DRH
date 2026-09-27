import { getSession } from "../auth/api.js";
import { submitRegistration, getRegistrationRequests, reviewRegistration } from "./api.js";

export function createRegistrationController({ state, draw, go, clearSession, refreshGuestToken }) {
  async function loadRegistrationRequests() {
    if (!state.signedIn || state.role !== "admin") return;
    const epoch = state.authEpoch;
    const loadVersion = ++state.registrationLoadVersion;
    state.registrationLoading = true;
    state.registrationError = "";
    draw();
    try {
      const result = await getRegistrationRequests();
      if (state.authEpoch !== epoch || state.registrationLoadVersion !== loadVersion) return;
      if (result.status === 401 || result.status === 403) {
        clearSession();
        state.authError = "loginUnavailable";
        try {
          const guest = await getSession();
          state.csrfToken = guest.body?.csrfToken || null;
        } catch {
          state.csrfToken = null;
        }
        draw();
        return;
      }
      if (!result.ok || !Array.isArray(result.body?.requests)) throw new Error("invalid registration list");
      state.registrationRequests = result.body.requests;
    } catch {
      if (state.authEpoch === epoch && state.registrationLoadVersion === loadVersion) {
        state.registrationError = "reviewUnavailable";
      }
    } finally {
      if (state.authEpoch === epoch && state.registrationLoadVersion === loadVersion) {
        state.registrationLoading = false;
        draw();
      }
    }
  }

  async function submitAccountRequest(form) {
    if (state.registrationBusy || state.signedIn) return;
    const epoch = state.authEpoch;
    const elements = form.elements;
    const details = {
      employeeNumber: elements.employeeNumber.value.trim(),
      firstName: elements.firstName.value.trim(),
      lastName: elements.lastName.value.trim(),
      dateOfBirth: elements.dateOfBirth.value,
      email: elements.email.value.trim(),
      phone: elements.phone.value.trim(),
      password: elements.password.value
    };
    state.registrationDraft = {
      employeeNumber: details.employeeNumber, firstName: details.firstName,
      lastName: details.lastName, dateOfBirth: details.dateOfBirth,
      email: details.email, phone: details.phone
    };
    if (details.password !== elements.confirmPassword.value) {
      state.registrationError = "passwordMismatch";
      draw();
      return;
    }
    if (!details.employeeNumber || !details.firstName || !details.lastName ||
        !details.dateOfBirth || !details.email || [...details.password].length < 12) {
      state.registrationError = "registrationInvalid";
      draw();
      return;
    }
    elements.password.value = "";
    elements.confirmPassword.value = "";
    state.registrationBusy = true;
    state.registrationError = "";
    try {
      const result = await submitRegistration(details, state.csrfToken);
      if (state.authEpoch !== epoch || state.signedIn || state.page !== "register") return;
      if (result.status === 202 && typeof result.body?.requestId === "string") {
        state.registrationDraft = {};
        go("registrationSubmitted");
      } else {
        if (result.status === 403) await refreshGuestToken();
        state.registrationError = result.status === 429 ? "registrationRateLimited" :
          result.status === 400 ? "registrationInvalid" : "registrationFailed";
        draw();
      }
    } catch {
      if (state.authEpoch === epoch && state.page === "register") {
        state.registrationError = "registrationFailed";
        draw();
      }
    } finally {
      state.registrationBusy = false;
    }
  }

  async function reviewAccount(decision) {
    if (state.registrationBusy || !state.signedIn || state.role !== "admin" ||
        !state.selectedRegistrationId || !["approve", "reject"].includes(decision)) return;
    const epoch = state.authEpoch;
    const selectedId = state.selectedRegistrationId;
    if (state.registrationRequests.find(item => item.requestId === selectedId)?.status !== "pending") return;
    state.registrationBusy = true;
    state.registrationError = "";
    try {
      const result = await reviewRegistration(selectedId, decision, state.csrfToken);
      if (state.authEpoch !== epoch || state.role !== "admin") return;
      if (!result.ok || !["approved", "rejected"].includes(result.body?.status)) throw new Error("review failed");
      const request = state.registrationRequests.find(item => item.requestId === selectedId);
      if (request) request.status = result.body.status;
      state.registrationConfirmAction = null;
      state.registrationVerificationError = false;
      draw();
      await loadRegistrationRequests();
    } catch {
      if (state.authEpoch === epoch && state.role === "admin") {
        state.registrationError = "reviewUnavailable";
        draw();
      }
    } finally {
      state.registrationBusy = false;
    }
  }

  return { loadRegistrationRequests, submitAccountRequest, reviewAccount };
}
