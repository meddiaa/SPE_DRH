import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { administrativeStatus } from "../../src/features/hr/administrative-status-views.js";

const authorized = page => ({ ...structuredClone(initialState), signedIn: true, role: "hr", page,
  presentationMode: true,
  careerSectionMode: "form",
  user: { permissions: ["employees.manage"] } });
const controlsFor = fields => Object.fromEntries(fields.filter(field => !field.readonly && !field.disabled).map(field =>
  [field.name, { value: field.name === "seniorPositionLevel" ? "1" :
    field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "0" : "Synthetic example") }]));

const submitAllSteps = (controller, form) => {
  for (const group of form.groups) {
    const names = new Set(group.fields);
    controller.next({ elements: controlsFor(form.fields.filter(field => names.has(field.name))) });
  }
};

test("administrative forms cover every workbook input and defer only the internal identifier", () => {
  const cells = {
    careerInitialSituation: { B: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24], F: [4, 8, 10, 12, 14, 16, 18, 20, 24], G: [2] },
    careerCurrentSituation: { B: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 35, 37, 39, 41, 43, 45], F: [4, 8, 10, 12, 14, 16, 18, 22, 26, 28, 30, 32, 35, 37, 39, 41, 45] }
  };
  for (const [page, columns] of Object.entries(cells)) {
    const fields = administrativeStatusForms[page].fields;
    const expected = Object.entries(columns).flatMap(([column, rows]) => rows.map(row => `${column}${row}`)).sort();
    assert.deepEqual(fields.map(field => field.sourceCell).sort(), expected);
    assert.equal(fields.filter(field => field.readonly).length, page === "careerInitialSituation" ? 4 : 7);
    assert.ok(["firstName", "familyName"].every(name => fields.find(field => field.name === name).readonly));
    assert.equal(fields.find(field => field.sourceCell === "B2").disabled, true);
    assert.ok(fields.filter(field => field.sourceCell !== "B2" && !field.readonly).every(field => field.required && !field.disabled));
  }
});

test("administrative forms validate each group, retain drafts when going back, and review every group", () => {
  for (const [page, form] of Object.entries(administrativeStatusForms)) {
    const state = authorized(page);
    const controller = createAdministrativeStatusController({ state, draw() {} });
    controller.next({ elements: {} });
    assert.equal(state.careerAdministrativePhase, "edit");
    assert.equal(state.careerAdministrativeStep, 2);
    controller.next({ elements: {} });
    assert.equal(state.careerAdministrativeError, "civilStatusRequired");
    assert.equal(state.careerAdministrativeStep, 2);
    const firstGroup = form.groups[0];
    controller.next({ elements: controlsFor(form.fields.filter(field => firstGroup.fields.includes(field.name))) });
    assert.equal(state.careerAdministrativeStep, 2);
    const firstDraft = { ...state.careerAdministrativeDraft };
    controller.back();
    assert.equal(state.careerAdministrativeStep, 1);
    assert.deepEqual(state.careerAdministrativeDraft, firstDraft);
    controller.next({ elements: controlsFor(form.fields.filter(field => firstGroup.fields.includes(field.name))) });
    for (const group of form.groups.slice(1)) {
      controller.next({ elements: controlsFor(form.fields.filter(field => group.fields.includes(field.name))) });
    }
    assert.equal(state.careerAdministrativePhase, "review");
    assert.notEqual(state.careerAdministrativeDraft.internalCode, "FORGED-ID");
    controller.edit(1);
    assert.equal(state.careerAdministrativePhase, "edit");
    assert.equal(state.careerAdministrativeStep, 1);
    assert.ok(Object.keys(state.careerAdministrativeDraft).length > 0);
    controller.clear();
    assert.deepEqual(state.careerAdministrativeDraft, {});
    assert.equal(state.careerAdministrativePhase, "edit");
  }
});

test("initial recruitment cannot advance without its administrative status choice", () => {
  const page = "careerInitialSituation";
  const form = administrativeStatusForms[page];
  const state = authorized(page);
  state.careerAdministrativeStep = 2;
  const controller = createAdministrativeStatusController({ state, draw() {} });
  const fields = new Set(form.groups[1].fields);
  const elements = controlsFor(form.fields.filter(field => fields.has(field.name)));
  elements.administrativeStatus.value = "";
  controller.next({ elements });
  assert.equal(state.careerAdministrativeStep, 2);
  assert.equal(state.careerAdministrativeError, "civilStatusRequired");
  assert.equal(state.careerAdministrativeDraft.administrativeStatus, "");
  elements.administrativeStatus.value = form.fields.find(field => field.name === "administrativeStatus").options[0].value;
  controller.next({ elements });
  assert.equal(state.careerAdministrativeStep, 3);
  assert.ok(state.careerAdministrativeDraft.administrativeStatus);
});

test("administrative wrapper exposes form capture and server field errors", () => {
  const page = "careerInitialSituation";
  const form = administrativeStatusForms[page];
  const state = authorized(page);
  const controller = createAdministrativeStatusController({ state, draw() {} });

  controller.next({ elements: {} });
  assert.equal(state.careerAdministrativeStep, 2);
  const employment = new Set(form.groups[1].fields);
  const entered = controlsFor(form.fields.filter(field => employment.has(field.name)));
  controller.back({ elements: entered });
  assert.equal(state.careerAdministrativeStep, 1);
  assert.equal(state.careerAdministrativeDraft.recruitmentDecisionNumber, entered.recruitmentDecisionNumber.value);
  assert.equal(state.careerAdministrativeDraft.recruitmentStartDate, entered.recruitmentStartDate.value);

  state.careerAdministrativeDraft.recruitmentDecisionNumber = "invalid server value";
  state.careerAdministrativeDraft.recruitmentGrade = "Retained value";
  controller.applyFieldErrors(["recruitmentDecisionNumber", "firstName", "unknown"]);
  assert.equal(state.careerAdministrativeDraft.recruitmentDecisionNumber, "");
  assert.equal(state.careerAdministrativeDraft.recruitmentGrade, "Retained value");
  assert.deepEqual(state.careerAdministrativeFieldErrors, { recruitmentDecisionNumber: "careerFormCheckField" });
  assert.equal(state.careerAdministrativePhase, "edit");
  assert.equal(state.careerAdministrativeStep, 2);
});

test("unauthorized users cannot mutate or review administrative drafts", () => {
  for (const page of Object.keys(administrativeStatusForms)) {
    for (const overrides of [{ role: "employee" }, { role: "admin" }, { signedIn: false }, { user: { permissions: [] } }]) {
      const state = { ...authorized(page), ...overrides };
      const controller = createAdministrativeStatusController({ state, draw() {} });
      const form = administrativeStatusForms[page];
      const name = form.fields.find(field => !field.readonly).name;
      controller.updateField(name, "PrivateDraft");
      submitAllSteps(controller, form);
      assert.deepEqual(state.careerAdministrativeDraft, {});
      assert.equal(state.careerAdministrativePhase, "edit");
    }
  }
});

test("senior-function edits recalculate readonly fields and clear stale results in both forms", () => {
  for (const [page, categoryField] of [["careerInitialSituation", "category"], ["careerCurrentSituation", "seniorFunctionCategory"]]) {
    const state = authorized(page);
    const form = administrativeStatusForms[page];
    state.careerAdministrativeStep = form.groups.length;
    const controller = createAdministrativeStatusController({ state, draw() {} });
    controller.updateField("seniorFunction", "الامين العام للمجلس الإسلامي الأعلى");
    controller.updateField(categoryField, "هـ/1");
    controller.updateField("seniorFunctionSeniority", "0");
    assert.equal(state.careerAdministrativeDraft[categoryField], "ه/1");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, "5021");
    controller.updateField(categoryField, "أ/1");
    controller.updateField("seniorFunctionIndex", "9999");
    assert.equal(state.careerAdministrativeDraft[categoryField], "أ/1");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, "3552");
    controller.updateField("seniorFunctionSeniority", "(2) سنتان");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, "3729");
    controller.updateField("seniorFunction", "مدير جامعة");
    controller.updateField(categoryField, "ج/2");
    assert.equal(state.careerAdministrativeDraft[categoryField], "ج/2");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, "4694");
    controller.updateField("seniorFunction", "Unknown function");
    assert.equal(state.careerAdministrativeDraft[categoryField], "ج/2");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, "4694", "Changing a free title cannot silently reclassify the function");
    controller.updateField(categoryField, "Unknown category");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, undefined);
    assert.equal(state.careerCalculationErrors[categoryField], "REFERENCE_NOT_FOUND");
    controller.updateField("seniorFunction", "");
    controller.updateField(categoryField, "");
    assert.equal(state.careerAdministrativeDraft.seniorFunctionIndex, undefined);
    assert.equal(state.careerCalculationErrors.seniorFunctionIndex, "MISSING_INPUT");
  }
});

test("unknown and inherited form keys never render a personal draft", () => {
  for (const page of ["constructor", "toString", "unknown-form"]) {
    const state = { ...authorized(page), careerAdministrativeDraft: { firstName: "PrivateDraft" } };
    const html = administrativeStatus(state);
    assert.match(html, /role="alert"/u);
    assert.doesNotMatch(html, /PrivateDraft|administrative-status-form/u);
  }
});

test("every administrative dropdown option can pass review without encoding corruption", () => {
  for (const [page, form] of Object.entries(administrativeStatusForms)) {
    for (const field of form.fields.filter(field => field.options)) {
      for (const option of field.options) {
        assert.ok(!option.label.fr.includes("?"), "French labels must not contain replacement question marks");
        const state = authorized(page);
        const controller = createAdministrativeStatusController({ state, draw() {} });
        for (const group of form.groups) {
          const names = new Set(group.fields);
          const elements = controlsFor(form.fields.filter(item => names.has(item.name)));
          if (names.has(field.name)) elements[field.name].value = option.value;
          controller.next({ elements });
        }
        assert.equal(state.careerAdministrativePhase, "review", `The ${field.name} option must be accepted`);
      }
    }
  }
});
