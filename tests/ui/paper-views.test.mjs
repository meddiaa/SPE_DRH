import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { requestForm, employeeLeaveRequest } from "../../src/features/employee/views.js";
import { requestDetail } from "../../src/features/documents/views.js";
import { leaveDetail } from "../../src/features/leaves/request-views.js";
import { t } from "../../src/shared/i18n.js";

const fields = [{ key: "purpose", labelKey: "paperPurpose", type: "text", required: true, maxLength: 120 }];

test("employee document form renders catalog paper fields and a review summary", () => {
  const state = { ...structuredClone(initialState), role: "employee", signedIn: true, page: "newRequest", step: 1,
    formKind: "attestation", formType: "visa", documentRequestDetails: { purpose: "Visa" }, user: { permissions: ["requests.create"] },
    documentCatalog: [{ id: "visa", kind: "attestation", active: true, templateKey: "visa-attestation", names: { fr: "Visa" }, requestFields: fields }] };
  assert.match(requestForm(state), /data-paper-detail="purpose"/);
  state.step = 2;
  assert.match(requestForm(state), /Visa/);
});

test("employee leave form renders supporting fields and RH detail renders the issue dialog inputs", () => {
  const requestFields = [{ key: "medicalCertificateDate", labelKey: "paperMedicalCertificateDate", type: "date", required: true }];
  const request = { id: 8, reference: "CONGE-000008", employeeName: "Amina", employeeNumber: "EMP-8", typeId: "sick",
    typeNames: { fr: "Congé maladie" }, status: "approved", startDate: "2026-10-13", endDate: "2026-10-14", days: 2,
    reason: "", requiresBalance: false, charges: [], history: [], requestFields, details: { medicalCertificateDate: "2026-10-01" },
    templateKey: "maternity-leave", templateReviewRequired: true,
    issueFields: [{ key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true, maxLength: 120 }], paperData: {} };
  const employee = { ...structuredClone(initialState), role: "employee", signedIn: true, page: "leaveRequest", employeeLeaveStep: 1,
    employeeLeaveCatalog: [{ id: "sick", active: true, requestable: true, maxDays: 30, templateKey: "sick-leave", requestFields }],
    employeeLeaveDraft: { typeId: "sick", startDate: "2026-10-13", endDate: "2026-10-14", reason: "", details: {} } };
  assert.match(employeeLeaveRequest(employee), /data-paper-detail="medicalCertificateDate"/);

  const hr = { ...structuredClone(initialState), role: "hr", signedIn: true, page: "leaveDetail", selectedLeaveId: 8,
    leaveDecision: "issue", paperIssueDraft: {}, employeeLeaveRequests: [request] };
  const html = leaveDetail(hr);
  assert.doesNotMatch(html, /paperDraftNotice|Word template/u);
  assert.match(html, /data-paper-detail="doctorName"/);
  assert.match(html, /paper-review-confirmed/);
  assert.match(html, /2026-10-01/);
  assert.match(html, /98/);
  assert.match(html, /150/);
});

test("RH document details show saved request values and never a hardcoded French issue warning", () => {
  const state = { ...structuredClone(initialState), role: "hr", signedIn: true, page: "detail", selectedId: 9,
    user: { permissions: ["requests.view", "requests.process", "documents.issue"] },
    documentCatalog: [{ id: "visa", names: { fr: "Visa" }, requestFields: fields }],
    requests: [{ id: 9, type: "visa", person: { name: "Amina", number: "E-9", direction: "Direction" }, created: "2026-10-12",
      status: "approved", details: { purpose: "Émigration" }, templateReviewRequired: true, issueFields: [], history: [] }] };
  const html = requestDetail(state);
  assert.match(html, /Émigration/);
  assert.doesNotMatch(html, /paperDraftNotice|Word template/u);
  assert.doesNotMatch(html, /Document de démonstration sans valeur officielle/);
  state.requests[0].status = "issued";
  assert.match(requestDetail(state), /data-action="download"[^>]*data-id="9"/);
  state.user.permissions = ["requests.view"];
  assert.doesNotMatch(requestDetail(state), /data-action="download"/);
});

test("RH document details show an active PDF job and disable another issuance", () => {
  const state = { ...structuredClone(initialState), lang: "en", role: "hr", signedIn: true, page: "detail", selectedId: 9,
    confirmAction: "issue", paperIssueDraft: { purpose: "Visa" },
    user: { permissions: ["requests.view", "documents.issue"] },
    requests: [{ id: 9, type: "visa", person: { name: "Amina", number: "E-9", direction: "Direction" },
      created: "2026-10-12", status: "approved", templateKey: "work-certificate", paperDataLoaded: true,
      issueFields: fields, history: [] }],
    paperJobs: { "document:9": { id: "job-9", requestId: 9, kind: "document", status: "running", attempts: 1 } } };

  const html = requestDetail(state);

  assert.match(html, new RegExp(t("en", "paperJobRunning")));
  assert.match(html, /data-action="show-issue"[^>]*disabled/);
  assert.match(html, /id="document-issue-purpose"[^>]*disabled/);
  assert.match(html, /data-action="confirm-issue"[^>]*disabled/);
});

test("RH leave details show PDF progress and retain retry fields after a failed job", () => {
  const request = { id: 8, reference: "CONGE-000008", employeeName: "Amina", employeeNumber: "EMP-8", typeId: "sick",
    typeNames: { en: "Sick leave" }, status: "approved", startDate: "2026-10-13", endDate: "2026-10-14", days: 2,
    reason: "", requiresBalance: false, charges: [], history: [], requestFields: [], details: {},
    templateKey: "sick-leave", paperDataLoaded: true,
    issueFields: [{ key: "doctorName", labelKey: "paperDoctorName", type: "text", required: true }], documentAvailable: false };
  const state = { ...structuredClone(initialState), lang: "en", role: "hr", signedIn: true, page: "leaveDetail",
    selectedLeaveId: 8, user: { permissions: ["requests.view", "documents.issue"] }, employeeLeaveRequests: [request],
    paperJobs: { "leave:8": { id: "leave-job-8", requestId: 8, kind: "leave", status: "failed", attempts: 2 } },
    leaveDecision: "issue", paperIssueDraft: { doctorName: "Dr. Benali" }, paperIssueDraftKey: "leave:8" };

  const html = leaveDetail(state);

  assert.match(html, new RegExp(t("en", "paperJobFailed")));
  assert.match(html, new RegExp(t("en", "retryIssue")));
  assert.match(html, /value="Dr\. Benali"/);
  assert.doesNotMatch(html, /data-action="confirm-leave-issue"[^>]*disabled/);
});

test("paper job status messages are available in French, English, and Arabic", () => {
  for (const lang of ["fr", "en", "ar"]) {
    for (const key of ["paperJobQueued", "paperJobRunning", "paperJobRetrying", "paperJobSucceeded", "paperJobFailed"]) {
      assert.notEqual(t(lang, key), key, `${lang} ${key}`);
    }
  }
});

test("a succeeded job does not promise a ready document until request detail confirms issuance", () => {
  const request = { id: 9, type: "visa", person: { name: "Amina", number: "E-9", direction: "Direction" },
    created: "2026-10-12", status: "approved", templateKey: "work-certificate", paperDataLoaded: true,
    issueFields: fields, history: [] };
  const state = { ...structuredClone(initialState), lang: "en", role: "hr", signedIn: true, page: "detail", selectedId: 9,
    user: { permissions: ["requests.view", "documents.issue"] }, requests: [request],
    paperJobs: { "document:9": { id: "job-9", requestId: 9, kind: "document", status: "succeeded", attempts: 1 } } };

  const refreshing = requestDetail(state);
  assert.match(refreshing, new RegExp(t("en", "paperJobSucceededRefreshing")));
  assert.doesNotMatch(refreshing, /data-action="download"/);

  request.status = "issued";
  const issued = requestDetail(state);
  assert.match(issued, new RegExp(t("en", "paperJobSucceeded")));
  assert.match(issued, /data-action="download"/);
});

test("a bounded paper poll offers a status check without blocking the request detail", () => {
  const state = { ...structuredClone(initialState), lang: "en", role: "hr", signedIn: true, page: "detail", selectedId: 9,
    user: { permissions: ["requests.view", "documents.issue"] },
    requests: [{ id: 9, type: "visa", person: { name: "Amina", number: "E-9", direction: "Direction" },
      created: "2026-10-12", status: "approved", history: [] }],
    paperJobs: { "document:9": { id: "job-9", requestId: 9, kind: "document", status: "running", attempts: 1, pollingTimedOut: true } } };

  const html = requestDetail(state);

  assert.match(html, new RegExp(t("en", "paperJobStillProcessing")));
  assert.match(html, /data-action="check-paper-job" data-kind="document" data-id="9"/);
  assert.match(html, /data-action="show-issue"[^>]*disabled/);
});

test("provisional template warnings stay visible in all interface languages", () => {
  for (const lang of ["fr", "en", "ar"]) {
    assert.ok(t(lang, "paperMaternityWarning"));
    assert.ok(t(lang, "paperGenericWarning"));
  }
});
