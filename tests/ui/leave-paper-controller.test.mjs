import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createEmployeeLeaveController } from "../../src/features/leaves/employee-request-controller.js";
import { createLeaveJourneyController } from "../../src/features/leaves/journey-controller.js";

const response = (status, body) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => "application/json" }, json: async () => body });
const employeeState = () => ({ ...structuredClone(initialState), signedIn: true, role: "employee", page: "leaveRequest",
  user: { permissions: ["requests.create", "requests.view_own"] }, csrfToken: "csrf", employeeLeaveStep: 1,
  employeeLeaveCatalog: [{ id: "sick", active: true, templateKey: "sick-leave", requestFields: [
    { key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true, maxLength: 100 },
    { key: "medicalDate", labelKey: "paperMedicalCertificateDate", type: "date", required: true }
  ] }],
  employeeLeaveDraft: { typeId: "sick", startDate: "2026-10-20", endDate: "2026-10-21", reason: "", details: {} } });

test("fixed-period leave calculates its end date and rejects a changed invalid duration before review", () => {
  const state = employeeState();
  state.employeeLeaveCatalog = [{ id: "birth", active: true, templateKey: "birth-leave", requestFields: [] }];
  state.employeeLeaveDraft.typeId = "birth";
  const controller = createEmployeeLeaveController({ state, draw() {} });
  controller.updateField("startDate", "2026-12-31");
  assert.equal(state.employeeLeaveDraft.endDate, "2027-01-02");
  controller.updateField("endDate", "2027-01-10");
  controller.next();
  assert.equal(state.employeeLeaveError, "leaveDurationInvalid");
  assert.equal(state.employeeLeaveStep, 1);
  controller.updateField("startDate", "2026-12-31");
  controller.next();
  assert.equal(state.employeeLeaveStep, 2);
});

test("leave paper fields update only declared keys and reject future supporting dates", () => {
  const state = employeeState();
  const controller = createEmployeeLeaveController({ state, draw() {} });
  controller.updateDetail("doctorName", "Dr. Benali");
  controller.updateDetail("unexpected", "private");
  controller.updateDetail("medicalDate", "2999-01-01");
  assert.deepEqual(state.employeeLeaveDraft.details, { doctorName: "Dr. Benali", medicalDate: "2999-01-01" });
  assert.equal(controller.next(), undefined);
  assert.equal(state.employeeLeaveError, "paperDateInvalid");
});

test("template leave submission includes request details", async t => {
  const state = employeeState();
  state.employeeLeaveDraft.details = { doctorName: "Dr. Benali", medicalDate: "2026-10-10" };
  let submitted;
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    if (path === "/api/leave-types") return response(200, { types: state.employeeLeaveCatalog });
    submitted = JSON.parse(options.body);
    return response(201, { request: { id: 5, reference: "CONGE-000005", reason: "" } });
  });
  state.employeeLeaveStep = 2;
  const controller = createEmployeeLeaveController({ state, draw() {} });
  await controller.submit();
  assert.deepEqual(submitted.details, { doctorName: "Dr. Benali", medicalDate: "2026-10-10" });
});

test("RH leave issuance requires review confirmation and sends paper data", async t => {
  const request = { id: 7, status: "approved", templateKey: "maternity-leave", templateReviewRequired: true, paperDataLoaded: true, issueFields: [
    { key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true, maxLength: 120 }
  ], paperData: { doctorName: "Doctor" } };
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "leaveDetail", authEpoch: 1,
    selectedLeaveId: 7, csrfToken: "csrf", user: { permissions: ["requests.view", "requests.process", "documents.issue"] },
    employeeLeaveRequests: [request], leaveDecisionBusy: false };
  const controller = createLeaveJourneyController({ state, draw() {} });
  controller.openDialog("issue");
  assert.deepEqual(state.paperIssueDraft, { doctorName: "Doctor" });
  state.paperIssueDraft.doctorName = "Dr. Benali";
  let calls = 0;
  let submitted;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    calls++;
    submitted = JSON.parse(options.body);
    return response(200, { request: { ...request, status: "approved", paperData: submitted.paperData, documentAvailable: true } });
  });
  await controller.issue();
  assert.equal(calls, 0);
  assert.equal(state.leaveRequestsError, "paperReviewConfirmationRequired");
  state.paperReviewConfirmed = true;
  await controller.issue();
  assert.deepEqual(submitted, { paperData: { doctorName: "Dr. Benali" }, templateReviewConfirmed: true });
  assert.equal(state.employeeLeaveRequests[0].status, "approved");
  assert.equal(state.employeeLeaveRequests[0].documentAvailable, true);
});

test("leave detail refresh uses its captured request and ignores a stale selection", async t => {
  const request = { id: 7, status: "approved", templateKey: "annual-leave" };
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "leaveDetail", authEpoch: 1,
    selectedLeaveId: 7, user: { permissions: ["requests.view"] }, employeeLeaveRequests: [request] };
  let finish;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const controller = createLeaveJourneyController({ state, draw() {} });
  const pending = controller.refreshSelected();
  state.selectedLeaveId = 8;
  state.employeeLeaveRequests = [{ id: 8, status: "submitted" }];
  finish(response(200, { request: { id: 7, paperData: { rank: "Agent" } } }));
  await pending;
  assert.deepEqual(state.employeeLeaveRequests, [{ id: 8, status: "submitted" }]);
  assert.equal(state.leaveDetailLoading, true);
});
