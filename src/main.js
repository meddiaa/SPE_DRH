import { t } from "./i18n.js";
import { demoRequests, people, requestRef, allowedTransitions, actionForStatus } from "./data.js";
import { render, queueResults } from "./views.js";
import { getSession, login, logout, submitRegistration, getRegistrationRequests, reviewRegistration } from "./auth-api.js";

const state = {
  lang: "fr", role: null, user: null, csrfToken: null, page: "login",
  signedIn: false, loading: true, authBusy: false, authError: "", menuOpen: false,
  requests: [], selectedId: null, step: 1, formType: "",
  createdId: null, formError: false, confirmAction: null, rejectReason: "",
  filter: "all", search: "", toast: "",
  registrationDraft: {}, registrationError: "", registrationBusy: false,
  registrationRequests: [], registrationLoading: false, selectedRegistrationId: null,
  registrationConfirmAction: null, registrationVerificationError: false,
  authEpoch: 0, registrationLoadVersion: 0
};
const app = document.getElementById("app");
let toastTimer;
const rolePages = {
  employee: new Set(["dashboard", "newRequest", "myRequests", "myDocuments", "profile", "help", "detail"]),
  hr: new Set(["dashboard", "requests", "employees", "documents", "leave", "careers", "payroll", "history", "help", "detail"]),
  admin: new Set(["dashboard", "accountRequests", "accountRequestDetail", "users", "permissions", "history", "help"])
};

function clearSession() {
  state.authEpoch += 1;
  state.registrationLoadVersion += 1;
  state.signedIn = false;
  state.user = null;
  state.role = null;
  state.csrfToken = null;
  state.requests = [];
  state.registrationRequests = [];
  state.registrationLoading = false;
  state.selectedId = null;
  state.selectedRegistrationId = null;
  state.page = "login";
  window.history.replaceState(null, "", "/");
}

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
  if (user.role === "admin") void loadRegistrationRequests();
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

function draw(focusHeading = false) {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = `${t(state.lang, "portal")} · ${t(state.lang, "ministry")}`;
  app.innerHTML = render(state);
  if (focusHeading) {
    const heading = app.querySelector("main h1");
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

function go(page) {
  if (state.signedIn && !rolePages[state.role].has(page)) return;
  if (!state.signedIn && !["login", "help", "register", "registrationSubmitted"].includes(page)) return;
  state.page = page;
  state.menuOpen = false;
  state.formError = false;
  state.confirmAction = null;
  if (page === "newRequest") {
    state.step = 1;
    state.formType = "";
  }
  draw(true);
}

function flash(key) {
  clearTimeout(toastTimer);
  state.toast = key;
  draw();
  toastTimer = setTimeout(() => { state.toast = ""; draw(); }, 3400);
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

function transition(status, reason = "") {
  const request = state.requests.find(r => r.id === state.selectedId);
  if (!state.signedIn || !request || state.role !== "hr" || !allowedTransitions[request.status].includes(status)) return;
  request.status = status;
  if (status === "in_progress") request.handler = "Agent RH (démo)";
  if (status === "issued") request.issuedAt = new Date().toISOString();
  request.history.push({
    action: actionForStatus[status], date: new Date().toISOString(),
    actor: "Agent RH (démo)", ...(reason ? { reason } : {})
  });
  state.confirmAction = null;
  state.rejectReason = "";
  state.formError = false;
  flash(status);
}

function downloadDemo(id) {
  const request = state.requests.find(r => r.id === id);
  if (!state.signedIn || !request || request.status !== "issued" || (state.role === "employee" && request.employee !== "self")) return;
  const body = [
    "DOCUMENT DE DÉMONSTRATION — SANS VALEUR OFFICIELLE",
    "Ministère des Hydrocarbures et des Mines",
    "Portail des ressources humaines",
    "",
    `Référence : ${requestRef(request.id)}`,
    `Employé : ${request.employee === "self" ? state.user?.displayName || people.self.name : people[request.employee].name}`,
    `Type : ${t("fr", request.type)}`,
    "",
    "Ce fichier illustre le parcours de téléchargement. Il ne constitue pas une attestation officielle."
  ].join("\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${requestRef(request.id)}-DEMO.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  flash("demoDownload");
}

app.addEventListener("click", event => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if (action === "language") {
    state.lang = target.dataset.lang;
    draw();
  } else if (action === "menu") {
    state.menuOpen = !state.menuOpen;
    draw();
  } else if (action === "navigate") {
    go(target.dataset.page);
  } else if (action === "sign-out") {
    void signOut();
  } else if (action === "create-account") {
    state.registrationError = "";
    go("register");
  } else if (action === "login") {
    go("login");
  } else if (action === "account-requests") {
    go("accountRequests");
  } else if (action === "reload-account-requests") {
    void loadRegistrationRequests();
  } else if (action === "open-account-request") {
    if (state.role !== "admin" || !state.signedIn) return;
    if (!state.registrationRequests.some(item => item.requestId === target.dataset.id)) return;
    state.selectedRegistrationId = target.dataset.id;
    state.registrationConfirmAction = null;
    state.registrationError = "";
    go("accountRequestDetail");
  } else if (action === "show-approve-account" || action === "show-reject-account") {
    state.registrationConfirmAction = action === "show-approve-account" ? "approve" : "reject";
    state.registrationVerificationError = false;
    draw();
  } else if (action === "cancel-account-review") {
    state.registrationConfirmAction = null;
    state.registrationVerificationError = false;
    draw();
  } else if (action === "confirm-approve-account") {
    if (!app.querySelector("#identity-verified")?.checked) {
      state.registrationVerificationError = true;
      draw();
    } else void reviewAccount("approve");
  } else if (action === "confirm-reject-account") {
    void reviewAccount("reject");
  } else if (["dashboard", "requests", "my-requests", "my-documents", "new-request", "help", "users", "permissions", "history"].includes(action)) {
    const destinations = {
      "my-requests": "myRequests", "my-documents": "myDocuments", "new-request": "newRequest"
    };
    go(destinations[action] || action);
  } else if (action.startsWith("queue-")) {
    state.filter = action.slice(6);
    go("requests");
  } else if (action === "open-request") {
    state.selectedId = Number(target.dataset.id);
    state.page = "detail";
    state.confirmAction = null;
    draw(true);
  } else if (action === "request-next") {
    if (!state.formType) { state.formError = true; draw(); return; }
    state.formError = false;
    state.step = 2;
    draw(true);
  } else if (action === "request-back") {
    state.step = 1;
    draw(true);
  } else if (action === "request-submit") {
    if (!state.signedIn || !state.formType || state.step !== 2 || state.role !== "employee") return;
    const id = Math.max(1043, ...state.requests.map(r => r.id)) + 1;
    state.requests.unshift({
      id, employee: "self", type: state.formType, status: "submitted",
      created: new Date().toISOString(), handler: null,
      history: [{ action: "createdAction", date: new Date().toISOString(), actor: state.user?.displayName || people.self.name }]
    });
    state.createdId = id;
    state.step = 3;
    draw(true);
  } else if (action === "take") {
    transition("in_progress");
  } else if (action === "approve") {
    transition("approved");
  } else if (action === "show-reject") {
    state.confirmAction = "reject";
    state.formError = false;
    draw();
    app.querySelector("#reject-reason")?.focus();
  } else if (action === "show-issue") {
    state.confirmAction = "issue";
    draw();
  } else if (action === "cancel-confirm") {
    state.confirmAction = null;
    state.formError = false;
    draw();
  } else if (action === "confirm-reject") {
    if (!state.rejectReason.trim()) {
      state.formError = true;
      draw();
      app.querySelector("#reject-reason")?.focus();
    } else transition("rejected", state.rejectReason.trim());
  } else if (action === "confirm-issue") {
    transition("issued");
  } else if (action === "download") {
    downloadDemo(Number(target.dataset.id));
  }
});

app.addEventListener("change", event => {
  if (event.target.name === "documentType") {
    state.formType = event.target.value;
    state.formError = false;
  } else if (event.target.id === "queue-status") {
    state.filter = event.target.value;
    document.getElementById("queue-results").innerHTML = queueResults(state);
  }
});

app.addEventListener("submit", async event => {
  if (event.target.id === "registration-form") {
    event.preventDefault();
    await submitAccountRequest(event.target);
    return;
  }
  if (event.target.id !== "login-form") return;
  event.preventDefault();
  if (state.authBusy || state.signedIn) return;
  const username = event.target.elements.username.value.trim();
  const password = event.target.elements.password.value;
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
});

app.addEventListener("input", event => {
  if (event.target.id === "queue-search") {
    state.search = event.target.value;
    document.getElementById("queue-results").innerHTML = queueResults(state);
  } else if (event.target.id === "reject-reason") {
    state.rejectReason = event.target.value;
  }
});

draw();
void initializeAuth();
