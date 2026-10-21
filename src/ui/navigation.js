import { t } from "../shared/i18n.js";
import { canPage } from "../app/access.js";
import { h } from "./components.js";
import { icon } from "./icons.js";

// Keep step changes at the form content rather than returning to the page header.
export function focusFormStep(root) {
  const heading = root.querySelector("#civil-status-form .section-title, #administrative-status-form .section-title, .request-card .section-title") ||
    root.querySelector(".civil-status-card .detail-grid")?.closest?.(".civil-status-group")?.querySelector(".section-title");
  if (!heading?.scrollIntoView) return false;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: "start", behavior: "instant" });
  return true;
}

// One navigation definition for all workspaces. Permissions still come from the session.
const groups = {
  employee: [
    { items: [["dashboard", "home", "home"]] },
    { label: "makeRequest", items: [["newRequest", "requestDocument", "document"], ["leaveRequest", "leaveRequest", "calendar"]] },
    { label: "trackRequests", items: [["myRequests", "documentRequests", "history"], ["myLeaves", "leaveRequests", "calendar"]] },
    { items: [["myDocuments", "issuedDocuments", "document"]] }
  ],
  hr: [
    { items: [["dashboard", "dashboard", "home"]] },
    { label: "processRequests", items: [["requests", "requests", "document"], ["leave", "leave", "calendar"]] },
    { label: "managePersonnel", items: [["employees", "employees", "users"], ["careers", "careers", "career"], ["careerProgressionMenu", "careerProgressionMenu", "career"], ["careerProfessionalMenu", "careerSupplementGroup", "document"]] },
    { items: [["history", "history", "history"]] }
  ],
  admin: [
    { items: [["dashboard", "dashboard", "home"]] },
    { label: "manageAccess", items: [["users", "users", "user"]] },
    { label: "manageServices", items: [["documentCatalog", "documentCatalog", "document"], ["leaveTypes", "leaveTypes", "calendar"], ["careerReferences", "careerReferences", "career"]] },
    { items: [["history", "history", "history"]] }
  ]
};

function currentPage(s) {
  if (s.page === "detail") return s.role === "employee" ? "myRequests" : "requests";
  if (s.page === "leaveDetail") return s.role === "employee" ? "myLeaves" : "leave";
  return s.page;
}

const careerManagementPages = ["careers", "careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"];
const careerProgressionPages = ["careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory"];
const careerProfessionalPages = ["careerTermination", "careerSpecialCases", "careerTraining", "careerQualification", "careerTerminationReasons"];
const careerPages = [...careerManagementPages, ...careerProgressionPages, ...careerProfessionalPages];
const careerManagementItems = [
  ["careerCivilStatus", "careerCivilStatus"],
  ["careerInitialSituation", "careerInitialSituation"],
  ["careerCurrentSituation", "careerCurrentSituation"]
];
const careerProgressionGroups = [
  { label: "careerHistoryGroup", items: [
    ["careerRankHistory", "careerRankHistory"],
    ["careerSeniorPositionHistory", "careerSeniorPositionHistory"],
    ["careerSeniorFunctionHistory", "careerSeniorFunctionHistory"]
  ] }
];
const careerProfessionalGroups = [
  { label: "careerSupplementGroup", items: [
    ["careerTermination", "careerTermination"],
    ["careerSpecialCases", "careerSpecialCases"],
    ["careerTraining", "careerTraining"],
    ["careerQualification", "careerQualification"],
    ["careerTerminationReasons", "careerTerminationReasons"]
  ] }
];

const careerMenus = {
  management: { page: "careers", flag: "careerMenuOpen", action: "toggle-career-menu", id: "career-submenu",
    pages: careerManagementPages, groups: [{ label: "careerManagementGroup", items: careerManagementItems }] },
  progression: { page: "careerProgressionMenu", flag: "careerProgressionMenuOpen", action: "toggle-career-progression-menu",
    id: "career-progression-submenu", pages: careerProgressionPages, groups: careerProgressionGroups },
  professional: { page: "careerProfessionalMenu", flag: "careerProfessionalMenuOpen", action: "toggle-career-professional-menu",
    id: "career-professional-submenu", pages: careerProfessionalPages, groups: careerProfessionalGroups }
};

export const careerMenuActions = Object.freeze(Object.fromEntries(
  Object.entries(careerMenus).map(([kind, menu]) => [menu.action, kind])));

export function setCareerMenuForPage(state, page) {
  for (const menu of Object.values(careerMenus)) state[menu.flag] = menu.pages.includes(page);
}

export function toggleCareerMenu(state, kind) {
  if (!Object.hasOwn(careerMenus, kind)) return;
  const menu = careerMenus[kind];
  const open = !state[menu.flag];
  for (const item of Object.values(careerMenus)) state[item.flag] = false;
  state[menu.flag] = open;
}

function careerMenuKind(s) {
  return Object.keys(careerMenus).find(kind => s[careerMenus[kind].flag]) || "";
}

function employeeNavigationCounts(s) {
  if (s.role !== "employee") return {};
  const documents = s.documentRequestsLoading || s.documentRequestsError ? [] :
    s.requests.filter(request => request.employee === "self");
  return {
    myRequests: !s.documentRequestsLoading && !s.documentRequestsError ?
      [s.documentRequestPage ? ["submitted", "in_progress", "approved"].reduce((sum, status) => sum + (s.documentRequestPage.summary[status] || 0), 0) : documents.filter(request => ["submitted", "in_progress", "approved"].includes(request.status)).length, "documentsPending"] : null,
    myLeaves: !s.leaveRequestsLoading && !s.leaveRequestsError ?
      [s.leaveRequestPage ? s.leaveRequestPage.summary.submitted || 0 : s.employeeLeaveRequests.filter(request => request.status === "submitted").length, "leavesPending"] : null,
    myDocuments: !s.documentRequestsLoading && !s.documentRequestsError && !s.leaveRequestsLoading && !s.leaveRequestsError ?
      [(s.documentRequestPage ? s.documentRequestPage.summary.issued || 0 : documents.filter(request => request.status === "issued").length) +
        (s.leaveRequestPage ? s.leaveRequestPage.summary.issued || 0 : s.employeeLeaveRequests.filter(request => request.status === "approved" && request.documentAvailable === true).length),
      "documentsReady"] : null
  };
}

export function navigation(s) {
  if (!s.signedIn) return "";
  const active = currentPage(s);
  const visible = (groups[s.role] || []).map(group => ({ ...group, items: group.items.filter(([page]) => canPage(s, page)) }))
    .filter(group => group.items.length);
  const menuKind = s.role === "hr" ? careerMenuKind(s) : "";
  const focusedCareerMenu = !!menuKind && canPage(s, "careers");
  const displayed = focusedCareerMenu ? visible.map(group => ({ ...group,
    label: undefined,
    items: group.items.filter(([page]) => page === careerMenus[menuKind].page) })).filter(group => group.items.length) : visible;
  const sectionLabel = careerPages.includes(active) ? active : visible.flatMap(group => group.items).find(([page]) => page === active)?.[1] || "profile";
  const mobileSectionLabel = careerPages.includes(active) ?
    (active === "careers" ? "careers" : active) : sectionLabel;
  const title = t(s.lang, s.role === "employee" ? "personalWorkspace" : s.role === "hr" ? "hrWorkspace" : "adminWorkspace");
  const counts = employeeNavigationCounts(s);
  const badge = page => {
    const [count, label] = counts[page] || [];
    return count > 0 ? `<span class="nav-link__badge" aria-label="${h(`${count} ${t(s.lang, label)}`)}">${count}</span>` : "";
  };
  return `<div class="mobile-menu-bar"><button type="button" id="workspace-menu-toggle" class="nav-toggle" data-action="menu" aria-controls="workspace-sidebar" aria-expanded="${s.menuOpen}">${icon("menu")}<span>${t(s.lang, "menu")}</span><span class="nav-toggle__current">${t(s.lang, mobileSectionLabel)}</span></button></div>
    <aside id="workspace-sidebar" class="sidebar${s.menuOpen ? " is-open" : ""}">
      <div class="sidebar__identity"><span class="sidebar__eyebrow">${title}</span><strong><bdi>${h(s.user?.displayName || s.user?.username)}</bdi></strong></div>
      <nav class="sidebar__links" aria-label="${t(s.lang, "menu")}">${focusedCareerMenu ? `<button type="button" class="nav-back" data-action="${careerMenus[menuKind].action}">${icon("back")}<span>${h(t(s.lang, "careerNavigation"))}</span></button>` : ""}${displayed.map((group, index) => `<div class="nav-group"${group.label ? ` role="group" aria-labelledby="nav-group-${index}"` : ""}>
        ${group.label ? `<h2 id="nav-group-${index}" class="nav-group__title">${t(s.lang, group.label)}</h2>` : ""}
        ${group.items.map(([page, label, pictogram]) => Object.values(careerMenus).some(menu => menu.page === page) ? (() => {
          const [kind, menu] = Object.entries(careerMenus).find(([, value]) => value.page === page);
          const open = focusedCareerMenu && menuKind === kind;
          const inCareerSection = menu.pages.includes(active);
          const submenuId = menu.id;
          const groupsToRender = menu.groups;
          const submenu = groupsToRender.map((childGroup, groupIndex) => {
            const items = childGroup.items.filter(([childPage]) => canPage(s, childPage));
            if (!items.length) return "";
            return `<section class="nav-submenu__group" aria-labelledby="${submenuId}-group-${groupIndex}"><h3 id="${submenuId}-group-${groupIndex}" class="nav-group__title">${h(t(s.lang, childGroup.label))}</h3>${items.map(([childPage, childLabel]) => `<button type="button" class="nav-link nav-link--subitem" data-action="navigate" data-page="${childPage}" ${active === childPage ? 'aria-current="page"' : ""}><span>${h(t(s.lang, childLabel))}</span></button>`).join("")}</section>`;
          }).join("");
          const toggleAction = menu.action;
          return `<button type="button" class="nav-link${inCareerSection ? " is-section-active" : ""}" data-action="${toggleAction}" data-page="${page}"${active === page ? ' aria-current="page"' : ""} aria-controls="${submenuId}" aria-expanded="${open}">${icon(pictogram)}<span>${h(t(s.lang, label))}</span><span class="nav-link__chevron">${icon("chevronDown")}</span></button><div id="${submenuId}" class="nav-submenu"${open ? "" : " hidden"}>${submenu}</div>`;
        })() : `<button type="button" class="nav-link" data-action="navigate" data-page="${page}" ${active === page ? 'aria-current="page"' : ""}>${icon(pictogram)}<span>${t(s.lang, label)}</span>${badge(page)}</button>`).join("")}
      </div>`).join("")}</nav>
    </aside>`;
}

export function createMenuController({ state, root }) {
  function setOpen(open, restoreFocus = false) {
    if (!state.signedIn) return;
    state.menuOpen = open;
    root.querySelector("#workspace-sidebar")?.classList.toggle("is-open", open);
    const toggle = root.querySelector("#workspace-menu-toggle");
    toggle?.setAttribute("aria-expanded", String(open));
    if (restoreFocus) toggle?.focus({ preventScroll: true });
  }
  return { toggle: () => setOpen(!state.menuOpen), close: () => setOpen(false, true) };
}

export function focusCareerMenu(root, section = "management") {
  const nav = root.querySelector(".sidebar__links");
  if (nav) nav.scrollTop = 0;
  const action = careerMenus[section]?.action || careerMenus.management.action;
  const target = root.querySelector(`.nav-link[data-action="${action}"]`);
  target?.focus({ preventScroll: true });
  const navRect = nav?.getBoundingClientRect?.();
  const targetRect = target?.getBoundingClientRect?.();
  if (navRect && targetRect && targetRect.bottom > navRect.bottom) {
    nav.scrollTop += targetRect.bottom - navRect.bottom;
  }
}

// Measure the localized identity once per layout change, never redraw on scroll.
// The page has native scrolling; only navigation that cannot fit its viewport
// scrolls separately. ResizeObserver also handles fonts and language changes.
export function createWorkspaceScrolling({ root }) {
  const view = globalThis.window;
  const style = globalThis.document?.documentElement?.style;
  const measurements = new Map();
  let identity, observer, pending = false;
  const write = (name, value) => {
    const pixels = `${Math.ceil(value)}px`;
    if (measurements.get(name) === pixels) return;
    measurements.set(name, pixels);
    style?.setProperty(name, pixels);
  };
  function update() {
    pending = false;
    const height = identity?.getBoundingClientRect?.().height || 0;
    if (!height) return;
    write("--identity-height", height);
    const sidebarTop = root.querySelector("#workspace-sidebar")?.getBoundingClientRect?.().top ?? height;
    write("--workspace-top", Math.max(height, sidebarTop));
  }
  function schedule() {
    if (pending) return;
    pending = true;
    if (view?.requestAnimationFrame) view.requestAnimationFrame(update);
    else update();
  }
  function sync() {
    const next = root.querySelector(".identity-band");
    if (next !== identity) {
      observer?.disconnect();
      identity = next;
      if (identity && typeof globalThis.ResizeObserver === "function") {
        observer = new ResizeObserver(schedule);
        observer.observe(identity);
      }
    }
    update();
  }
  function pageTop(previousScroll = view?.scrollY || 0) {
    const workspace = root.querySelector(".workspace-layout");
    const rect = workspace?.getBoundingClientRect?.();
    const height = identity?.getBoundingClientRect?.().height || 0;
    return rect ? Math.max(0, Math.min(previousScroll, rect.top + (view?.scrollY || 0) - height)) : 0;
  }
  view?.addEventListener?.("scroll", schedule, { passive: true });
  view?.addEventListener?.("resize", schedule, { passive: true });
  // Keyboard users can reveal the dismissed account/language controls on focus.
  view?.addEventListener?.("focusin", event => {
    if (!event.target?.closest?.(".header-controls")) return;
    const bottom = identity?.getBoundingClientRect?.().bottom;
    const top = event.target.getBoundingClientRect?.().top;
    if (top < bottom) view.scrollTo({ top: 0, behavior: "instant" });
  });
  return { sync, pageTop };
}
