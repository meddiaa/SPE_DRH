import { rolePages } from "../app/state.js";
import { canPage } from "../app/access.js";
import { render } from "../views.js";
import { t } from "../shared/i18n.js";
import { createCivilStatusController, careerSectionPages } from "../features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../features/hr/administrative-status-controller.js";
import { presentationRoles, presentationState } from "./state.js";
import { loadPresentationPersonnel } from "./career-registry.js";
import { updateCareerFilter, readCareerFilters, resetCareerFilters } from "../features/hr/career-registry-filters.js";
import { refreshCareerComputedControls } from "../features/hr/career-calculations.js";
import { createCareerSectionController, isCareerList } from "../features/hr/career-section-controller.js";
import { restorePageLocation, rememberPageLocation } from "../app/location.js";
import { focusFormStep } from "../ui/navigation.js";

const app = document.getElementById("app");
const initialRole = location.hash.slice(1).split("/")[0];
let state = presentationState(presentationRoles.includes(initialRole) ? initialRole : "employee");
state.page = restorePageLocation(state, location.hash, true);
state.careerMenuOpen = careerSectionPages.has(state.page) || state.page === "careers";
if (isCareerList(state)) loadPresentationPersonnel(state);
let civilStatus = createCivilStatusController({ state, draw });
let administrativeStatus = createAdministrativeStatusController({ state, draw });
let careerSections = createCareerSectionController({ state, civilStatus, administrativeStatus, draw });
let noticeTimer;

function draw(focusHeading = false) {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = `${t(state.lang, "portal")} · ${t(state.lang, "ministry")}`;
  app.innerHTML = render(state);
  rememberPageLocation(state, true);
  if (focusHeading) {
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
  if (!rolePages[state.role].has(page) || !canPage(state, page)) return;
  careerSections.reset();
  if (careerSectionPages.has(page) || page === "careers") state.careerMenuOpen = true;
  else state.careerWorkbookContext = {};
  state.page = page;
  if (isCareerList(state)) loadPresentationPersonnel(state);
  else { state.careerEmployees = []; state.careerTotal = 0; }
  state.menuOpen = false;
  draw();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function readOnlyNotice() {
  clearTimeout(noticeTimer);
  state.toast = "presentationNotice";
  draw();
  noticeTimer = setTimeout(() => { state.toast = ""; draw(); }, 3000);
}

app.addEventListener("change", event => {
  if (updateCareerFilter(state, event.target)) return;
  if (event.target.id === "presentation-role" && presentationRoles.includes(event.target.value)) {
    clearTimeout(noticeTimer);
    civilStatus.clear();
    administrativeStatus.clear();
    state = presentationState(event.target.value, state.lang);
    civilStatus = createCivilStatusController({ state, draw });
    administrativeStatus = createAdministrativeStatusController({ state, draw });
    careerSections = createCareerSectionController({ state, civilStatus, administrativeStatus, draw });
    history.replaceState(null, "", `#${state.role}`);
    draw();
    window.scrollTo({ top: 0, behavior: "instant" });
  } else if (event.target.id === "request-category") {
    state.formKind = event.target.value;
    state.formType = "";
    draw();
  } else if (event.target.id === "request-document-type") {
    state.formType = event.target.value;
  } else if (event.target.id?.startsWith("civil-")) {
    civilStatus.updateField(event.target.name, event.target.value);
    refreshCareerComputedControls(state, app);
  } else if (event.target.id?.startsWith("administrative-status-")) {
    administrativeStatus.updateField(event.target.name, event.target.value);
    refreshCareerComputedControls(state, app);
  }
});

app.addEventListener("input", event => {
  if (updateCareerFilter(state, event.target)) return;
  if (event.target.id?.startsWith("civil-")) civilStatus.updateField(event.target.name, event.target.value);
  else if (event.target.id?.startsWith("administrative-status-")) administrativeStatus.updateField(event.target.name, event.target.value);
  refreshCareerComputedControls(state, app);
});

app.addEventListener("click", event => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action } = target.dataset;
  if (action === "language" && ["fr", "en", "ar"].includes(target.dataset.lang)) {
    state.lang = target.dataset.lang;
    draw();
  } else if (action === "menu") {
    state.menuOpen = !state.menuOpen;
    draw();
  } else if (action === "toggle-career-menu") {
    if (state.role !== "hr" || !canPage(state, "careers")) return;
    state.careerMenuOpen = !state.careerMenuOpen;
    draw();
    app.querySelector('[data-action="toggle-career-menu"]')?.focus({ preventScroll: true });
  } else if (action === "career-new-record") {
    careerSections.begin(target.dataset.section);
  } else if (action === "career-toggle-inspection") {
    careerSections.toggleInspection();
  } else if (action === "career-inspect-step") {
    careerSections.inspectStep(target.dataset.step);
  } else if (action === "civil-status-edit") {
    civilStatus.edit(target.dataset.step ? Number(target.dataset.step) : 1);
  } else if (action === "civil-status-back") {
    civilStatus.back();
  } else if (action === "administrative-status-edit") {
    administrativeStatus.edit(target.dataset.step ? Number(target.dataset.step) : 1);
  } else if (action === "administrative-status-back") {
    administrativeStatus.back();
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
  } else if (action === "request-next" && state.formKind && state.formType) {
    state.step = 2;
    draw();
  } else if (action === "request-back") {
    state.step = 1;
    draw();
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
      "account-requests": "accountRequests", users: "users", "document-catalog": "documentCatalog",
      "leave-types": "leaveTypes", "queue-submitted": "requests", "queue-in_progress": "requests",
      "queue-approved": "requests", requests: "requests"
    };
    if (destinations[action]) go(destinations[action]);
    else readOnlyNotice();
  }
});

app.addEventListener("submit", event => {
  event.preventDefault();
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
  readOnlyNotice();
});

window.addEventListener?.("pagehide", () => { civilStatus.clear(); administrativeStatus.clear(); state.careerWorkbookContext = {}; draw(); });
draw();
