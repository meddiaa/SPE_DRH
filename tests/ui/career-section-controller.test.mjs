import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { createCareerSectionController } from "../../src/features/hr/career-section-controller.js";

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

test("inspection can browse all three incomplete wizards while Next still enforces validation", () => {
  for (const [page, stepCount] of [["careerCivilStatus", 5], ["careerInitialSituation", 3], ["careerCurrentSituation", 5]]) {
    const { state, controller, civilStatus, administrativeStatus } = setup({ page });
    controller.begin(page);
    controller.toggleInspection();
    controller.inspectStep(stepCount);
    const civil = page === "careerCivilStatus";
    const form = civil ? civilStatus : administrativeStatus;
    const stepKey = civil ? "civilStatusStep" : "careerAdministrativeStep";
    const phaseKey = civil ? "civilStatusPhase" : "careerAdministrativePhase";
    const errorKey = civil ? "civilStatusError" : "careerAdministrativeError";
    assert.equal(state[stepKey], stepCount);
    controller.inspectStep(stepCount + 1);
    assert.equal(state[stepKey], stepCount);
    form.next({ elements: {} });
    assert.equal(state[phaseKey], "edit");
    assert.equal(state[errorKey], "civilStatusRequired");
    controller.toggleInspection();
    assert.equal(state[phaseKey], "edit");
    assert.equal(state[stepKey], 1);
    form.next({ elements: {} });
    if (civil) {
      assert.equal(state[errorKey], "civilStatusRequired");
      assert.equal(state[stepKey], 1);
    } else {
      assert.equal(state[errorKey], "");
      assert.equal(state[stepKey], 2, "read-only linked identity step advances without requiring editable input");
      form.next({ elements: {} });
      assert.equal(state[errorKey], "civilStatusRequired");
      assert.equal(state[stepKey], 2);
    }
    controller.reset();
    assert.equal(state.careerSectionMode, "list");
    assert.equal(state.careerInspectionMode, false);
  }
});

test("only isolated presentation fixtures supply a fictional sequence preview", () => {
  const { state, controller, civilStatus } = setup({ presentationMode: true });
  controller.begin(state.page);
  civilStatus.updateField("nin", "000000000091230000");
  controller.toggleInspection();
  controller.inspectStep(2);
  civilStatus.updateField("birthDate", "2004-01-01");
  assert.equal(state.civilStatusDraft.birthActNumber, "9123");
  assert.equal(state.civilStatusDraft.internalCode, "000004049123");
  civilStatus.updateField("internalCode", "FORGED");
  assert.equal(state.civilStatusDraft.internalCode, "000004049123");
});

test("employees and unauthorized HR cannot open previews or enable inspection", () => {
  for (const overrides of [{ signedIn: false }, { role: "employee" }, { user: { permissions: [] } }, { page: "dashboard" }]) {
    const { state, controller } = setup(overrides);
    controller.begin("careerCivilStatus");
    controller.toggleInspection();
    controller.inspectStep(3);
    assert.equal(state.careerSectionMode, "list");
    assert.equal(state.careerInspectionMode, false);
    assert.deepEqual(state.civilStatusDraft, {});
  }
});
