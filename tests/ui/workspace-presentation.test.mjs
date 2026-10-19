import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { navigation } from "../../src/ui/navigation.js";

function signedIn(role, lang, page = "dashboard", overrides = {}) {
  const permissions = role === "hr"
    ? ["employees.view", "employees.manage", "payroll.view"]
    : ["users.view"];
  return {
    ...structuredClone(initialState), signedIn: true, role, lang, page,
    user: { displayName: "Agent RH", permissions }, ...overrides
  };
}

test("HR navigation exposes implemented payroll and omits the illustrative documents page", () => {
  const html = navigation(signedIn("hr", "en"));
  assert.match(html, /data-page="payroll"/u);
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
