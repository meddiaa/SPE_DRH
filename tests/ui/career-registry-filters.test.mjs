import assert from "node:assert/strict";
import test from "node:test";
import { updateCareerFilter, resetCareerFilters } from "../../src/features/hr/career-registry-filters.js";
import { presentationPersonnel, loadPresentationPersonnel } from "../../src/presentation/career-registry.js";
import { careerFilters } from "../../src/features/hr/career-filter-views.js";

const hr = () => ({ signedIn: true, role: "hr", page: "careers", user: { permissions: ["employees.manage"] },
  presentationMode: true, careerSearch: "", careerNameFilter: "", careerCodeFilter: "", careerStatusFilter: "" });

test("shared career filters escape values, retain status selection and label both actions in every language", () => {
  const actions = { fr: ["Appliquer les filtres", "Réinitialiser les filtres"], en: ["Apply filters", "Reset filters"], ar: ["تطبيق المرشحات", "إعادة ضبط المرشحات"] };
  for (const lang of ["fr", "en", "ar"]) {
    const html = careerFilters({ ...hr(), lang, careerSearch: '\"><script>alert(1)</script>', careerNameFilter: "O'Example", careerCodeFilter: "000123", careerStatusFilter: "ON_LEAVE" });
    assert.doesNotMatch(html, /<script>/u);
    assert.match(html, /&lt;script&gt;/u);
    assert.match(html, /O&#39;Example/u);
    assert.match(html, /value="ON_LEAVE" selected/u);
    assert.match(html, /id="career-code-filter" type="search" dir="ltr" maxlength="64" value="000123"/u);
    assert.equal((html.match(/<label for="career-/gu) || []).length, 4);
    assert.equal((html.match(/<button /gu) || []).length, 2);
    for (const label of actions[lang]) assert.ok(html.includes(label));
    assert.match(html, /type="button" data-action="career-reset-filters"/u);
  }
});

test("registry filters accept only known bounded controls from authorized HR", () => {
  const state = hr();
  assert.equal(updateCareerFilter(state, { id: "career-code-filter", value: "001234" }), true);
  assert.equal(state.careerCodeFilter, "001234");
  assert.equal(updateCareerFilter(state, { id: "career-code-filter", value: "x".repeat(65) }), false);
  assert.equal(updateCareerFilter(state, { id: "careerWorkbookContext", value: "forged" }), false);
  for (const override of [{ signedIn: false }, { role: "employee" }, { page: "dashboard" }, { user: { permissions: [] } }]) {
    const denied = { ...hr(), ...override };
    assert.equal(updateCareerFilter(denied, { id: "career-name-filter", value: "private" }), false);
    assert.equal(denied.careerNameFilter, "");
  }
});

test("presentation directory combines filters, clears selections and never fills missing codes", () => {
  const state = hr();
  state.careerNameFilter = "Nadia";
  state.careerCodeFilter = "19912";
  state.careerStatusFilter = "ON_LEAVE";
  state.careerWorkbookContext = { internalCode: "old-selection" };
  loadPresentationPersonnel(state);
  assert.deepEqual(state.careerEmployees.map(employee => employee.id), [9002]);
  assert.deepEqual(state.careerWorkbookContext, {});
  state.careerStatusFilter = "ACTIVE";
  loadPresentationPersonnel(state);
  assert.equal(state.careerTotal, 0);
  resetCareerFilters(state);
  loadPresentationPersonnel(state);
  assert.equal(state.careerTotal, 3);
  assert.equal(state.careerEmployees.find(employee => employee.id === 9003).internalCode, null);
  state.careerEmployees[0].firstName = "modified";
  assert.equal(presentationPersonnel[0].firstName, "Amine", "Rendered fixtures must be independent copies");
});
