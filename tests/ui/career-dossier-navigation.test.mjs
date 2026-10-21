import test from "node:test";
import assert from "node:assert/strict";
import { careerListDestination, createCareerDossierNavigation } from "../../src/features/hr/career-dossier-navigation.js";
import { emptyCareerHistory } from "../../src/features/hr/career-history-controller.js";
import { emptyCareerSupplements } from "../../src/features/hr/career-supplement-controller.js";
import { render } from "../../src/views.js";
import { state as defaults } from "../../src/app/state.js";

function setup() {
  const state = { ...structuredClone(defaults), signedIn: true, loading: false, role: "hr", page: "careerCivilStatus",
    user: { permissions: ["employees.manage", "employees.view"] }, careerSectionMode: "form",
    careerSelectedEmployeeId: "12", careerHistory: emptyCareerHistory(), careerSupplements: emptyCareerSupplements() };
  const calls = [];
  const records = { reset() { calls.push(["reset-records"]); state.careerSelectedEmployeeId = null; },
    async openLinked(page, id) { calls.push(["record", page, id]); state.page = page; state.careerSelectedEmployeeId = String(id); },
    backToList() { calls.push(["record-list"]); state.careerSectionMode = "list"; } };
  const history = { reset() { state.careerHistory = emptyCareerHistory(); },
    async loadEmployee(id) { calls.push(["history", state.page, id]); state.careerHistory.employee = { id: Number(id) }; },
    async openLinked(page, id) { state.page = page; await this.loadEmployee(id); },
    backToList() { calls.push(["history-list"]); state.careerHistory.employee = null; } };
  const supplements = { reset() { state.careerSupplements = emptyCareerSupplements(); },
    async loadEmployee(id) { calls.push(["supplement", state.page, id]); state.careerSupplements.employee = { id: Number(id) }; },
    async openLinked(page, id) { state.page = page; await this.loadEmployee(id); },
    backToList() { calls.push(["supplement-list"]); state.careerSupplements.employee = null; } };
  return { state, calls, navigation: createCareerDossierNavigation({ state, records, history, supplements }) };
}

test("new workbook sections navigate with the same civil employee and return to their own list", async () => {
  const { state, calls, navigation } = setup();
  for (const page of ["careerQualification", "careerTraining", "careerSpecialCases", "careerTermination"]) {
    assert.equal(await navigation.openLinked(page, "99"), false);
    assert.equal(await navigation.openLinked(page, "12"), true);
    assert.equal(state.careerSupplements.employee.id, 12);
    assert.equal(state.careerMenuOpen, false);
    assert.equal(state.careerProgressionMenuOpen, false);
    assert.equal(state.careerProfessionalMenuOpen, true);
    assert.equal(careerListDestination(state), page);
    assert.match(render(state), new RegExp(`data-action="page-return"[^>]*data-page="${page}"`, "u"));
  }
  state.careerSupplements.busy = true;
  assert.equal(await navigation.openLinked("careerCivilStatus", "12"), false);
  state.careerSupplements.busy = false;
  assert.equal(navigation.backToList(), true);
  assert.equal(state.page, "careerTermination");
  assert.deepEqual(calls.at(-1), ["supplement-list"]);
});

test("all linked career screens keep the civil employee ID without reselecting a person", async () => {
  const { state, calls, navigation } = setup();
  for (const page of ["careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory",
    "careerInitialSituation", "careerCurrentSituation", "careerCivilStatus"]) {
    assert.equal(await navigation.openLinked(page, "12"), true);
    assert.equal(state.page, page);
    assert.equal(String(state.careerHistory.employee?.id ?? state.careerSelectedEmployeeId), "12");
  }
  assert.ok(calls.filter(([action]) => ["record", "history"].includes(action)).every(([, , id]) => id === "12"));
});

test("linked actions cannot switch to a different employee or bypass access/unsaved-form guards", async () => {
  const { state, calls, navigation } = setup();
  assert.equal(await navigation.openLinked("careerRankHistory", "99"), false);
  assert.equal(await navigation.openLinked("__proto__", "12"), false);
  for (const role of ["employee", "admin"]) {
    state.role = role;
    assert.equal(await navigation.openLinked("careerRankHistory", "12"), false);
  }
  state.role = "hr";
  state.careerRecordBusy = true;
  assert.equal(await navigation.openLinked("careerRankHistory", "12"), false);
  state.careerRecordBusy = false;
  state.careerHistory.modal = "edit";
  assert.equal(await navigation.openLinked("careerInitialSituation", "12"), false);
  assert.deepEqual(calls, []);
});

test("all three history return buttons point to and restore the employee list", () => {
  const { state, calls, navigation } = setup();
  for (const page of ["careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory"]) {
    state.page = page;
    state.careerHistory.employee = { id: 12 };
    assert.equal(careerListDestination(state), page);
    assert.match(render(state), new RegExp(`data-action="page-return"[^>]*data-page="${page}"`, "u"));
    assert.equal(navigation.backToList(), true);
    assert.equal(state.page, page);
    assert.equal(state.careerHistory.employee, null);
    assert.deepEqual(calls.at(-1), ["history-list"]);
  }
});

test("administrative and civil return actions use the record controller without dashboard navigation", () => {
  const { state, calls, navigation } = setup();
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    state.page = page;
    state.careerSectionMode = "form";
    assert.equal(navigation.backToList(), true);
    assert.equal(state.page, page);
    assert.equal(state.careerSectionMode, "list");
    assert.deepEqual(calls.at(-1), ["record-list"]);
  }
});
