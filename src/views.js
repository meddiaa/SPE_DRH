import { t, languages } from "./shared/i18n.js";
import { requestRef } from "./demo/data.js";
import { button, pageHeading, card, documentRequestList, documentRequestFeedback, pageReturnButton } from "./ui/components.js";
import { careerListDestination } from "./features/hr/career-dossier-navigation.js";
import { activityView } from "./features/activity/views.js";
import { employeeDashboard, requestForm, myRequests, myDocuments, profile, employeeLeaveRequest } from "./features/employee/views.js";
import { hrDashboard, queue, payroll } from "./features/hr/views.js";
import { careers } from "./features/hr/career-views.js";
import { careerRegister } from "./features/hr/career-register-views.js";
import { careerHistory, careerHistoryDialog } from "./features/hr/career-history-views.js";
import { careerHistoryPages } from "./features/hr/career-history-api.js";
import { careerSupplementPages } from "./features/hr/career-supplement-api.js";
import { careerSupplements, careerSupplementDialog } from "./features/hr/career-supplement-views.js";
import { careerReferenceDialog, careerReferencesPage } from "./features/admin/career-reference-management.js";
import { careerActionConfirmationView } from "./features/hr/career-action-confirmation.js";
import { careerExportConfirmation } from "./features/hr/career-export-components.js";
import { careerSectionPages } from "./features/hr/civil-status-controller.js";
import { civilStatus } from "./features/hr/civil-status-views.js";
import { administrativeStatus } from "./features/hr/administrative-status-views.js";
import { employeesPage } from "./features/hr/employee-views.js";
import { requestDetail } from "./features/documents/views.js";
import { adminDashboard, documentCatalog } from "./features/admin/views.js";
import { adminManagementDialog } from "./features/admin/management-views.js";
import { leaveTypes } from "./features/admin/leave-views.js";
import { leaveList, leaveDetail } from "./features/leaves/request-views.js";
import { login } from "./features/auth/views.js";
import { usersPage } from "./features/access/views.js";
import { canPage } from "./app/access.js";
import { navigation } from "./ui/navigation.js";
import { actionConfirmationView } from "./ui/action-confirmation.js";
import { notificationControl, notificationsPanel } from "./features/notifications/views.js";
import { manualSignatureDialog } from "./features/documents/manual-signature.js";

function content(s) {
  if (s.loading) return `<div class="login-layout">${card(`<p role="status">${t(s.lang, "checkingSession")}</p>`, "login-card")}</div>`;
  if (!s.signedIn) {
    if (s.page === "help") return pageHeading(t(s.lang, "help")) + card(`<p>${t(s.lang, "assistanceText")}</p>${button(t(s.lang, "signIn"), "login", "secondary")}`);
    return login(s);
  }
  if (s.page === "detail") return requestDetail(s);
  if (s.page === "history" && canPage(s, "history")) return activityView(s);
  if (s.page === "leaveDetail") return leaveDetail(s);
  if (s.role === "hr" && s.page === "documents") return hrDashboard(s);
  if (s.role === "admin" && ["accountRequests", "accountRequestDetail"].includes(s.page)) return adminDashboard(s);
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
    if (careerHistoryPages[s.page]) return careerHistory(s);
    if (careerSupplementPages[s.page] || s.page === "careerTerminationReasons") return careerSupplements(s);
    if (careerSectionPages.has(s.page)) {
      if (s.careerSectionMode === "dossier") return careers(s);
      if (s.careerSectionMode === "form") return s.page === "careerCivilStatus" ? civilStatus(s) : administrativeStatus(s);
      return careerRegister(s);
    }
    if (s.page === "payroll") return payroll(s);
  }
  if (s.role === "admin" && s.page === "dashboard") return adminDashboard(s);
  if (s.role === "admin" && s.page === "users") return usersPage(s);
  if (s.role === "admin" && s.page === "careerReferences") return careerReferencesPage(s);
  if (s.role === "admin" && s.page === "documentCatalog") return documentCatalog(s);
  if (s.role === "admin" && s.page === "leaveTypes") return leaveTypes(s);
  if (s.page === "help") return pageHeading(t(s.lang, "help"), t(s.lang, "employeeHelpIntro")) + card(s.role === "employee" ? `<div class="help-topics">${["Documents", "Leave", "Tracking"].map(topic => `<details><summary>${t(s.lang, `help${topic}Question`)}</summary><p>${t(s.lang, `help${topic}Answer`)}</p></details>`).join("")}</div>` : `<p>${t(s.lang, "assistanceText")}</p>`);
  if (s.role === "employee") return employeeDashboard(s);
  if (s.role === "hr") return hrDashboard(s);
  return adminDashboard(s);
}

export function render(s) {
  const returnPage = s.page === "detail" ? s.role === "employee" ? "myRequests" : "requests" :
    s.page === "leaveDetail" ? s.role === "employee" ? "myLeaves" : "leave" :
    careerListDestination(s) || "dashboard";
  const returnButton = s.signedIn && s.page !== "dashboard" ? `<div class="page-return">${pageReturnButton(s, returnPage, s.employeeLeaveSubmitBusy || s.careerRecordBusy || s.careerHistory?.busy || s.careerSupplements?.busy)}</div>` : "";
  const footer = `<footer class="footer"><div class="footer-inner"><span>© 2026 ${t(s.lang, "ministry")}</span><div class="footer-links"><button type="button" class="text-button" data-action="help">${t(s.lang, "help")}</button><span>${t(s.lang, "privacy")}</span><span>${t(s.lang, "accessibility")}</span><a href="https://www.oilmines.gov.dz/" target="_blank" rel="noopener noreferrer">${t(s.lang, "publicSite")}</a></div></div></footer>`;
  const pageContent = `${returnButton}${content(s)}`;
  return `<div class="app-frame">
    <a class="skip-link" href="#main">${t(s.lang, "skipToContent")}</a>
    <header class="portal-header">
      <div class="identity-band">
        <div class="brand"><img class="brand__flag" src="assets/flagpng.png" alt="${t(s.lang, "flagAlt")}"><div class="brand__copy"><div class="brand__kicker">${t(s.lang, "republic")}</div><div class="brand__title">${t(s.lang, "ministry")}</div><span class="brand__portal">${t(s.lang, "portal")}</span></div><img class="brand__logo" src="assets/logo_Minist%C3%A8re%20des%20Hydrocarbures_fond%20blanc.png" alt="${t(s.lang, "ministryLogoAlt")}" width="2098" height="2098" decoding="async"></div>
      </div>
      <div class="header-controls">${notificationControl(s)}${s.presentationMode ? `<div class="presentation-role"><label for="presentation-role">${t(s.lang, "presentationRole")}</label><select id="presentation-role">${["employee", "hr", "admin"].map(role => `<option value="${role}" ${s.role === role ? "selected" : ""}>${t(s.lang, role)}</option>`).join("")}</select></div>` : ""}<div class="control-group" aria-label="${t(s.lang, "language")}">${languages.map(k => `<button type="button" class="language-button" data-action="language" data-lang="${k}" aria-pressed="${s.lang === k}">${k.toUpperCase()}</button>`).join("")}</div>${s.presentationMode ? "" : s.signedIn ? `${s.role === "employee" && canPage(s, "profile") ? `<button type="button" class="text-button account-profile" data-action="navigate" data-page="profile" ${s.page === "profile" ? 'aria-current="page"' : ""}>${t(s.lang, "profile")}</button>` : ""}<button type="button" class="text-button" data-action="sign-out">${t(s.lang, "signOut")}</button>` : !s.loading ? `<button type="button" class="text-button" data-action="help">${t(s.lang, "help")}</button>` : ""}</div>
      ${notificationsPanel(s)}
    </header>
    <div class="${s.signedIn ? "workspace-layout" : "guest-layout"}">${navigation(s)}<main class="main-shell ${s.loading || (!s.signedIn && s.page === "login") ? "main-shell--login" : ""}" id="main" tabindex="-1">${s.signedIn ? `<div class="workspace-content">${pageContent}</div>${footer}` : pageContent}</main></div>
    ${s.signedIn ? "" : footer}
    ${careerReferenceDialog(s)}
    ${adminManagementDialog(s)}
    ${careerHistoryDialog(s)}
    ${careerSupplementDialog(s)}
    ${careerActionConfirmationView(s)}
    ${careerExportConfirmation(s)}
    ${manualSignatureDialog(s)}
    ${actionConfirmationView(s)}
    ${s.toast ? `<div class="toast" role="status">${t(s.lang, s.toast)}</div>` : ""}
  </div>`;
}

export function queueResults(s) {
  const feedback = documentRequestFeedback(s);
  if (feedback) return feedback;
  const term = s.search.trim().toLocaleLowerCase();
  return documentRequestList(s, s.requests.filter(r => s.documentRequestPage || (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${r.person?.name || ""}`.toLocaleLowerCase().includes(term))).sort((a, b) => b.id - a.id), false);
}
