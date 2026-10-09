import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { administrativeStatus } from "../../src/features/hr/administrative-status-views.js";
import { careerFormField, careerReviewGroups } from "../../src/features/hr/career-form-components.js";
import { normalizeWorkbookOption, workbookCareerReferences } from "../../src/features/hr/career-workbook-logic.js";
import { refreshCareerComputedControls } from "../../src/features/hr/career-calculations.js";

const page = "careerCurrentSituation";
const form = administrativeStatusForms[page];
const fieldsByName = new Map(form.fields.map(field => [field.name, field]));
const snapshot = overrides => ({
  ...structuredClone(workbookCareerReferences),
  ...overrides
});
const stateFor = (overrides = {}) => ({ ...structuredClone(initialState), signedIn: true, role: "hr", page,
  careerSectionMode: "form", careerAdministrativeStep: 3, careerAdministrativePhase: "edit",
  user: { permissions: ["employees.manage"] }, careerAdministrativeDraft: {},
  careerWorkbookContext: { references: snapshot({}) }, ...overrides });
const controlValue = field => field.name === "currentGrade" ? "Pinned Custom Rank"
  : field.type === "date" ? "2020-01-01"
    : field.options?.[0]?.value ?? (field.type === "number" ? "1" : "Synthetic example");

test("current grade options and validation use a server reference outside the static list", () => {
  const references = snapshot({
    rankCategoryTable: [{ rank: "Pinned Custom Rank", category: 77 }],
    gradeIndexTable: [{ category: 77, minimumIndex: 900, steps: [5, 17, 25, 35, 45, 55, 65, 75, 85, 95, 105, 115, 125] }]
  });
  const state = stateFor({ careerWorkbookContext: { references } });
  const field = fieldsByName.get("currentGrade");
  const html = careerFormField(state, field, {}, "administrative-status");
  assert.match(html, /<option value="Pinned Custom Rank">Pinned Custom Rank<\/option>/u);

  const controller = createAdministrativeStatusController({ state, draw() {} });
  const gradeGroup = form.groups[2];
  const elements = Object.fromEntries(gradeGroup.fields.map(name => {
    const item = fieldsByName.get(name);
    return [name, { value: controlValue(item) }];
  }));
  controller.next({ elements });
  assert.equal(state.careerAdministrativeStep, 4);
  assert.equal(state.careerAdministrativeFieldErrors?.currentGrade, undefined);
  assert.equal(state.careerAdministrativeDraft.currentGrade, "Pinned Custom Rank");
  assert.equal(state.careerAdministrativeDraft.gradeCategory, "77");
  assert.equal(state.careerAdministrativeDraft.gradeIndex, "905");
});

test("reference-backed values and calculated indexes use the record's pinned snapshot", () => {
  const references = snapshot({
    rankCategoryTable: [{ rank: "Pinned Custom Rank", category: 77 }],
    gradeIndexTable: [{ category: 77, minimumIndex: 2100, steps: [0, 31, 42, 53, 64, 75, 86, 97, 108, 119, 130, 141, 152] }]
  });
  const state = stateFor({ careerWorkbookContext: { references } });
  const controller = createAdministrativeStatusController({ state, draw() {} });
  controller.updateField("currentGrade", "Pinned Custom Rank");
  controller.updateField("gradeStep", "1");
  assert.equal(state.careerAdministrativeDraft.gradeCategory, "77");
  assert.equal(state.careerAdministrativeDraft.gradeIndex, "2131");

  const reviewState = { ...state, careerAdministrativePhase: "review" };
  const review = careerReviewGroups(reviewState, form.fields, form.groups, state.careerAdministrativeDraft);
  assert.match(review, /Pinned Custom Rank/u);
});

test("missing reference arrays remove static choices and report unavailable calculations", () => {
  const state = stateFor({ careerWorkbookContext: { references: null } });
  const html = administrativeStatus(state);
  const select = html.match(/<select id="administrative-status-currentGrade"[\s\S]*?<\/select>/u)?.[0];
  assert.ok(select);
  assert.equal([...select.matchAll(/<option\b/gu)].length, 1, "Only the placeholder is shown without a pinned reference list");

  const controller = createAdministrativeStatusController({ state, draw() {} });
  controller.updateField("currentGrade", "A stale static value");
  assert.equal(state.careerCalculationErrors.gradeCategory, "REFERENCE_UNAVAILABLE");
  assert.equal(state.careerCalculationErrors.gradeIndex, "REFERENCE_UNAVAILABLE");
});

test("snapshot options retain translated metadata when the source value matches after normalization", () => {
  const field = fieldsByName.get("currentGrade");
  const known = workbookCareerReferences.rankCategoryTable[0].rank;
  const workbookVariant = known.replace(/\s/u, " \u0640 ");
  const references = snapshot({ rankCategoryTable: [{ rank: workbookVariant, category: 1 }] });
  const matchingLabel = field.options.find(option => normalizeWorkbookOption(option.value) === normalizeWorkbookOption(workbookVariant))?.label;
  const html = careerFormField(stateFor({ lang: "en", careerWorkbookContext: { references } }), field, {}, "administrative-status");
  assert.ok(matchingLabel);
  assert.ok(html.includes(`>${matchingLabel.en}</option>`));
  const review = careerReviewGroups(stateFor({ lang: "en", careerAdministrativePhase: "review",
    careerWorkbookContext: { references } }), form.fields, form.groups, { currentGrade: known });
  assert.ok(review.includes(`>${matchingLabel.en}</bdi>`));
});

test("senior-function and seniority dropdowns display options from the reference snapshot", () => {
  const references = snapshot({
    seniorFunctionCategoryTable: [{ function: "Snapshot function", category: "Snapshot category" }],
    seniorityHeaders: ["Snapshot duration"]
  });
  const state = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 5 });
  const functionField = fieldsByName.get("seniorFunction");
  const seniorityField = fieldsByName.get("seniorFunctionSeniority");
  const functionHtml = careerFormField(state, functionField, {}, "administrative-status");
  const seniorityHtml = careerFormField(state, seniorityField, {}, "administrative-status");
  assert.match(functionHtml, /<option value="Snapshot function">Snapshot function<\/option>/u);
  assert.match(seniorityHtml, /<option value="Snapshot duration">Snapshot duration<\/option>/u);

  const review = careerReviewGroups(state, form.fields, form.groups, {
    seniorFunction: "Snapshot function", seniorFunctionSeniority: "Snapshot duration"
  });
  assert.match(review, /Snapshot function/u);
  assert.match(review, /Snapshot duration/u);
});

test("mounted reference selects follow snapshot availability and use static choices only in presentation mode", () => {
  const control = { dataset: {}, innerHTML: "", value: "stale value" };
  const root = { querySelector: selector => selector === "#administrative-status-currentGrade" ? control : null };
  const state = stateFor({ careerWorkbookContext: { references: snapshot({
    rankCategoryTable: [{ rank: "Snapshot Rank", category: 91 }]
  }) } });

  refreshCareerComputedControls(state, root);
  assert.match(control.innerHTML, /<option value="Snapshot Rank">Snapshot Rank<\/option>/u);
  const availableKey = control.dataset.optionsKey;

  state.careerWorkbookContext = { references: null };
  refreshCareerComputedControls(state, root);
  assert.equal([...control.innerHTML.matchAll(/<option\b/gu)].length, 1);
  assert.notEqual(control.dataset.optionsKey, availableKey);

  state.presentationMode = true;
  refreshCareerComputedControls(state, root);
  assert.ok([...control.innerHTML.matchAll(/<option\b/gu)].length > 1);
});
