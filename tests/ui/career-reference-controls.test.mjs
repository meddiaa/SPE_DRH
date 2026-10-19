import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { administrativeStatus } from "../../src/features/hr/administrative-status-views.js";
import { careerFormField, careerReviewGroups } from "../../src/features/hr/career-form-components.js";
import { normalizeWorkbookOption, workbookCareerReferences } from "../../src/features/hr/career-workbook-logic.js";
import { resolveCareerReferenceField } from "../../src/features/hr/career-reference-fields.js";
import { refreshCareerComputedControls } from "../../src/features/hr/career-calculations.js";
import { getInitialFormReferenceCatalog } from "../../server/db/form-references.mjs";

const page = "careerCurrentSituation";
const form = administrativeStatusForms[page];
const fieldsByName = new Map(form.fields.map(field => [field.name, field]));
const formCatalog = getInitialFormReferenceCatalog();
const snapshot = overrides => ({
  ...structuredClone(workbookCareerReferences),
  ...overrides
});
const stateFor = (overrides = {}) => ({ ...structuredClone(initialState), signedIn: true, role: "hr", page,
  careerSectionMode: "form", careerAdministrativeStep: 3, careerAdministrativePhase: "edit",
  user: { permissions: ["employees.manage"] }, careerAdministrativeDraft: {},
  ...overrides,
  careerWorkbookContext: { references: snapshot({}), formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId,
    ...overrides.careerWorkbookContext } });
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

test("initial and current text fields enforce their rendered and controller 120-character limit", () => {
  for (const [pageName, fieldName] of [
    ["careerInitialSituation", "recruitmentDecisionNumber"],
    ["careerCurrentSituation", "statusDecisionNumber"]
  ]) {
    const pageForm = administrativeStatusForms[pageName];
    const field = pageForm.fields.find(item => item.name === fieldName);
    assert.equal(field.maxLength, 120);
    const renderState = stateFor({ page: pageName });
    assert.match(careerFormField(renderState, field, {}, "administrative-status"), /maxlength="120"/u);

    for (const [length, accepted] of [[120, true], [121, false]]) {
      const state = stateFor({ page: pageName, careerAdministrativeStep: 2 });
      const controller = createAdministrativeStatusController({ state, draw() {} });
      const stepNames = new Set(pageForm.groups[1].fields);
      const elements = Object.fromEntries(pageForm.fields.filter(item => stepNames.has(item.name) && !item.readonly && !item.disabled).map(item => [
        item.name, { value: item.name === fieldName ? "x".repeat(length) : controlValue(item) }
      ]));
      controller.next({ elements });
      assert.equal(state.careerAdministrativeFieldErrors[fieldName], accepted ? undefined : "careerFormCheckField");
      assert.equal(state.careerAdministrativeDraft[fieldName], accepted ? "x".repeat(length) : "");
    }
  }
});

test("pinned 180-character grade and function labels remain intact through controller validation", () => {
  const rank = "R".repeat(180);
  const seniorFunction = "F".repeat(180);
  const references = snapshot({
    rankCategoryTable: [{ rank, category: 1 }],
    seniorFunctionCategoryTable: [{ function: seniorFunction, category: workbookCareerReferences.seniorFunctionCategoryTable[0].category }]
  });
  const gradeState = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 3 });
  const gradeController = createAdministrativeStatusController({ state: gradeState, draw() {} });
  const gradeNames = new Set(form.groups[2].fields);
  const gradeElements = Object.fromEntries(form.fields.filter(item => gradeNames.has(item.name) && !item.readonly && !item.disabled).map(item => [
    item.name, { value: item.name === "currentGrade" ? rank : controlValue(item) }
  ]));
  gradeController.next({ elements: gradeElements });
  assert.equal(gradeState.careerAdministrativeDraft.currentGrade, rank);
  assert.equal(gradeState.careerAdministrativeDraft.gradeCategory, "1");
  assert.equal(gradeState.careerAdministrativeStep, 4);

  const functionState = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 5 });
  const functionController = createAdministrativeStatusController({ state: functionState, draw() {} });
  const functionNames = new Set(form.groups[4].fields);
  const functionElements = Object.fromEntries(form.fields.filter(item => functionNames.has(item.name) && !item.readonly && !item.disabled).map(item => [
    item.name, { value: item.name === "seniorFunction" ? seniorFunction : controlValue(item) }
  ]));
  functionController.next({ elements: functionElements });
  assert.equal(functionState.careerAdministrativeDraft.seniorFunction, seniorFunction);
  assert.equal(functionState.careerAdministrativeDraft.seniorFunctionCategory,
    fieldsByName.get("seniorFunctionCategory").options[0].value);
  assert.equal(functionState.careerAdministrativeFieldErrors.seniorFunction, undefined);
});

test("NFD reference labels resolve to NFC option values without changing snapshot labels", () => {
  const sourceRank = "Re\u0301ference Grade";
  const sourceFunction = "Fonction Supe\u0301rieure";
  const rank = sourceRank.normalize("NFC");
  const seniorFunction = sourceFunction.normalize("NFC");
  const references = snapshot({
    rankCategoryTable: [{ rank: sourceRank, category: 1 }],
    seniorFunctionCategoryTable: [{ function: sourceFunction,
      category: workbookCareerReferences.seniorFunctionCategoryTable[0].category }]
  });
  const currentGradeField = fieldsByName.get("currentGrade");
  const seniorFunctionField = fieldsByName.get("seniorFunction");
  const resolvedGrade = resolveCareerReferenceField(currentGradeField, references);
  const resolvedFunction = resolveCareerReferenceField(seniorFunctionField, references);
  assert.equal(resolvedGrade.options[0].value, rank);
  assert.equal(resolvedGrade.options[0].sourceValue, sourceRank);
  assert.equal(resolvedFunction.type, "text");
  assert.equal(resolvedFunction.options, undefined, "Free titles do not depend on a matching reference name");

  const state = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 3 });
  const controller = createAdministrativeStatusController({ state, draw() {} });
  const gradeNames = new Set(form.groups[2].fields);
  const gradeElements = Object.fromEntries(form.fields.filter(item => gradeNames.has(item.name) && !item.readonly && !item.disabled).map(item => [
    item.name, { value: item.name === "currentGrade" ? rank : controlValue(item) }
  ]));
  controller.next({ elements: gradeElements });
  assert.equal(state.careerAdministrativeDraft.currentGrade, rank);
  assert.equal(state.careerAdministrativeDraft.gradeCategory, "1");
  assert.equal(state.careerAdministrativeFieldErrors.currentGrade, undefined);

  const functionState = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 5 });
  const functionController = createAdministrativeStatusController({ state: functionState, draw() {} });
  const functionNames = new Set(form.groups[4].fields);
  const functionElements = Object.fromEntries(form.fields.filter(item => functionNames.has(item.name) && !item.readonly && !item.disabled).map(item => [
    item.name, { value: item.name === "seniorFunction" ? seniorFunction : controlValue(item) }
  ]));
  functionController.next({ elements: functionElements });
  assert.equal(functionState.careerAdministrativeDraft.seniorFunction, seniorFunction);
  assert.equal(functionState.careerAdministrativeDraft.seniorFunctionCategory,
    fieldsByName.get("seniorFunctionCategory").options[0].value);
  assert.equal(functionState.careerAdministrativeFieldErrors.seniorFunction, undefined);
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

test("free function titles and category/seniority dropdowns use the pinned index snapshot", () => {
  const references = snapshot({
    seniorFunctionCategoryTable: [{ function: "Snapshot function", category: "Snapshot category" }],
    seniorityIndexTable: [{ category: "Snapshot category", values: [42] }],
    seniorityHeaders: ["Snapshot duration"]
  });
  const state = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 5 });
  const functionField = fieldsByName.get("seniorFunction");
  const seniorityField = fieldsByName.get("seniorFunctionSeniority");
  const categoryField = fieldsByName.get("seniorFunctionCategory");
  const functionHtml = careerFormField(state, functionField, {}, "administrative-status");
  const seniorityHtml = careerFormField(state, seniorityField, {}, "administrative-status");
  assert.match(functionHtml, /name="seniorFunction"[^>]*type="text"/u);
  assert.doesNotMatch(functionHtml, /<select|<option/u);
  assert.match(careerFormField(state, categoryField, {}, "administrative-status"), /<option value="snapshot category">snapshot category<\/option>/u);
  assert.match(seniorityHtml, /<option value="Snapshot duration">Snapshot duration<\/option>/u);

  const review = careerReviewGroups(state, form.fields, form.groups, {
    seniorFunction: "Snapshot function", seniorFunctionSeniority: "Snapshot duration"
  });
  assert.match(review, /Snapshot function/u);
  assert.match(review, /Snapshot duration/u);
});

test("senior position levels validate against the active allowance snapshot and presentation baseline", () => {
  const field = fieldsByName.get("seniorPositionLevel");
  const references = snapshot({ seniorPositionAllowanceTable: [
    { level: 2, allowance: 125 }, { level: 6, allowance: 195 }
  ] });
  const state = stateFor({ careerWorkbookContext: { references }, careerAdministrativeStep: 4 });
  const controller = createAdministrativeStatusController({ state, draw() {} });
  const positionGroup = new Set(form.groups[3].fields);
  const elements = Object.fromEntries(form.fields.filter(item => positionGroup.has(item.name) && !item.readonly && !item.disabled).map(item => [
    item.name, { value: item.name === "seniorPositionLevel" ? "0" : controlValue(item) }
  ]));

  controller.next({ elements });
  assert.equal(state.careerAdministrativeStep, 4);
  assert.equal(state.careerAdministrativeFieldErrors.seniorPositionLevel, "careerFormCheckField");
  assert.equal(state.careerAdministrativeDraft.seniorPositionLevel, "");
  assert.deepEqual(field.options, undefined, "base workbook metadata stays source independent");

  const presentation = stateFor({ presentationMode: true, careerWorkbookContext: {} });
  const staticHtml = careerFormField(presentation, field, {}, "administrative-status");
  assert.match(staticHtml, /type="number"/u);
  const mountedInput = { dataset: {}, innerHTML: "", value: "1" };
  refreshCareerComputedControls(presentation, {
    querySelector: selector => selector === "#administrative-status-seniorPositionLevel" ? mountedInput : null
  });
  assert.equal(mountedInput.innerHTML, "", "reference refresh leaves the numeric input intact");
  const staticController = createAdministrativeStatusController({ state: presentation, draw() {} });
  presentation.careerAdministrativeStep = 4;
  staticController.next({ elements: { seniorPositionLevel: { value: "14" } } });
  assert.equal(presentation.careerAdministrativeFieldErrors.seniorPositionLevel, "careerFormCheckField");

  const validPresentation = stateFor({ presentationMode: true, careerWorkbookContext: {}, careerAdministrativeStep: 4 });
  const validController = createAdministrativeStatusController({ state: validPresentation, draw() {} });
  const validElements = Object.fromEntries(form.fields.filter(item => positionGroup.has(item.name) && !item.readonly && !item.disabled).map(item => [
    item.name, { value: item.name === "seniorPositionLevel" ? "13" : controlValue(item) }
  ]));
  validController.next({ elements: validElements });
  assert.equal(validPresentation.careerAdministrativeStep, 5);
  assert.equal(validPresentation.careerAdministrativeFieldErrors?.seniorPositionLevel, undefined);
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
