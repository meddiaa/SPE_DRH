import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCareerHistoryController } from "../../src/features/hr/career-history-controller.js";
import { careerHistory, careerHistoryDialog } from "../../src/features/hr/career-history-views.js";
import { navigation } from "../../src/ui/navigation.js";
import { restorePageLocation } from "../../src/app/location.js";
import { historyFields } from "../../src/shared/career-history.js";

const reference = { id: 7, data: { rankCategoryTable: [{ rank: "Grade A", category: 12 }],
  seniorPositionAllowanceTable: [{ level: "Level 1", allowance: 100 }] } };
const employee = { id: 12, employeeNumber: "EMP-012", firstName: "Amine", lastName: "Test", firstNameAr: "أمين", familyNameAr: "تجربة", birthDate: "1980-01-01" };
const entry = { id: 4, version: 2, referenceVersionId: 7, data: { rank: "Grade A", category: 12, appointmentDate: "2010-01-01" } };
const ok = body => ({ ok: true, status: 200, body });
function setup(overrides = {}) {
  const state = { ...structuredClone(initialState), signedIn: true, loading: false, role: "hr", lang: "en", page: "careerRankHistory", authEpoch: 1,
    user: { id: 8, permissions: ["employees.view", "employees.manage"] }, csrfToken: "csrf" };
  const calls = [];
  const api = { listCareerRecords: async (...args) => { calls.push(args); return ok({ employees: [employee], total: 1, pageSize: 25 }); },
    getCareerHistory: async () => ok({ employee, civilVersion: 3, entries: [entry], total: 1, references: { active: reference, snapshots: [] } }),
    saveCareerHistory: async (...args) => { calls.push(args); return ok({ entry, civilVersion: 3 }); }, ...overrides };
  const controller = createCareerHistoryController({ state, draw() {}, api });
  return { state, calls, controller };
}

test("three translated history sections remain HR only and refresh into the employee chooser", () => {
  const { state } = setup();
  state.careerProgressionMenuOpen = true;
  const pages = ["careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory"];
  for (const lang of ["fr", "en", "ar"]) {
    state.lang = lang;
    for (const page of pages) {
      state.page = page;
      assert.equal(restorePageLocation(state, `#${page}`), page);
      assert.match(navigation(state), new RegExp(`data-page="${page}" aria-current="page"`));
      assert.match(careerHistory(state), /id="career-history-search"/u);
    }
  }
  state.role = "employee";
  assert.equal(careerHistory(state), "");
});

test("saved civil employee selection carries authoritative identity and reference calculations", async () => {
  const { state, calls, controller } = setup();
  await controller.loadEmployees();
  assert.deepEqual(calls[0], ["civil", { q: "", page: 1 }]);
  await controller.loadEmployee(12);
  controller.open();
  state.careerHistory.draft = { rank: "Grade A", appointmentDate: "2010-01-01" };
  controller.capture({ elements: {} });
  assert.equal(state.careerHistory.draft.category, 12);
  let html = careerHistoryDialog(state);
  assert.match(html, /EMP-012/u);
  assert.doesNotMatch(html, /name="(?:employeeNumber|firstName|lastName)"/u);
  assert.match(html, /name="category"[^>]*readonly/u);
  state.careerHistory.draft.rank = "";
  controller.capture({ elements: {} });
  assert.equal(state.careerHistory.draft.category, "");
});

test("existing senior function titles stay editable with their category selected from the pinned scale", async () => {
  const saved = { ...entry, data: { title: "وظيفة حرة", category: "هـ/1", interimDecisionNo: "A-01", interimDecisionDate: "2020-01-01" } };
  const scale = { id: 7, data: { seniorityIndexTable: [{ category: "ه/1", values: [5021] }] } };
  const { state, controller } = setup({ getCareerHistory: async () => ok({ employee, civilVersion: 3,
    entries: [saved], references: { active: scale, snapshots: [scale] } }) });
  state.page = "careerSeniorFunctionHistory";
  await controller.loadEmployee(employee.id);
  controller.open(saved.id, true);
  assert.equal(state.careerHistory.draft.category, "ه/1");
  assert.equal(state.careerHistory.draft.title, "وظيفة حرة");
  const html = careerHistoryDialog(state);
  assert.match(html, /name="title"[^>]*type="text"/u);
  assert.match(html, /<select[^>]*name="category"/u);
  assert.match(html, /value="ه\/1" selected/u);
});

test("validation preserves unrelated inputs and saving requires explicit confirmation", async () => {
  const { state, calls, controller } = setup();
  await controller.loadEmployee(12);
  controller.open();
  const h = state.careerHistory;
  h.draft = { rank: "Grade A", appointmentDate: "2999-01-01", decisionNo: "KEEP-ME", decisionDate: "2010-01-01" };
  controller.review();
  assert.ok(h.errors.appointmentDate);
  assert.equal(h.draft.decisionNo, "KEEP-ME");
  await controller.save();
  assert.equal(calls.length, 0);
  h.draft.appointmentDate = "2010-01-01";
  controller.review();
  assert.equal(h.confirm, true);
  assert.match(careerHistoryDialog(state), /button--success[^>]*data-action="career-history-confirm"/u);
  await controller.save();
  assert.equal(calls[0][3].expectedCivilVersion, 3);
  assert.equal(calls[0][3].referenceVersion, 7);
  assert.equal(calls[0][3].data.category, 12);
  assert.equal(h.saved, true);
});

test("viewing an entry requires confirmation before editing, edit reasons and dirty close confirmation", async () => {
  const { state, controller } = setup();
  await controller.loadEmployee(12);
  controller.open(4);
  controller.handleAction("career-history-edit", { dataset: { id: "4" } });
  assert.equal(state.careerHistory.modal, "view");
  assert.equal(state.careerHistory.actionConfirmation, "edit");
  controller.handleAction("career-history-action-confirm", { dataset: {} });
  const h = state.careerHistory;
  assert.equal(h.modal, "edit");
  controller.review();
  assert.ok(h.errors.reason);
  h.reason = "Correct official decision";
  controller.review();
  assert.equal(h.confirm, true);
  controller.close();
  assert.equal(h.actionConfirmation, "discard");
  controller.close();
  assert.equal(h.modal, "edit");
  assert.equal(h.reason, "Correct official decision");
  controller.close();
  controller.handleAction("career-history-action-confirm", { dataset: {} });
  assert.equal(h.modal, "");
});

test("late employee responses cannot restore data after authentication changes", async () => {
  let finish;
  const { state, controller } = setup({ getCareerHistory: () => new Promise(resolve => { finish = resolve; }) });
  const pending = controller.loadEmployee(12);
  state.authEpoch += 1;
  controller.reset();
  finish(ok({ employee, civilVersion: 3, entries: [entry] }));
  await pending;
  assert.equal(state.careerHistory.employee, null);
  assert.equal(state.careerHistory.entries.length, 0);
});

test("returning from history restores the original employee search and page", async () => {
  const { state, controller, calls } = setup();
  state.careerHistory.search = "Employee search";
  await controller.loadEmployees(3);
  state.careerHistory.total = 70;
  await controller.loadEmployee(employee.id, 1);
  assert.equal(state.careerHistory.page, 1);
  controller.backToList();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.page, "careerRankHistory");
  assert.equal(state.careerHistory.employee, null);
  assert.equal(state.careerHistory.search, "Employee search");
  assert.equal(state.careerHistory.page, 3);
  assert.deepEqual(calls.at(-1), ["civil", { q: "Employee search", page: 3 }]);
});

test("back to the directory cancels an unfinished employee selection", async () => {
  let finish;
  const { state, controller } = setup({ getCareerHistory: () => new Promise(resolve => { finish = resolve; }) });
  await controller.loadEmployees(2);
  const selection = controller.loadEmployee(employee.id);
  controller.backToList();
  finish(ok({ employee, civilVersion: 3, entries: [entry] }));
  await selection;
  assert.equal(state.careerHistory.employee, null);
  assert.deepEqual(state.careerHistory.entries, []);
  assert.equal(state.page, "careerRankHistory");
});

test("a mismatched employee response cannot become the selected dossier", async () => {
  const { state, controller } = setup({ getCareerHistory: async () => ok({ employee: { ...employee, id: 99 }, civilVersion: 3, entries: [entry] }) });
  await controller.loadEmployee(employee.id);
  assert.equal(state.careerHistory.employee, null);
  assert.deepEqual(state.careerHistory.entries, []);
  assert.equal(state.careerHistory.error, "careerHistoryUnavailable");
});

test("history section links retain one employee and the directory return context", async () => {
  const requests = [];
  const { state, controller } = setup({ getCareerHistory: async (...args) => {
    requests.push(args); return ok({ employee, civilVersion: 3, entries: [] });
  } });
  state.careerHistory.search = "Amine";
  await controller.loadEmployees(2);
  await controller.loadEmployee(employee.id);
  await controller.openLinked("careerSeniorPositionHistory", employee.id);
  await controller.openLinked("careerSeniorFunctionHistory", employee.id);
  assert.equal(state.careerHistory.employee.id, employee.id);
  assert.deepEqual(requests.map(args => args.slice(0, 2)), [[12, "rank"], [12, "senior-position"], [12, "senior-function"]]);
  controller.backToList();
  assert.equal(state.page, "careerSeniorFunctionHistory");
  assert.equal(state.careerHistory.search, "Amine");
  assert.equal(state.careerHistory.page, 2);
});

test("employee selection cards and all dossier links show escaped identity in every language", async () => {
  const { state, controller } = setup();
  await controller.loadEmployees();
  for (const lang of ["ar", "fr", "en"]) {
    state.lang = lang;
    const html = careerHistory(state);
    assert.match(html, /class="record-card"/u);
    assert.match(html, /data-action="career-history-choose" data-employee-id="12"/u);
    assert.match(html, /aria-label="[^"]+ — /u);
  }
  await controller.loadEmployee(employee.id);
  const html = careerHistory(state);
  assert.match(html, /career-employee-summary/u);
  assert.equal([...html.matchAll(/data-action="career-record-link"/gu)].length, 10);
  assert.equal([...html.matchAll(/data-employee-id="12"/gu)].length, 10);
  state.careerHistory.employee.firstName = '<script>bad</script>';
  state.lang = "en";
  assert.doesNotMatch(careerHistory(state), /<script>bad/u);
  assert.match(careerHistory(state), /&lt;script&gt;bad/u);
});

test("late save results cannot restore a closed employee flow after navigation", async () => {
  let finish;
  const { state, controller } = setup({ saveCareerHistory: () => new Promise(resolve => { finish = resolve; }) });
  await controller.loadEmployee(12);
  controller.open();
  state.careerHistory.draft = { rank: "Grade A", appointmentDate: "2010-01-01" };
  controller.review();
  const pending = controller.save();
  assert.equal(state.careerHistory.busy, true);
  state.page = "careerSeniorPositionHistory";
  controller.reset();
  finish(ok({ entry, civilVersion: 3 }));
  await pending;
  assert.equal(state.careerHistory.employee, null);
  assert.equal(state.careerHistory.saved, false);
  assert.equal(state.careerHistory.busy, false);
});

test("server validation failures retain the draft and mark only returned fields", async () => {
  const { state, controller } = setup({ saveCareerHistory: async () => ({ ok: false, status: 400,
    body: { errors: { appointmentDate: "INVALID_DATE" } } }) });
  await controller.loadEmployee(12);
  controller.open();
  const h = state.careerHistory;
  h.draft = { rank: "Grade A", appointmentDate: "2010-01-01", decisionNo: "KEEP-ME", decisionDate: "2010-01-01" };
  controller.review();
  await controller.save();
  assert.equal(h.draft.decisionNo, "KEEP-ME");
  assert.equal(h.modal, "edit");
  assert.equal(h.confirm, false);
  const html = careerHistoryDialog(state);
  assert.match(html, /name="appointmentDate"[^>]*aria-invalid="true"/u);
  assert.doesNotMatch(html, /name="decisionNo"[^>]*aria-invalid/u);
});

test("business tables retain the workbook field order and senior positions have no invented appointment date", async () => {
  const { state, controller } = setup();
  await controller.loadEmployee(12);
  for (const [page, kind] of [["careerRankHistory", "rank"], ["careerSeniorPositionHistory", "senior-position"], ["careerSeniorFunctionHistory", "senior-function"]]) {
    state.page = page;
    const html = careerHistory(state);
    let previous = -1;
    for (const field of historyFields(kind)) {
      const index = html.indexOf(`<th scope="col">${field.label.en}</th>`);
      assert.ok(index > previous, field.name);
      previous = index;
    }
  }
  state.page = "careerSeniorPositionHistory";
  controller.open();
  assert.doesNotMatch(careerHistoryDialog(state), /name="appointmentDate"/u);
  state.presentationMode = true;
  assert.equal(careerHistoryDialog(state), "");
  assert.doesNotMatch(careerHistory(state), /career-history-(new|confirm|edit)/u);
});
