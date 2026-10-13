import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { render } from "../../src/views.js";
import { navigation } from "../../src/ui/navigation.js";
import { employeeDashboard, myRequests, myDocuments } from "../../src/features/employee/views.js";
import { leaveList } from "../../src/features/leaves/request-views.js";
import { accountRequestResults } from "../../src/features/admin/views.js";
import { createAuthController } from "../../src/features/auth/controller.js";
import { pageLocation, restorePageLocation } from "../../src/app/location.js";
import { canPage } from "../../src/app/access.js";

const permissions = {
  employee: ["requests.create", "requests.view_own", "documents.view_own"],
  hr: ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "payroll.view", "history.view"],
  admin: ["accounts.review", "users.view", "audit.view", "catalog.manage", "leave_types.manage", "career_references.manage"]
};
function pageState(role = "employee", overrides = {}) {
  return { ...structuredClone(initialState), lang: "fr", signedIn: true, loading: false, role, page: "dashboard",
    user: { displayName: "Agent <test>", username: "agent@example.test", employeeNumber: "EMP-20", permissions: permissions[role] },
    ...overrides };
}

test("reference tables have an admin-only sidebar page, even with forged HR permissions", () => {
  const admin = pageState("admin", { page: "careerReferences" });
  assert.equal(canPage(admin, "careerReferences"), true);
  assert.match(navigation(admin), /data-page="careerReferences"/u);
  assert.match(render(admin), /data-action="career-reference-open"/u);
  for (const role of ["hr", "employee"]) {
    const other = pageState(role, { page: "careerReferences",
      user: { permissions: [...permissions[role], "career_references.manage"] } });
    assert.equal(canPage(other, "careerReferences"), false);
    assert.doesNotMatch(navigation(other), /data-page="careerReferences"/u);
    assert.doesNotMatch(render(other), /data-action="career-reference-open"/u);
  }
  assert.equal(canPage(pageState("admin", { user: { permissions: [] } }), "careerReferences"), false);
});

test("refresh restores the requested section only after session role and permissions are verified", async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  try {
    for (const [role, hash, revoked, expected] of [
      ["hr", "#careerCivilStatus", false, "careerCivilStatus"],
      ["hr", "#careerCurrentSituation", false, "careerCurrentSituation"],
      ["hr", "#employees", false, "employees"],
      ["admin", "#users", false, "users"],
      ["admin", "#careerReferences", false, "careerReferences"],
      ["admin", "#careerReferences", true, "dashboard"],
      ["hr", "#careerReferences", false, "dashboard"],
      ["employee", "#myRequests", false, "myRequests"],
      ["hr", "#careerCivilStatus", true, "dashboard"],
      ["employee", "#careerCivilStatus", false, "dashboard"],
      ["hr", "#users", false, "dashboard"],
      ["hr", "#unknown", false, "dashboard"]
    ]) {
      const state = pageState(role, { signedIn: false, role: null, page: "login", loading: true });
      const user = { role, permissions: revoked ? [] : permissions[role] };
      globalThis.window = { location: { pathname: `/${role}`, hash }, history: { replaceState() {} } };
      globalThis.fetch = async () => ({ status: 200, ok: true, headers: { get: () => "application/json" },
        json: async () => ({ user, csrfToken: "verified-session" }) });
      const destinations = [];
      const controller = createAuthController({ state, draw() {}, go(page) { destinations.push(page); state.page = page; },
        flash() {}, onAdminSession() {}, onSession() {} });
      await controller.initializeAuth();
      assert.equal(state.page, expected, `${role}/${hash}`);
      assert.deepEqual(destinations, [expected], "Restoration runs normal page loading");
      assert.equal(state.signedIn, true);
    }
    globalThis.window = { location: { pathname: "/hr", hash: "#careerCivilStatus" }, history: { replaceState() {} } };
    globalThis.fetch = async () => ({ status: 401, ok: false, headers: { get: () => "application/json" },
      json: async () => ({ csrfToken: "guest-token" }) });
    const guest = pageState("hr", { signedIn: false, page: "login", loading: true });
    const controller = createAuthController({ state: guest, draw() {}, go() { assert.fail("A guest must not restore a protected page"); },
      flash() {}, onAdminSession() {}, onSession() {} });
    await controller.initializeAuth();
    assert.equal(guest.signedIn, false);
    assert.equal(guest.page, "login");
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch; else globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
  }
});

test("page locations retain only permitted section names and omit personal record context", () => {
  const state = pageState("hr", { page: "careerCurrentSituation", careerSelectedEmployeeId: 123,
    civilStatusDraft: { nin: "PRIVATE_IDENTIFIER" }, careerRecordReason: "PRIVATE_CORRECTION", csrfToken: "PRIVATE_TOKEN" });
  assert.equal(pageLocation(state), "/hr#careerCurrentSituation");
  assert.equal(pageLocation(state, true), "#hr/careerCurrentSituation");
  assert.equal(restorePageLocation(state, "#hr/careerCurrentSituation", true), "careerCurrentSituation");
  for (const hash of ["#admin/users", "#hr/users", "#hr/careerCurrentSituation/123", "#hr/<script>"]) {
    assert.equal(restorePageLocation(state, hash, true), "dashboard");
  }
  for (const hash of ["#users", "#constructor", "#careerCurrentSituation?nin=PRIVATE", "#" + "a".repeat(101)]) {
    assert.equal(restorePageLocation(state, hash), "dashboard");
  }
  for (const [role, page, parent] of [["employee", "detail", "myRequests"], ["hr", "detail", "requests"],
    ["employee", "leaveDetail", "myLeaves"], ["hr", "leaveDetail", "leave"], ["admin", "accountRequestDetail", "accountRequests"]]) {
    assert.equal(pageLocation(pageState(role, { page, selectedId: 123 })), `/${role}#${parent}`);
    assert.equal(restorePageLocation(pageState(role), `#${page}`), parent);
  }
  assert.equal(pageLocation({ ...state, signedIn: false }), "/");
});

test("employee navigation groups the available tasks and exposes a controlled mobile menu", () => {
  const html = render(pageState());
  assert.match(html, /<aside[^>]+id="workspace-sidebar"/u);
  assert.match(html, /aria-controls="workspace-sidebar" aria-expanded="false"/u);
  assert.match(html, /Faire une demande/u);
  assert.match(html, /Suivre mes demandes/u);
  assert.match(html, /data-page="newRequest"/u);
  assert.match(html, /data-page="leaveRequest"/u);
  assert.doesNotMatch(html, /data-page="users"|data-page="careers"/u);
  assert.doesNotMatch(html, /Agent <test>/u);
});

test("a request detail keeps its parent section visibly selected", () => {
  for (const [role, page, want] of [
    ["employee", "detail", "myRequests"], ["employee", "leaveDetail", "myLeaves"],
    ["hr", "detail", "requests"], ["hr", "leaveDetail", "leave"],
    ["admin", "accountRequestDetail", "accountRequests"]
  ]) {
    const html = render(pageState(role, { page }));
    const active = [...html.matchAll(/data-page="([^"]+)" aria-current="page"/gu)].map(match => match[1]);
    assert.deepEqual(active, [want], `${role}/${page} must identify its parent section`);
  }
});

test("navigation hides every task for which the session lacks permission", () => {
  const html = render(pageState("hr", { user: { displayName: "Limited RH", permissions: ["employees.view"] } }));
  assert.match(html, /data-page="employees"/u);
  assert.doesNotMatch(html, /data-page="requests"|data-page="careers"|data-page="payroll"|data-page="documents"/u);
});

test("signed-out screens do not expose workspace navigation", () => {
  const html = render(pageState("employee", { signedIn: false, role: null, user: null, page: "login" }));
  assert.doesNotMatch(html, /id="workspace-sidebar"|data-action="menu"/u);
});

test("employee home makes both request journeys available without leaking another employee's request", () => {
  const html = employeeDashboard(pageState("employee", {
    requests: [
      { id: 1, employee: "self", type: "workCertificate", status: "issued", created: "2026-10-01", history: [] },
      { id: 999, employee: "other", type: "private-document", status: "submitted", created: "2026-10-05", history: [] }
    ],
    employeeLeaveRequests: [{ id: 2, reference: "CONGE-000002", typeNames: { fr: "Congé annuel" }, status: "submitted", submittedAt: "2026-10-04" }]
  }));
  assert.match(html, /data-action="new-request"/u);
  assert.match(html, /data-action="leave-request"/u);
  assert.match(html, /data-action="open-leave-request" data-id="2"/u);
  assert.match(html, /Congé annuel/u);
  assert.doesNotMatch(html, /private-document|DEM-000999/u);
});

test("sidebar hides leave counts while requests are unavailable", () => {
  const html = render(pageState("employee", { leaveRequestsError: "leaveRequestUnavailable",
    employeeLeaveRequests: leaveRequests }));
  assert.doesNotMatch(html.match(/data-page="myLeaves"[\s\S]*?<\/button>/u)?.[0] || "", /nav-link__badge/u);
});

test("the same task navigation works in French, English and Arabic", () => {
  for (const [lang, label] of [["fr", "Faire une demande"], ["en", "Make a request"], ["ar", "تقديم طلب"]]) {
    const html = render(pageState("employee", { lang, menuOpen: true }));
    assert.ok(html.includes(label));
    assert.match(html, /aria-controls="workspace-sidebar" aria-expanded="true"/u);
    assert.match(html, /data-page="leaveRequest"/u);
  }
});

test("RH document screens show an unavailable source and retry instead of an empty queue", () => {
  for (const page of ["dashboard", "requests", "documents"]) {
    const html = render(pageState("hr", { page, documentRequestsError: "documentRequestsUnavailable" }));
    assert.match(html, /role="alert"/u, page);
    assert.match(html, /data-action="reload-document-requests"/u, page);
    assert.doesNotMatch(html, /stat-card__value">0</u, page);
  }
});

const documents = [
  { id: 1, employee: "self", type: "workCertificate", status: "submitted", created: "2026-10-04", history: [] },
  { id: 2, employee: "self", type: "workCertificate", status: "issued", created: "2026-10-03", issuedAt: "2026-10-05", history: [] },
  { id: 999, employee: "other", type: "private-document", status: "issued", created: "2026-10-05", history: [] }
];
const leaveRequests = [
  { id: 10, reference: "CONGE-000010", typeNames: { fr: "Congé <annuel>" }, status: "submitted", startDate: "2026-11-01", endDate: "2026-11-03", days: 3, submittedAt: "2026-10-05" },
  { id: 11, reference: "CONGE-000011", typeNames: { fr: "Congé exceptionnel" }, status: "approved", startDate: "2026-11-05", endDate: "2026-11-05", days: 1, submittedAt: "2026-10-03" }
];

test("home prioritizes quick actions and removes the count strip and help promotion", () => {
  const html = employeeDashboard(pageState("employee", { requests: documents, employeeLeaveRequests: leaveRequests }));
  assert.ok(html.indexOf('class="task-grid"') < html.indexOf('id="recent-requests-title"'));
  assert.doesNotMatch(html, /request-summary|stat-card|assistance-card|Besoin d’aide|Vos demandes en un coup d’œil/u);
  assert.equal((html.match(/<li class="record-card"/gu) || []).length, 3);
  assert.doesNotMatch(html, /CONGE-000011/u);
  assert.doesNotMatch(html, /private-document|DEM-000999/u);
});

test("employee sidebar shows only positive counts for that employee on the matching links", () => {
  const html = render(pageState("employee", { requests: documents, employeeLeaveRequests: leaveRequests }));
  for (const page of ["myRequests", "myLeaves", "myDocuments"]) {
    const item = html.match(new RegExp(`data-page="${page}"[\\s\\S]*?<\\/button>`, "u"))?.[0] || "";
    assert.match(item, /class="nav-link__badge"[^>]*>1<\/span>/u, page);
  }
  assert.equal((html.match(/class="nav-link__badge"/gu) || []).length, 3);
  assert.doesNotMatch(html, /private-document|DEM-000999/u);
  const zero = render(pageState("employee", { requests: [], employeeLeaveRequests: [] }));
  assert.doesNotMatch(zero, /nav-link__badge/u);
  const loading = render(pageState("employee", { requests: documents, employeeLeaveRequests: leaveRequests,
    documentRequestsLoading: true, leaveRequestsLoading: true }));
  assert.doesNotMatch(loading, /nav-link__badge/u);
  const limited = render(pageState("employee", { requests: documents, employeeLeaveRequests: leaveRequests,
    user: { displayName: "Limited", permissions: ["requests.create", "requests.view_own"] } }));
  assert.doesNotMatch(limited, /data-page="myDocuments"/u);
  assert.equal((limited.match(/class="nav-link__badge"/gu) || []).length, 2);
  for (const role of ["hr", "admin"]) {
    const other = navigation(pageState(role, { requests: documents, employeeLeaveRequests: leaveRequests }));
    assert.doesNotMatch(other, /nav-link__badge/u);
  }
  for (const lang of ["fr", "en", "ar"]) {
    const translated = navigation(pageState("employee", { lang, requests: documents, employeeLeaveRequests: leaveRequests }));
    assert.equal((translated.match(/class="nav-link__badge"/gu) || []).length, 3, lang);
    assert.match(translated, /aria-label="1 [^"]+"/u, lang);
  }
});

test("employee document and download cards preserve ownership, escaping and action targets", () => {
  const state = pageState("employee", { requests: documents,
    documentCatalog: [{ id: "workCertificate", names: { fr: '<img src=x onerror="alert(1)">' } }] });
  const requests = myRequests(state);
  assert.equal((requests.match(/<li class="record-card"/gu) || []).length, 2);
  assert.match(requests, /data-action="open-request" data-id="1"/u);
  const downloads = myDocuments(state);
  assert.equal((downloads.match(/<li class="record-card"/gu) || []).length, 1);
  assert.match(downloads, /data-action="download" data-id="2"/u);
  for (const html of [requests, downloads]) {
    assert.doesNotMatch(html, /<img|private-document|DEM-000999/u);
    assert.match(html, /&lt;img src=x/u);
  }
});

test("issued leave papers appear in employee documents with the leave download action", () => {
  const state = pageState("employee", { employeeLeaveRequests: [{ id: 11, reference: "CONGE-000011", status: "approved",
    documentAvailable: true, issuedAt: "2026-10-08T09:00:00.000Z", typeNames: { fr: "Congé annuel", en: "Annual leave", ar: "إجازة سنوية" } }],
    user: { permissions: ["documents.view_own"] } });
  const html = myDocuments(state);
  assert.match(html, /Congé annuel/u);
  assert.match(html, /data-action="download-leave-paper" data-id="11"/u);
  assert.match(html, /status--issued/u);
  const sidebar = navigation(state);
  assert.match(sidebar, /data-page="myDocuments"[\s\S]*?class="nav-link__badge"[^>]*>1<\/span>/u);
});

test("leave cards retain date and duration information and status/search filters", () => {
  const state = pageState("employee", { employeeLeaveRequests: leaveRequests, leaveRequestStatus: "submitted", leaveRequestSearch: "annuel" });
  const html = leaveList(state);
  assert.equal((html.match(/<li class="record-card"/gu) || []).length, 1);
  assert.match(html, /Congé &lt;annuel&gt;/u);
  assert.match(html, /2026-11-01/u);
  assert.match(html, /3 jours/u);
  assert.match(html, /data-action="open-leave-request" data-id="10"/u);
  assert.doesNotMatch(html, /CONGE-000011/u);
});

test("account request cards retain review actions and filtered results", () => {
  const state = pageState("admin", { accountRequestStatus: "pending", accountRequestSearch: "Agent",
    registrationRequests: [
      { requestId: "ACC-1", firstName: "Agent", lastName: "<test>", employeeNumber: "EMP-1", email: "agent@example.test", status: "pending", submittedAt: "2026-10-05" },
      { requestId: "ACC-2", firstName: "Agent", lastName: "Other", status: "approved", submittedAt: "2026-10-04" }
    ] });
  const html = accountRequestResults(state);
  assert.equal((html.match(/<li class="record-card"/gu) || []).length, 1);
  assert.match(html, /data-action="open-account-request" data-id="ACC-1"/u);
  assert.match(html, /Agent &lt;test&gt;/u);
  assert.doesNotMatch(html, /ACC-2|Agent <test>/u);
});
