import { t } from "./shared/i18n.js";
import { requestRef } from "./demo/data.js";
import { h, button, pageHeading, card, requestTable } from "./ui/components.js";
import { modulePreview } from "./ui/module-preview.js";
import { employeeDashboard, requestForm, myRequests, myDocuments, profile, employeeLeaveRequest } from "./features/employee/views.js";
import { hrDashboard, queue, payroll } from "./features/hr/views.js";
import { careers } from "./features/hr/career-views.js";
import { employeesPage } from "./features/hr/employee-views.js";
import { requestDetail } from "./features/documents/views.js";
import { adminDashboard, accountRequests, accountRequestDetail, documentCatalog } from "./features/admin/views.js";
import { leaveTypes } from "./features/admin/leave-views.js";
import { leaveList, leaveDetail } from "./features/leaves/request-views.js";
import { login, registrationForm, registrationSubmitted } from "./features/auth/views.js";
import { usersPage } from "./features/access/views.js";
import { canPage } from "./app/access.js";

const nav = {
  employee: ["dashboard", "newRequest", "leaveRequest", "myLeaves", "myRequests", "myDocuments", "profile", "help"],
  hr: ["dashboard", "requests", "employees", "documents", "leave", "careers", "payroll", "history"],
  admin: ["dashboard", "accountRequests", "users", "documentCatalog", "leaveTypes", "history", "help"]
};

function content(s) {
  if (s.loading) return `<div class="login-layout">${card(`<p role="status">${t(s.lang, "checkingSession")}</p>`, "login-card")}</div>`;
  if (!s.signedIn) {
    if (s.page === "register") return login(s) + registrationForm(s);
    if (s.page === "registrationSubmitted") return registrationSubmitted(s);
    if (s.page === "help") return pageHeading(t(s.lang, "help")) + card(`<p>${t(s.lang, "assistanceText")}</p>${button(t(s.lang, "signIn"), "login", "secondary")}`);
    return login(s);
  }
  if (s.page === "detail") return requestDetail(s);
  if (s.page === "leaveDetail") return leaveDetail(s);
  if (s.role === "employee") {
    if (s.page === "dashboard") return employeeDashboard(s);
    if (s.page === "newRequest") return requestForm(s);
    if (s.page === "leaveRequest") return employeeLeaveRequest(s);
    if (s.page === "myLeaves") return leaveList(s);
    if (s.page === "myRequests") return myRequests(s);
    if (s.page === "myDocuments") return myDocuments(s);
    if (s.page === "profile") return profile(s);
  }
  if (s.role === "hr") {
    if (s.page === "dashboard") return hrDashboard(s);
    if (s.page === "requests") return queue(s);
    if (s.page === "employees") return employeesPage(s);
    if (s.page === "leave") return leaveList(s);
    if (s.page === "careers") return careers(s);
    if (s.page === "payroll") return payroll(s);
  }
  if (s.role === "admin" && s.page === "dashboard") return adminDashboard(s);
  if (s.role === "admin" && s.page === "users") return usersPage(s);
  if (s.role === "admin" && s.page === "documentCatalog") return documentCatalog(s);
  if (s.role === "admin" && s.page === "leaveTypes") return leaveTypes(s);
  if (s.role === "admin" && s.page === "accountRequests") return accountRequests(s);
  if (s.role === "admin" && s.page === "accountRequestDetail") return accountRequestDetail(s);
  if (s.page === "help") return pageHeading(t(s.lang, "help")) + card(`<p>${t(s.lang, "assistanceText")}</p>`);
  return modulePreview(s);
}

export function render(s) {
  const currentNavPage = s.page === "accountRequestDetail" ? "accountRequests" : s.page;
  const links = s.signedIn ? nav[s.role].filter(key => canPage(s, key)).map(key => `<button type="button" class="nav-link" data-action="navigate" data-page="${key}" ${currentNavPage === key ? 'aria-current="page"' : ""}>${t(s.lang, key)}</button>`).join("") : "";
  const returnPage = s.page === "detail" ? s.role === "employee" ? "myRequests" : "requests" :
    s.page === "leaveDetail" ? s.role === "employee" ? "myLeaves" : "leave" :
    s.page === "accountRequestDetail" ? "accountRequests" : "dashboard";
  const returnButton = s.signedIn && s.page !== "dashboard" ? `<div class="page-return">${button(t(s.lang, returnPage === "dashboard" ? "backToDashboard" : "backToList"), "page-return", "secondary", `data-page="${returnPage}" ${s.employeeLeaveSubmitBusy ? "disabled" : ""}`)}</div>` : "";
  return `<div class="app-frame">
    <header>
      <div class="identity-band">
        <div class="brand"><img class="brand__flag" src="assets/flagpng.png" alt="${t(s.lang, "flagAlt")}"><div class="brand__copy"><div class="brand__kicker">${t(s.lang, "republic")}</div><div class="brand__title">${t(s.lang, "ministry")}</div><span class="brand__portal">${t(s.lang, "portal")}</span></div></div>
        <div class="header-controls"><div class="control-group" aria-label="${t(s.lang, "language")}">${["fr", "en", "ar"].map(k => `<button type="button" class="language-button" data-action="language" data-lang="${k}" aria-pressed="${s.lang === k}">${k.toUpperCase()}</button>`).join("")}</div>${s.signedIn ? `<span class="account-label">${h(s.user?.displayName || s.user?.username)} · ${t(s.lang, s.role)}</span><button type="button" class="text-button" data-action="sign-out">${t(s.lang, "signOut")}</button>` : !s.loading ? `<button type="button" class="text-button" data-action="help">${t(s.lang, "help")}</button>` : ""}</div>
      </div>
      ${s.signedIn ? `<nav class="nav-band" aria-label="${t(s.lang, "menu")}"><button class="nav-toggle" type="button" data-action="menu" aria-expanded="${s.menuOpen}">${t(s.lang, "menu")}</button><div class="nav-inner ${s.menuOpen ? "is-open" : ""}">${links}</div></nav>` : ""}
    </header>
    <main class="main-shell ${s.loading || (!s.signedIn && ["login", "register", "registrationSubmitted"].includes(s.page)) ? "main-shell--login" : ""}" id="main">${returnButton}${content(s)}</main>
    <footer class="footer"><div class="footer-inner"><span>© 2026 ${t(s.lang, "ministry")} · ${t(s.lang, "footerDemo")}</span><div class="footer-links"><button type="button" class="text-button" data-action="help">${t(s.lang, "help")}</button><span>${t(s.lang, "privacy")}</span><span>${t(s.lang, "accessibility")}</span><a href="https://www.oilmines.gov.dz/" target="_blank" rel="noopener noreferrer">${t(s.lang, "publicSite")}</a></div></div></footer>
    ${s.toast ? `<div class="toast" role="status">${t(s.lang, s.toast)}</div>` : ""}
  </div>`;
}

export function queueResults(s) {
  const term = s.search.trim().toLocaleLowerCase();
  return requestTable(s, s.requests.filter(r => (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${r.person?.name || ""}`.toLocaleLowerCase().includes(term))).sort((a, b) => b.id - a.id), false);
}
