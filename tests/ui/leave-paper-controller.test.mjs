import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createEmployeeLeaveController } from "../../src/features/leaves/employee-request-controller.js";
import { createLeaveJourneyController } from "../../src/features/leaves/journey-controller.js";

const response = (status, body) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => "application/json" }, json: async () => body });
const employeeState = () => ({ ...structuredClone(initialState), signedIn: true, role: "employee", page: "leaveRequest",
  user: { permissions: ["requests.create", "requests.view_own"] }, csrfToken: "csrf", employeeLeaveStep: 1,
  employeeLeaveCatalog: [{ id: "sick", active: true, requestable: true, requiresBalance: false, maxDays: 3650,
    templateKey: "sick-leave", requestFields: [
    { key: "medicalCertificateDate", labelKey: "paperMedicalCertificateDate", type: "date", required: false }
  ] }],
  employeeLeaveDraft: { typeId: "sick", startDate: "2090-10-20", endDate: "2090-10-21", reason: "", details: {} } });

test("fixed-period leave calculates its end date and rejects a changed invalid duration before review", async () => {
  const state = employeeState();
  state.employeeLeaveCatalog = [{ id: "birth", active: true, requestable: true, requiresBalance: false,
    templateKey: "birth-leave", requestFields: [] }];
  state.employeeLeaveDraft.typeId = "birth";
  const controller = createEmployeeLeaveController({ state, draw() {} });
  controller.updateField("startDate", "2099-12-31");
  assert.equal(state.employeeLeaveDraft.endDate, "2100-01-02");
  controller.updateField("endDate", "2100-01-10");
  await controller.next();
  assert.equal(state.employeeLeaveError, "leaveDurationInvalid");
  assert.equal(state.employeeLeaveStep, 1);
  controller.updateField("startDate", "2099-12-31");
  await controller.next();
  assert.equal(state.employeeLeaveStep, 2);
});

test("leave paper fields update only declared keys and reject future supporting dates", async () => {
  const state = employeeState();
  const controller = createEmployeeLeaveController({ state, draw() {} });
  controller.updateDetail("medicalCertificateDate", "2000-01-01");
  controller.updateDetail("unexpected", "private");
  controller.updateDetail("medicalCertificateDate", "2999-01-01");
  assert.deepEqual(state.employeeLeaveDraft.details, { medicalCertificateDate: "2999-01-01" });
  await controller.next();
  assert.equal(state.employeeLeaveError, "leaveMedicalDateRequired");
});

test("template leave submission includes request details", async t => {
  const state = employeeState();
  state.employeeLeaveDraft.details = { medicalCertificateDate: "2000-10-10" };
  let submitted;
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    if (path === "/api/leave-types") return response(200, { types: state.employeeLeaveCatalog });
    submitted = JSON.parse(options.body);
    return response(201, { request: { id: 5, reference: "CONGE-000005", reason: "" } });
  });
  state.employeeLeaveStep = 2;
  const controller = createEmployeeLeaveController({ state, draw() {} });
  await controller.submit();
  assert.deepEqual(submitted.details, { medicalCertificateDate: "2000-10-10" });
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

test("queued leave issuance refreshes its detail only after the paper job succeeds", async t => {
  const request = { id: 7, status: "approved", templateKey: "maternity-leave", paperDataLoaded: true,
    issueFields: [{ key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true, maxLength: 120 }],
    paperData: { doctorName: "Doctor" }, documentAvailable: false };
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "leaveDetail", authEpoch: 1,
    selectedLeaveId: 7, csrfToken: "csrf", user: { permissions: ["requests.view", "documents.issue"] },
    employeeLeaveRequests: [request], leaveDecisionBusy: false };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    calls.push({ path, options });
    if (path === "/api/leave-requests/7/issue") return response(202, { job: {
      id: "leave-pdf-7", requestId: 7, kind: "leave", status: "queued", attempts: 0,
      createdAt: "2026-10-21T08:00:00.000Z", updatedAt: "2026-10-21T08:00:00.000Z"
    } });
    if (path === "/api/paper-jobs/leave-pdf-7") return response(200, { job: {
      id: "leave-pdf-7", requestId: 7, kind: "leave", status: "succeeded", attempts: 1,
      createdAt: "2026-10-21T08:00:00.000Z", updatedAt: "2026-10-21T08:00:01.000Z"
    } });
    if (path === "/api/leave-requests/7") return response(200, { request: { ...request, documentAvailable: true } });
    throw new Error(`Unexpected request: ${path}`);
  });
  const controller = createLeaveJourneyController({ state, draw() {}, pollDelay: async () => {} });
  controller.openDialog("issue");

  await controller.issue();

  assert.deepEqual(calls.map(call => call.path), [
    "/api/leave-requests/7/issue", "/api/paper-jobs/leave-pdf-7", "/api/leave-requests/7"
  ]);
  assert.equal(state.employeeLeaveRequests[0].documentAvailable, true);
  assert.equal(state.paperJobs["leave:7"].status, "succeeded");
  assert.equal(state.leaveDecision, null);
  assert.deepEqual(state.paperIssueDraft, {});
});

test("failed leave issuance preserves the HR draft and retries the same job with fresh validated fields", async t => {
  const request = { id: 7, status: "approved", templateKey: "maternity-leave", paperDataLoaded: true,
    issueFields: [{ key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true, maxLength: 120 }],
    paperData: { doctorName: "Doctor" }, documentAvailable: false };
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "leaveDetail", authEpoch: 1,
    selectedLeaveId: 7, csrfToken: "csrf", user: { permissions: ["requests.view", "documents.issue"] },
    employeeLeaveRequests: [request], leaveDecisionBusy: false };
  let issuePosts = 0;
  let jobReads = 0;
  let retryPayload;
  t.mock.method(globalThis, "fetch", async (path, options = {}) => {
    if (path === "/api/leave-requests/7/issue") {
      issuePosts++;
      if (issuePosts === 2) retryPayload = JSON.parse(options.body);
      return response(202, { job: { id: "leave-pdf-7", requestId: 7, kind: "leave", status: "queued", attempts: issuePosts - 1 } });
    }
    if (path === "/api/paper-jobs/leave-pdf-7") {
      jobReads++;
      return response(200, { job: { id: "leave-pdf-7", requestId: 7, kind: "leave",
        status: jobReads === 1 ? "failed" : "succeeded", attempts: 2 } });
    }
    if (path === "/api/leave-requests/7") return response(200, { request: { ...request, documentAvailable: true } });
    throw new Error(`Unexpected request: ${path}`);
  });
  const controller = createLeaveJourneyController({ state, draw() {}, pollDelay: async () => {} });
  controller.openDialog("issue");

  await controller.issue();

  assert.equal(state.employeeLeaveRequests[0].documentAvailable, false);
  assert.equal(state.paperJobs["leave:7"].status, "failed");
  assert.deepEqual(state.paperIssueDraft, { doctorName: "Doctor" });
  assert.equal(state.leaveDecision, "issue");
  assert.equal(state.leaveDecisionBusy, false);

  state.paperIssueDraft.doctorName = "Doctor Retry";
  await controller.issue();

  assert.equal(issuePosts, 2);
  assert.deepEqual(retryPayload, { paperData: { doctorName: "Doctor Retry" } });
  assert.equal(state.employeeLeaveRequests[0].documentAvailable, true);
  assert.equal(state.paperJobs["leave:7"].status, "succeeded");
  assert.deepEqual(state.paperIssueDraft, {});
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
