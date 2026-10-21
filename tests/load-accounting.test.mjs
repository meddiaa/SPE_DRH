import test from "node:test";
import assert from "node:assert/strict";
import { pdfLoadAccounting } from "../scripts/load/accounting.mjs";
import { validPaperJobResponse } from "../scripts/load/job-contract.mjs";

const expectedJobs = Array.from({ length: 35 }, (_, index) => ({ id: index + 1,
  kind: index % 2 ? "leave" : "document" }));

function successfulRun() {
  const jobs = expectedJobs.map(job => ({ ...job }));
  const acceptedJobs = expectedJobs.map(job => ({ id: String(1000 + job.id), requestId: job.id,
    kind: job.kind, status: "queued", attempts: 0 }));
  const completedJobs = acceptedJobs.map(job => ({ ...job, status: "succeeded", attempts: 1,
    startedAt: "2026-10-21T12:00:00.000Z", completedAt: "2026-10-21T12:00:01.000Z" }));
  const conversions = expectedJobs.map(job => ({ requestId: job.id, kind: job.kind, outcome: "success" }));
  const jobEvidence = expectedJobs.map(job => ({ requestId: job.id, kind: job.kind, files: 1, issueEvents: 1,
    issueAudits: 1, notifications: 1, ownerNotifications: 1 }));
  const integrity = { issuedRequests: 35, files: 35, issueEvents: 35, issueAudits: 35,
    notifications: 35, audits: 141, auditEvidence: 141 };
  return { expectedJobs: jobs, acceptedJobs, completedJobs, conversions, jobEvidence, integrity };
}

test("all 35 distinct accepted PDF jobs finish successfully with matching issuance evidence", () => {
  assert.deepEqual(pdfLoadAccounting(successfulRun()), []);
});

test("document and leave request IDs may overlap without mixing their issuance evidence", () => {
  const run = successfulRun();
  const original = run.expectedJobs[34];
  const replacement = { ...original, id: run.expectedJobs[0].id, kind: "leave" };
  run.expectedJobs[34] = replacement;
  for (const key of ["acceptedJobs", "completedJobs", "conversions", "jobEvidence"])
    run[key][34] = { ...run[key][34], requestId: replacement.id, kind: "leave" };
  assert.deepEqual(pdfLoadAccounting(run), []);
});

test("same-count duplicate acceptance cannot hide a missing requested job", () => {
  const run = successfulRun();
  run.acceptedJobs[34] = { ...run.acceptedJobs[33] };
  assert.ok(pdfLoadAccounting(run).includes("accepted-job-set"));
});

test("terminal jobs must match the accepted job and finish as succeeded", () => {
  const run = successfulRun();
  run.completedJobs[8] = { ...run.completedJobs[8], status: "failed" };
  run.completedJobs[9] = { ...run.completedJobs[9], requestId: 700 };
  assert.ok(pdfLoadAccounting(run).includes("completed-job-set"));
});

test("conversion retries reconcile by request rather than by the phase where the worker ran", () => {
  const run = successfulRun();
  run.completedJobs[17] = { ...run.completedJobs[17], attempts: 2 };
  run.conversions.push({ requestId: 18, kind: "leave", outcome: "WORD_PDF_TIMEOUT", phase: "pdf-burst5" });
  run.conversions[17] = { ...run.conversions[17], phase: "mixed" };
  assert.deepEqual(pdfLoadAccounting(run), []);
});

test("converter attempts must match job attempt counts and end in exactly one success", () => {
  const run = successfulRun();
  run.completedJobs[17] = { ...run.completedJobs[17], attempts: 2 };
  run.conversions.push({ requestId: 18, kind: "leave", outcome: "WORD_PDF_TIMEOUT" });
  run.conversions[17] = { requestId: 18, kind: "leave", outcome: "WORD_PDF_TIMEOUT" };
  assert.ok(pdfLoadAccounting(run).includes("conversion-attempts"));
});

test("worker attempts cannot exceed the initial call plus two automatic retries", () => {
  const run = successfulRun();
  run.completedJobs[4] = { ...run.completedJobs[4], attempts: 4 };
  run.conversions.push({ requestId: 5, outcome: "WORD_PDF_TIMEOUT" },
    { requestId: 5, outcome: "WORD_PDF_TIMEOUT" }, { requestId: 5, outcome: "WORD_PDF_TIMEOUT" });
  assert.ok(pdfLoadAccounting(run).includes("completed-job-set"));
});

test("issuance records and per-request file, audit, workflow, and notification evidence must be exact", () => {
  const run = successfulRun();
  run.jobEvidence[12] = { ...run.jobEvidence[12], files: 2, ownerNotifications: 0 };
  run.integrity = { ...run.integrity, notifications: 34 };
  const failures = pdfLoadAccounting(run);
  assert.ok(failures.includes("job-evidence"));
  assert.ok(failures.includes("integrity-counts"));
});

test("POST admission requires a valid 202 job tied to the expected request and kind", () => {
  const body = { job: { id: "901", requestId: 12, kind: "document", status: "queued", attempts: 0,
    createdAt: "2026-10-21T12:00:00.000Z", updatedAt: "2026-10-21T12:00:00.000Z",
    startedAt: null, completedAt: null } };
  assert.equal(validPaperJobResponse(202, body, { requestId: 12, kind: "document", admission: true }), true);
  assert.equal(validPaperJobResponse(200, body, { requestId: 12, kind: "document", admission: true }), false);
  assert.equal(validPaperJobResponse(202, body, { requestId: 13, kind: "document", admission: true }), false);
  assert.equal(validPaperJobResponse(202, body, { requestId: 12, kind: "leave", admission: true }), false);
  assert.equal(validPaperJobResponse(202, { job: { ...body.job, attempts: 4 } },
    { requestId: 12, kind: "document", admission: true }), false);
});

test("job polling validates terminal status and keeps the accepted job identity", () => {
  const accepted = { id: "901", requestId: 12, kind: "document" };
  const body = { job: { ...accepted, status: "succeeded", attempts: 1,
    createdAt: "2026-10-21T11:59:59.000Z", updatedAt: "2026-10-21T12:00:01.000Z",
    startedAt: "2026-10-21T12:00:00.000Z", completedAt: "2026-10-21T12:00:01.000Z" } };
  assert.equal(validPaperJobResponse(200, body, accepted), true);
  assert.equal(validPaperJobResponse(200, { job: { ...body.job, id: "902" } }, accepted), false);
  assert.equal(validPaperJobResponse(200, { job: { ...body.job, completedAt: "invalid" } }, accepted), false);
  assert.equal(validPaperJobResponse(200, { job: { ...body.job, status: "unknown" } }, accepted), false);
});
