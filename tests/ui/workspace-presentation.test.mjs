import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { navigation } from "../../src/ui/navigation.js";
import { render } from "../../src/views.js";

function signedIn(role, lang, page = "dashboard", overrides = {}) {
  const permissions = role === "hr"
    ? ["employees.view", "employees.manage"]
    : ["users.view"];
  return {
    ...structuredClone(initialState), signedIn: true, role, lang, page,
    user: { displayName: "Agent RH", permissions }, ...overrides
  };
}

test("HR navigation omits retired payroll, help and illustrative documents", () => {
  const html = navigation(signedIn("hr", "en"));
  assert.doesNotMatch(html, /data-page="payroll"|data-page="help"/u);
  assert.doesNotMatch(html, /data-page="documents"/u);
});

test("career submenu return control names the HR workspace in all interface languages", () => {
  const labels = {
    fr: "Navigation RH",
    en: "HR navigation",
    ar: "قائمة الموارد البشرية"
  };
  for (const [lang, label] of Object.entries(labels)) {
    const html = navigation(signedIn("hr", lang, "careerCivilStatus", { careerMenuOpen: true }));
    assert.ok(html.includes(label), `${lang} return control should identify HR navigation`);
    assert.doesNotMatch(html, /Retour au menu principal|Back to main menu|العودة إلى القائمة الرئيسية/u);
  }
});

test("shared failure feedback is translated, dismissible and excludes raw server details", () => {
  for (const lang of ["ar", "fr", "en"]) {
    const html = render({ ...structuredClone(initialState), lang, loading: false, requestFailure: {
      code: "SERVICE_UNAVAILABLE", status: 503, uncertain: true,
      requestId: "11111111-1111-4111-8111-111111111111", error: "synthetic private SQL" } });
    assert.match(html, /id="request-feedback-title"/);
    assert.match(html, /role="alert"/);
    assert.match(html, /data-action="dismiss-request-failure"/);
    assert.match(html, /11111111-1111-4111-8111-111111111111/);
    assert.doesNotMatch(html, /synthetic private SQL/);
  }
});
