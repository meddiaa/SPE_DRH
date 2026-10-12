import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { createCareerSectionController } from "../../src/features/hr/career-section-controller.js";
import { civilStatusGroups } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";

function setup(overrides = {}) {
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus",
    user: { permissions: ["employees.manage"] }, ...overrides };
  const draw = () => {};
  const civilStatus = createCivilStatusController({ state, draw });
  const administrativeStatus = createAdministrativeStatusController({ state, draw });
  const controller = createCareerSectionController({ state, civilStatus, administrativeStatus, draw });
  return { state, controller, civilStatus, administrativeStatus };
}

test("new worksheet previews start from their own list and cannot reuse another employee's identity", () => {
  const { state, controller } = setup({ careerWorkbookContext: { employeeId: 7, internalCode: "PRIVATE-7" },
    civilStatusDraft: { firstNameAr: "Private" } });
  controller.begin("careerCurrentSituation");
  assert.equal(state.careerSectionMode, "list");
  controller.begin("careerCivilStatus");
  assert.equal(state.careerSectionMode, "form");
  assert.equal(state.civilStatusDraft.firstNameAr, undefined);
  assert.equal(state.civilStatusDraft.internalCode, "");
  assert.deepEqual(state.careerWorkbookContext, {});
  assert.equal(state.careerSelectedEmployeeId, null);
});

test("worksheet wizards keep their configured step counts and use validated Next navigation", () => {
  assert.equal(civilStatusGroups.filter(group => group.id !== "code").length, 5);
  assert.equal(administrativeStatusForms.careerInitialSituation.groups.length, 3);
  assert.equal(administrativeStatusForms.careerCurrentSituation.groups.length, 5);
  for (const [page, stepCount] of [["careerCivilStatus", 5], ["careerInitialSituation", 3], ["careerCurrentSituation", 5]]) {
    const { state, controller, civilStatus, administrativeStatus } = setup({ page });
    controller.begin(page);
    assert.equal(controller.inspectStep, undefined);
    assert.equal(controller.toggleInspection, undefined);
    const civil = page === "careerCivilStatus";
    const form = civil ? civilStatus : administrativeStatus;
    const stepKey = civil ? "civilStatusStep" : "careerAdministrativeStep";
    const phaseKey = civil ? "civilStatusPhase" : "careerAdministrativePhase";
    const errorKey = civil ? "civilStatusError" : "careerAdministrativeError";
    assert.equal(stepCount, civil ? 5 : page === "careerInitialSituation" ? 3 : 5);
    assert.equal(state[stepKey], 1);
    form.next({ elements: {} });
    assert.equal(state[phaseKey], "edit");
    assert.ok([1, 2].includes(state[stepKey]), "Next can advance at most one validated group");
    if (civil) assert.equal(state[errorKey], "civilStatusRequired");
    controller.reset();
    assert.equal(state.careerSectionMode, "list");
  }
});

test("presentation previews retain their isolated fictional sequence context", () => {
  const { state, controller, civilStatus } = setup({ presentationMode: true });
  controller.begin(state.page);
  assert.equal(state.careerWorkbookContext.sequenceMaximum, 3);
  assert.equal(civilStatus.inspectStep, undefined);
});

test("employees and unauthorized HR cannot open worksheet previews or mutate drafts", () => {
  for (const overrides of [{ signedIn: false }, { role: "employee" }, { user: { permissions: [] } }, { page: "dashboard" }]) {
    const { state, controller } = setup(overrides);
    controller.begin("careerCivilStatus");
    controller.capture({ elements: { firstNameLatin: { value: "blocked" } } });
    assert.equal(state.careerSectionMode, "list");
    assert.deepEqual(state.civilStatusDraft, {});
  }
});

test("career section capture preserves mounted edits without input events", () => {
  const { state, controller } = setup({ presentationMode: true });
  controller.begin(state.page);
  controller.capture({ elements: { firstNameLatin: { value: "Captured" } } });
  assert.equal(state.civilStatusDraft.firstNameLatin, "Captured");
  controller.capture({ elements: { firstNameLatin: { value: "Changed" } } });
  assert.equal(state.civilStatusDraft.firstNameLatin, "Changed");
  controller.capture({ elements: { firstNameLatin: { value: "Changed" } } });
  assert.equal(state.civilStatusDraft.firstNameLatin, "Changed");
});
