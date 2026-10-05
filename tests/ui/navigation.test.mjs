import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { render } from "../../src/views.js";
import { employeeDashboard } from "../../src/features/employee/views.js";

const permissions = {
  employee: ["requests.create", "requests.view_own", "documents.view_own"],
  hr: ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "payroll.view", "history.view"],
  admin: ["accounts.review", "users.view", "audit.view", "catalog.manage", "leave_types.manage"]
};
function pageState(role = "employee", overrides = {}) {
  return { ...structuredClone(initialState), signedIn: true, loading: false, role, page: "dashboard",
    user: { displayName: "Agent <test>", username: "agent@example.test", employeeNumber: "EMP-20", permissions: permissions[role] },
    ...overrides };
}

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

test("unavailable leave data is shown as unavailable rather than a zero count", () => {
  const html = employeeDashboard(pageState("employee", { leaveRequestsError: "leaveRequestUnavailable" }));
  assert.match(html, /stat-card__value">—<\/span><span class="stat-card__label">Congés en attente/u);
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
