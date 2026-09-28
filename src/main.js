import { t } from "./shared/i18n.js";
import { people } from "./demo/data.js";
import { render, queueResults } from "./views.js";
import { state, rolePages } from "./app/state.js";
import { canPage, hasPermission } from "./app/access.js";
import { createAuthController } from "./features/auth/controller.js";
import { createRegistrationController } from "./features/registration/controller.js";
import { createDocumentController } from "./features/documents/controller.js";
import { createAccessController } from "./features/access/controller.js";
import { accountRequestResults } from "./features/admin/views.js";
import { userResults } from "./features/access/views.js";

const app = document.getElementById("app");
let toastTimer;
const auth = createAuthController({ state, draw, go, flash, onAdminSession: () => {
  void registration.loadRegistrationRequests();
  void access.loadUsers();
}, onSession: () => documents.loadCatalog() });
const registration = createRegistrationController({
  state, draw, go, clearSession: auth.clearSession, refreshGuestToken: auth.refreshGuestToken,
  onReviewComplete: () => access.loadUsers()
});
const documents = createDocumentController({ state, flash, draw });
const access = createAccessController({ state, draw });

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
  if (state.signedIn && (!rolePages[state.role].has(page) || !canPage(state, page))) return;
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
  if (page === "newRequest") void documents.loadCatalog();
}

function flash(key) {
  clearTimeout(toastTimer);
  state.toast = key;
  draw();
  toastTimer = setTimeout(() => { state.toast = ""; draw(); }, 3400);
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
    void auth.signOut();
  } else if (action === "create-account") {
    state.registrationError = "";
    go("register");
  } else if (action === "login") {
    go("login");
  } else if (action === "account-requests") {
    go("accountRequests");
  } else if (action === "reload-users") {
    void access.loadUsers();
  } else if (action === "reload-catalog") {
    void documents.loadCatalog();
  } else if (action === "reload-account-requests") {
    void registration.loadRegistrationRequests();
  } else if (action === "open-account-request") {
    if (!state.signedIn || !hasPermission(state, "accounts.review")) return;
    if (!state.registrationRequests.some(item => item.requestId === target.dataset.id)) return;
    state.selectedRegistrationId = target.dataset.id;
    state.registrationConfirmAction = null;
    state.registrationError = "";
    state.selectedApprovalRoleId = "";
    go("accountRequestDetail");
  } else if (action === "show-approve-account" || action === "show-reject-account") {
    state.registrationConfirmAction = action === "show-approve-account" ? "approve" : "reject";
    state.registrationVerificationError = false;
    state.registrationRoleError = false;
    draw();
  } else if (action === "cancel-account-review") {
    state.registrationConfirmAction = null;
    state.registrationVerificationError = false;
    state.registrationRoleError = false;
    draw();
  } else if (action === "confirm-approve-account") {
    state.selectedApprovalRoleId = app.querySelector("#account-role")?.value || "";
    if (!state.selectedApprovalRoleId) {
      state.registrationRoleError = true;
      draw();
    } else if (!app.querySelector("#identity-verified")?.checked) {
      state.registrationVerificationError = true;
      draw();
    } else void registration.reviewAccount("approve");
  } else if (action === "confirm-reject-account") {
    void registration.reviewAccount("reject");
  } else if (["dashboard", "users", "requests", "my-requests", "my-documents", "new-request", "help", "history"].includes(action)) {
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
  } else if (action === "request-next") {
    if (!state.documentCatalog.some(type => type.id === state.formType) || state.catalogLoading || state.catalogError) { state.formError = true; draw(); return; }
    state.formError = false;
    state.step = 2;
    draw(true);
  } else if (action === "request-back") {
    state.step = 1;
    draw(true);
  } else if (action === "request-submit") {
    if (!state.signedIn || !state.documentCatalog.some(type => type.id === state.formType) ||
        state.catalogLoading || state.catalogError || state.step !== 2 || !hasPermission(state, "requests.create")) return;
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
    documents.transition("in_progress");
  } else if (action === "approve") {
    documents.transition("approved");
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
    } else documents.transition("rejected", state.rejectReason.trim());
  } else if (action === "confirm-issue") {
    documents.transition("issued");
  } else if (action === "download") {
    documents.downloadDemo(Number(target.dataset.id));
  }
});

app.addEventListener("change", event => {
  if (event.target.name === "documentType") {
    if (!state.documentCatalog.some(type => type.id === event.target.value)) return;
    state.formType = event.target.value;
    state.formError = false;
  } else if (event.target.id === "queue-status") {
    state.filter = event.target.value;
    document.getElementById("queue-results").innerHTML = queueResults(state);
  } else if (event.target.id === "account-role") {
    state.selectedApprovalRoleId = event.target.value;
    state.registrationRoleError = false;
  } else if (event.target.id === "account-request-status") {
    state.accountRequestStatus = event.target.value;
    document.getElementById("account-request-results").innerHTML = accountRequestResults(state);
  } else if (event.target.id === "user-role") {
    state.userRole = event.target.value;
    document.getElementById("user-results").innerHTML = userResults(state);
  }
});

app.addEventListener("submit", async event => {
  if (event.target.id === "catalog-form") {
    event.preventDefault();
    await documents.createCatalogType(event.target);
    return;
  }
  if (event.target.id === "registration-form") {
    event.preventDefault();
    await registration.submitAccountRequest(event.target);
    return;
  }
  if (event.target.id !== "login-form") return;
  event.preventDefault();
  await auth.submitLogin(event.target);
});

app.addEventListener("input", event => {
  if (event.target.id === "queue-search") {
    state.search = event.target.value;
    document.getElementById("queue-results").innerHTML = queueResults(state);
  } else if (event.target.id === "account-request-search") {
    state.accountRequestSearch = event.target.value;
    document.getElementById("account-request-results").innerHTML = accountRequestResults(state);
  } else if (event.target.id === "user-search") {
    state.userSearch = event.target.value;
    document.getElementById("user-results").innerHTML = userResults(state);
  } else if (event.target.id === "reject-reason") {
    state.rejectReason = event.target.value;
  }
});

draw();
void auth.initializeAuth();
