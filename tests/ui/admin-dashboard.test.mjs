import assert from "node:assert/strict";
import test from "node:test";
import { adminDashboard } from "../../src/features/admin/views.js";

const NOW = new Date("2026-09-29T23:30:00.000Z"); // 30 September in Algiers.

function dashboardState(overrides = {}) {
  return {
    lang: "fr",
    user: { permissions: ["accounts.review", "users.view", "catalog.manage", "leave_types.manage"] },
    registrationRequests: [
      { status: "pending", submittedAt: "2026-09-29T23:15:00.000Z" },
      { status: "approved", submittedAt: "2026-09-29T23:20:00.000Z" },
      { status: "rejected", submittedAt: "2026-09-29T22:50:00.000Z" }
    ],
    registrationLoading: false, registrationError: "",
    accessUsers: [{}, {}, {}], accessLoading: false, accessError: "",
    documentCatalog: [{ active: true }, { active: true }, { active: false }],
    catalogLoading: false, catalogError: "",
    leaveTypes: [{ active: true }, { active: false }],
    leaveLoading: false, leaveError: "",
    requests: [],
    ...overrides
  };
}

function cards(html) {
  return new Map([...html.matchAll(/<span class="stat-card__value">([^<]*)<\/span><span class="stat-card__label">([^<]*)<\/span>/gu)]
    .map(([, value, label]) => [label, value]));
}

test("admin dashboard shows six verifiable operational counts in Algiers time", () => {
  const html = adminDashboard(dashboardState(), NOW);
  assert.deepEqual(cards(html), new Map([
    ["Demandes de compte à traiter", "1"],
    ["Demandes de compte aujourd’hui", "2"],
    ["Comptes utilisateurs", "3"],
    ["Demandes de compte refusées", "1"],
    ["Types de documents disponibles", "2"],
    ["Types de congés disponibles", "1"]
  ]));
  assert.match(html, /class="stat-grid stat-grid--admin"/u);
  assert.doesNotMatch(html, /Visiteurs aujourd’hui|Demandes de documents aujourd’hui|Demandes de congés aujourd’hui/u);
});

test("admin dashboard does not show zero when source lists could not load", () => {
  const html = adminDashboard(dashboardState({
    registrationRequests: [], registrationError: "reviewUnavailable",
    accessUsers: [], accessError: "accessUnavailable",
    documentCatalog: [], catalogError: "catalogUnavailable",
    leaveTypes: [], leaveError: "leaveUnavailable"
  }), NOW);
  assert.equal(cards(html).size, 6);
  assert.ok([...cards(html).values()].every(value => value === "—"));
});

test("admin dashboard card labels are available in English and Arabic", () => {
  assert.match(adminDashboard(dashboardState({ lang: "en" }), NOW), /Account requests today/u);
  assert.match(adminDashboard(dashboardState({ lang: "ar" }), NOW), /طلبات الحساب اليوم/u);
});
