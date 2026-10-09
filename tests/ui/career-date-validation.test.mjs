import assert from "node:assert/strict";
import test from "node:test";
import { algeriaToday, isValidCareerDate } from "../../src/shared/career-dates.js";
import { isValidCareerField } from "../../src/features/hr/career-field-validation.js";
import { careerFormField } from "../../src/features/hr/career-form-components.js";
import { createCareerFormController } from "../../src/features/hr/career-form-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";

const dateField = { name: "sampleDate", required: true, type: "date" };
const at = iso => new Date(iso);

test("Algiers civil day follows Africa/Algiers at UTC midnight boundaries", () => {
  assert.equal(algeriaToday(at("2025-01-01T22:59:59.999Z")), "2025-01-01");
  assert.equal(algeriaToday(at("2025-01-01T23:00:00.000Z")), "2025-01-02");
  assert.equal(isValidCareerDate("2025-01-01", at("2025-01-01T22:59:59.999Z")), true);
  assert.equal(isValidCareerDate("2025-01-02", at("2025-01-01T22:59:59.999Z")), false);
  assert.equal(isValidCareerDate("2025-01-02", at("2025-01-01T23:00:00.000Z")), true);
});

test("date validation accepts today and valid leap days, and rejects future or impossible dates", () => {
  const now = at("2024-02-29T12:00:00.000Z");
  assert.equal(isValidCareerField(dateField, "2024-02-29", {}, { now }), true);
  assert.equal(isValidCareerField(dateField, "2024-03-01", {}, { now }), false);
  assert.equal(isValidCareerField(dateField, "2023-02-29", {}, { now }), false);
  assert.equal(isValidCareerField(dateField, "2024-02-30", {}, { now }), false);
  assert.equal(isValidCareerField({ ...dateField, name: "workerAddedDate" }, "2024-03-01", {}, { now }), false);
});

test("administrative dates cannot predate the linked employee's date of birth", () => {
  const now = at("2025-03-01T12:00:00.000Z");
  const minDate = "1990-01-02";
  assert.equal(isValidCareerField(dateField, "1990-01-01", {}, { now, minDate }), false);
  assert.equal(isValidCareerField(dateField, minDate, {}, { now, minDate }), true);
  assert.equal(isValidCareerField(dateField, "1900-01-01", {}, { now }), true,
    "Dates without a linked birth date keep their existing range");

  const state = { lang: "en", careerWorkbookContext: { dateOfBirth: minDate } };
  const adminHtml = careerFormField(state, { ...dateField, label: { en: "Date" } }, {}, "administrative-status", now);
  const civilHtml = careerFormField(state, { ...dateField, label: { en: "Date" } }, {}, "civil-status", now);
  assert.match(adminHtml, /type="date"[^>]*min="1990-01-02"/u);
  assert.doesNotMatch(civilHtml, /min="1990-01-02"/u);
});

test("administrative controller applies linked birth-date bounds without adding context to its draft", () => {
  const state = { signedIn: true, role: "hr", page: "careerCurrentSituation", careerSectionMode: "form",
    user: { permissions: ["employees.manage"] }, careerWorkbookContext: { dateOfBirth: "1990-01-02" },
    careerAdministrativePhase: "review", careerAdministrativeStep: 2,
    careerAdministrativeDraft: { statusEffectiveDate: "1990-01-01" } };
  const controller = createAdministrativeStatusController({ state, draw() {}, now: () => at("2025-03-01T12:00:00.000Z") });
  assert.equal(controller.validate(), false);
  assert.equal(state.careerAdministrativeFieldErrors.statusEffectiveDate, "careerFormCheckField");
  assert.equal(Object.hasOwn(state.careerAdministrativeDraft, "dateOfBirth"), false);
});

test("date inputs expose an Algiers-local maximum, including newly configured date fields", () => {
  const html = careerFormField({ lang: "en" }, { ...dateField, name: "workerAddedDate", label: { en: "Date" } }, {}, "test",
    at("2025-01-01T23:00:00.000Z"));
  assert.match(html, /type="date"[^>]*max="2025-01-02"/u);
});

test("Next and Review reject future dates in inspection mode with generic field feedback", () => {
  const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
    careerInspectionMode: true, draft: {}, phase: "edit", error: "", step: 1 };
  const now = () => at("2025-01-01T22:59:59.999Z");
  const controller = createCareerFormController({ state, draw() {}, page: "career", fields: [dateField],
    steps: [{ fields: ["sampleDate"] }], draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step", now });
  const form = value => ({ elements: { sampleDate: { value } } });

  controller.next(form("2025-01-02"));
  assert.equal(state.phase, "edit");
  assert.equal(state.error, "civilStatusInvalid");
  assert.equal(state.errorFields.sampleDate, "careerFormCheckField");
  controller.review(form("2025-01-01"));
  assert.equal(state.phase, "review");
  assert.deepEqual(state.errorFields, {});
});

test("save-time validation rechecks all fields, returns to the invalid step, and preserves the draft", () => {
  const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
    draft: { sampleDate: "2025-01-02" }, phase: "review", error: "", step: 2 };
  const controller = createCareerFormController({ state, draw() {}, page: "career", fields: [dateField],
    steps: [{ fields: ["sampleDate"] }], draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step",
    now: () => at("2025-01-01T22:59:59.999Z") });
  assert.equal(controller.validate(), false);
  assert.equal(state.phase, "edit");
  assert.equal(state.step, 1);
  assert.equal(state.errorFields.sampleDate, "careerFormCheckField");
  assert.deepEqual(state.draft, { sampleDate: "2025-01-02" });
});
