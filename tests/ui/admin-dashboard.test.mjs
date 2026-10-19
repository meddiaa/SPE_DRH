import assert from "node:assert/strict";
import test from "node:test";
import { adminDashboard } from "../../src/features/admin/views.js";
import { t } from "../../src/shared/i18n.js";

function dashboardState(overrides = {}) {
  return {
    lang: "fr",
    user: { permissions: ["users.view", "catalog.manage", "leave_types.manage"] },
    accessUsers: [{}, {}, {}], accessLoading: false, accessError: "",
    documentCatalog: [{ active: true }, { active: true }, { active: false }],
    catalogLoading: false, catalogError: "",
    leaveTypes: [{ active: true }, { active: false }],
    leaveLoading: false, leaveError: "",
    ...overrides
  };
}

function cards(html) {
  return new Map([...html.matchAll(/<span class="stat-card__value">([^<]*)<\/span><span class="stat-card__label">([^<]*)<\/span>/gu)]
    .map(([, value, label]) => [label, value]));
}

test("admin dashboard shows only verifiable users and service-catalog counts", () => {
  const html = adminDashboard(dashboardState());
  assert.deepEqual(cards(html), new Map([
    [t("fr", "userAccounts"), "3"],
    [t("fr", "activeDocumentTypes"), "2"],
    [t("fr", "activeLeaveTypes"), "1"]
  ]));
  assert.match(html, /class="stat-grid stat-grid--admin"/u);
  assert.doesNotMatch(html, /Demandes de compte|Account requests|طلبات الحساب/u);
});

test("admin dashboard does not show zero when source lists could not load", () => {
  const html = adminDashboard(dashboardState({
    accessUsers: [], accessError: "accessUnavailable",
    documentCatalog: [], catalogError: "catalogUnavailable",
    leaveTypes: [], leaveError: "leaveUnavailable"
  }));
  assert.equal(cards(html).size, 3);
  assert.ok([...cards(html).values()].every(value => value === "—"));
});

test("remaining admin dashboard labels are available in English and Arabic", () => {
  assert.ok(adminDashboard(dashboardState({ lang: "en" })).includes(t("en", "userAccounts")));
  assert.ok(adminDashboard(dashboardState({ lang: "ar" })).includes(t("ar", "userAccounts")));
});
