import assert from "node:assert/strict";
import test from "node:test";
import { employeesPage } from "../../src/features/hr/employee-views.js";
import { createEmployeeController } from "../../src/features/hr/employee-controller.js";

const record = (section, data) => ({ section, version: 1, data });
const employee = {
  id: 18, employeeNumber: "000018750018", firstName: "Legacy", lastName: "Identity",
  dateOfBirth: "1974-01-01", phone: "0500000000", employmentStatus: "ACTIVE", careerEvents: [],
  career: { links: { employeeId: 18 }, records: {
    civil: record("civil", { firstNameLatin: "Nadia", familyNameLatin: "Synthetic", firstNameAr: "نادية", familyNameAr: "تجريبية",
      birthDate: "1975-01-01", phone: "0612345678", address: "Protected synthetic address", childrenCount: "0" }),
    initial: record("initial", { recruitmentStartDate: "2000-02-03", recruitmentDecisionNumber: "INITIAL-18" }),
    current: record("current", { currentGrade: "Saved grade", seniorPosition: "Saved position", gradeDecisionNumber: "CURRENT-18", gradeIndex: 1234 })
  } }
};
const stateFor = overrides => ({ signedIn: true, role: "hr", page: "employees", lang: "en", authEpoch: 2,
  user: { permissions: ["employees.view"] }, hrEmployees: [employee], employeeSelectedId: 18,
  employeeDetail: employee, employeeDetailLoading: false, employeeError: "", employeePage: 1,
  employeePageSize: 25, employeeTotal: 1, employeeSearch: "", ...overrides });

test("Employees displays saved civil, initial and current fields in read-only sections", () => {
  const html = employeesPage(stateFor());
  for (const value of ["Nadia", "Protected synthetic address", "0612345678", "INITIAL-18", "CURRENT-18", "Saved grade", "Saved position", "1234"])
    assert.ok(html.includes(value), `saved value must be visible: ${value}`);
  for (const section of ["civil", "initial", "current"]) assert.ok(html.includes(`data-personnel-section="${section}"`));
  assert.ok(!html.includes("Legacy Identity"));
  assert.ok(!html.includes('id="civil-status-form"'));
  assert.ok(!html.includes('data-action="career-record-save"'));
});

test("Employees does not invent an unsaved section and still displays legacy imported details", () => {
  const html = employeesPage(stateFor({ employeeDetail: { ...employee, career: {
    links: { employeeId: 18 }, records: { civil: null, initial: null, current: null } } } }));
  assert.ok(html.includes("Legacy Identity"));
  assert.ok(html.includes('data-personnel-section="initial"'));
  assert.ok(html.includes("Not recorded"));
  assert.ok(!html.includes("Protected synthetic address"));
});

test("Employees refuses a dossier response identifying another employee", async t => {
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, status: 200,
    headers: { get: () => "application/json" }, json: async () => ({ employee: { ...employee, id: 19 } }) }));
  const state = stateFor({ employeeSelectedId: null, employeeDetail: null });
  const controller = createEmployeeController({ state, draw() {} });
  await controller.openEmployee(18);
  assert.equal(state.employeeDetail, null);
  assert.equal(state.employeeError, "employeeDossierUnavailable");
});

test("saved dossier values are escaped and numeric zero is displayed correctly", () => {
  const copy = structuredClone(employee);
  copy.career.records.civil.data.childrenCount = 0;
  copy.career.records.current.data.seniorFunction = '<script>alert("synthetic")</script>';
  const html = employeesPage(stateFor({ employeeDetail: copy }));
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.match(html, /Number of children<\/dt><dd><bdi[^>]*>0<\/bdi>/u);
});

test("read-only dossier labels use the section's saved reference version", () => {
  const copy = structuredClone(employee);
  copy.career.records.civil.data.gender = "saved-choice";
  copy.career.records.civil.formReferenceVersionId = 7;
  const catalog = (versionId, label) => ({ versionId, options: { gender: [
    { value: "saved-choice", label: { en: label, fr: label, ar: label } }
  ] } });
  copy.career.formReferences = { active: catalog(9, "New active label"), snapshots: [catalog(7, "Saved historical label")] };
  const html = employeesPage(stateFor({ employeeDetail: copy }));
  assert.ok(html.includes("Saved historical label"));
  assert.ok(!html.includes("New active label"));
});

test("Employees shows all three saved career histories as read-only dated records", () => {
  const copy = structuredClone(employee);
  copy.careerHistory = Object.fromEntries(["rank", "senior-position", "senior-function"].map((kind, index) => [kind, {
    entries: [{ id: index + 1, kind, version: 1, data: kind === "rank"
      ? { rank: "Historical grade", appointmentDate: "2010-01-01", decisionNo: "GRADE-18" }
      : { title: kind === "senior-position" ? "Historical position" : "Historical function", decisionDate: "2015-01-01", decisionNo: "POSITION-18", endDecisionDate: "2020-01-01", endReason: "Historical termination" } }],
    page: 1, pageSize: 50, total: 1
  }]));
  const html = employeesPage(stateFor({ employeeDetail: copy, user: { permissions: ["employees.view", "employees.manage"] } }));
  for (const kind of ["rank", "senior-position", "senior-function"]) assert.ok(html.includes(`data-personnel-history="${kind}"`));
  for (const text of ["Historical grade", "Historical position", "Historical function", "GRADE-18", "2010-01-01", "2020-01-01", "Historical termination"])
    assert.ok(html.includes(text), `history detail must be readable: ${text}`);
  assert.ok(!html.includes("No career events"));
  assert.doesNotMatch(html, /<(?:input|textarea|select|form)\b/u);
  assert.doesNotMatch(html, /data-action="(?:career-history-(?:new|edit|confirm|save)|career-record-save)"/u);
});

test("history pagination only exposes read actions and keeps the selected employee", async t => {
  const copy = structuredClone(employee);
  copy.careerHistory = { rank: { entries: [], page: 1, pageSize: 50, total: 51 } };
  const state = stateFor({ employeeDetail: copy });
  t.mock.method(globalThis, "fetch", async path => {
    assert.equal(path, "/api/hr/employees/18/career-history?kind=rank&page=2");
    return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({
      employee: { id: 18 }, entries: [{ id: 51, kind: "rank", data: { rank: "Last grade", appointmentDate: "2020-01-01" } }],
      page: 2, pageSize: 50, total: 51, references: { snapshots: [] }
    }) };
  });
  const controller = createEmployeeController({ state, draw() {} });
  await controller.loadHistoryPage("rank", 2);
  assert.equal(state.employeeDetail.careerHistory.rank.entries[0].id, 51);
  assert.equal(state.employeeSelectedId, 18);
  assert.equal(state.page, "employees");
});

test("late history pages cannot repopulate a dossier after returning to the list", async t => {
  const copy = structuredClone(employee);
  copy.careerHistory = { rank: { entries: [], page: 1, pageSize: 50, total: 51 } };
  let resolve;
  t.mock.method(globalThis, "fetch", () => new Promise(done => { resolve = done; }));
  const state = stateFor({ employeeDetail: copy });
  const controller = createEmployeeController({ state, draw() {} });
  const pending = controller.loadHistoryPage("rank", 2);
  controller.backToList();
  resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({
    employee: { id: 18 }, entries: [{ id: 51, kind: "rank", data: { rank: "Private late value" } }], page: 2, pageSize: 50, total: 51
  }) });
  await pending;
  assert.equal(state.employeeDetail, null);
  assert.equal(state.employeeSelectedId, null);
});

test("history pagination rejects a different employee or kind while retaining the previous page", async t => {
  const copy = structuredClone(employee);
  copy.careerHistory = { rank: { entries: [{ id: 1, kind: "rank", data: { rank: "Keep saved page" } }], page: 1, pageSize: 50, total: 51 } };
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, status: 200,
    headers: { get: () => "application/json" }, json: async () => ({ employee: { id: 19 },
      entries: [{ id: 2, kind: "senior-function", data: { title: "Wrong owner" } }], page: 2, pageSize: 50, total: 51 }) }));
  const state = stateFor({ employeeDetail: copy });
  await createEmployeeController({ state, draw() {} }).loadHistoryPage("rank", 2);
  assert.equal(copy.careerHistory.rank.page, 1);
  assert.equal(copy.careerHistory.rank.entries[0].data.rank, "Keep saved page");
  assert.equal(copy.careerHistory.rank.error, true);
});
