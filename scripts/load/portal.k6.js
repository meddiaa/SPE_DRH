// Standalone k6 module. Fixtures contain disposable sessions and must stay private.
import http from "k6/http";
import { check, sleep } from "k6";
import execution from "k6/execution";
import { Counter, Rate, Trend } from "k6/metrics";
import { validPaperJobResponse } from "./job-contract.mjs";
import { PDF_JOB_EVENT_PREFIX } from "./job-events.mjs";

if (!__ENV.PORTAL_LOAD_FIXTURE) throw new Error("A private isolated portal fixture is required");
const fixture = JSON.parse(open(__ENV.PORTAL_LOAD_FIXTURE));
const origin = /^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})$/u.exec(fixture.baseUrl || "");
const port = Number(origin?.[1]);
if (!origin || port < 1025 || port > 65535 || [3000, 3001, 3306].includes(port)) {
  throw new Error("Load traffic requires an isolated IPv4 loopback HTTP origin on an ephemeral port");
}
const employees = fixture.actors?.employees;
const validActor = actor => actor && typeof actor.cookie === "string" && actor.cookie.length > 0 &&
  typeof actor.csrfToken === "string" && actor.csrfToken.length > 0;
if (!Array.isArray(employees) || employees.length < 2 || !employees.every(actor => validActor(actor) &&
    Number.isSafeInteger(actor.employeeId) && actor.employeeId > 0) ||
    !validActor(fixture.actors.hr) || !validActor(fixture.actors.admin) ||
    !Array.isArray(fixture.employeeIds) || !fixture.employeeIds.length ||
    !fixture.employeeIds.every(id => Number.isSafeInteger(id) && id > 0)) {
  throw new Error("The isolated fixture needs employee, HR and admin sessions and employee IDs");
}

function integerSetting(name, fallback, minimum, maximum) {
  const raw = __ENV[name] === undefined ? String(fallback) : __ENV[name];
  if (!/^\d+$/u.test(raw) || Number(raw) < minimum || Number(raw) > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return Number(raw);
}

const phase = __ENV.LOAD_PHASE || "browse10";
const browseMatch = /^browse(10|25|50|100)$/u.exec(phase);
const burstMatch = /^pdf-burst(2|5|10)$/u.exec(phase);
if (!browseMatch && !burstMatch && !["writes", "pdf-single", "mixed", "soak"].includes(phase)) {
  throw new Error("Unknown isolated load phase");
}
const durationText = __ENV.LOAD_DURATION || (phase === "soak" ? "60s" : "20s");
const maximumSeconds = phase === "soak" ? 300 : 120;
if (!/^\d+s?$/u.test(durationText) || Number(durationText.replace(/s$/u, "")) < 1 ||
    Number(durationText.replace(/s$/u, "")) > maximumSeconds) {
  throw new Error(`LOAD_DURATION must be 1 to ${maximumSeconds} seconds`);
}
const duration = `${Number(durationText.replace(/s$/u, ""))}s`;
const pdfOffset = integerSetting("PDF_OFFSET", 0, 0, 10000);
const pdfWaitTimeoutSeconds = integerSetting("PDF_WAIT_TIMEOUT_SECONDS", 420, 30, 420);
const pdfCount = burstMatch ? Number(burstMatch[1]) : phase === "mixed" ? 3 :
  phase === "pdf-single" ? integerSetting("PDF_COUNT", 1, 1, 1000) : 0;
if (pdfCount) {
  const jobs = fixture.pdfJobs;
  const selected = Array.isArray(jobs) ? jobs.slice(pdfOffset, pdfOffset + pdfCount) : [];
  if (selected.length !== pdfCount || !selected.every(job =>
    Number.isSafeInteger(job.id) && job.id > 0 && ["document", "leave"].includes(job.kind) &&
    ["ar", "fr", "en"].includes(job.language) && Number.isInteger(job.ownerIndex) &&
    job.ownerIndex >= 0 && job.ownerIndex < employees.length && job.paperData &&
    typeof job.paperData === "object" && !Array.isArray(job.paperData)) ||
    new Set(selected.map(job => `${job.kind}:${job.id}`)).size !== selected.length) {
    throw new Error("PDF phases require distinct approved jobs with valid owners and paper fields");
  }
}
const careerUpdates = phase === "mixed" ? fixture.mixedCareerUpdates : fixture.careerUpdates;
if (phase === "writes" || phase === "mixed") {
  const updates = careerUpdates;
  const pdfOwnerIds = new Set((fixture.pdfJobs || []).map(job => employees[job.ownerIndex]?.employeeId));
  if (!Array.isArray(updates) || updates.length !== 20 || !updates.every(update =>
    Number.isSafeInteger(update.employeeId) && update.employeeId > 0 && update.section === "current" &&
    update.expectedVersion === 1 && update.expectedCivilVersion === 1 &&
    update.data && typeof update.data === "object" && !Array.isArray(update.data) &&
    Object.keys(update.data).length > 0 && typeof update.reason === "string" && update.reason.length >= 5 &&
    !pdfOwnerIds.has(update.employeeId)) || new Set(updates.map(update => update.employeeId)).size !== 20) {
    throw new Error("Writes require twenty distinct current career updates separate from PDF owners");
  }
}

const normalErrors = new Rate("normal_errors");
const operationDuration = new Trend("operation_duration", true);
const pdfAttempts = new Counter("pdf_attempts");
const pdfAccepted = new Counter("pdf_accepted");
const pdfSuccess = new Counter("pdf_success");
const pdfAdmissionFailure = new Counter("pdf_admission_failure");
const pdfFailure = new Counter("pdf_failure");
const pdfWaitTimeout = new Counter("pdf_wait_timeout");
const pdfDownloadFailure = new Counter("pdf_download_failure");
const pdfOwnershipFailure = new Counter("pdf_ownership_failure");
const pdfDownloaded = new Counter("pdf_download_success");
const pdfEnqueueDuration = new Trend("pdf_enqueue_duration", true);
const pdfWaitDuration = new Trend("pdf_wait_duration", true);
const pdfCompletionWaitDuration = new Trend("pdf_completion_wait_duration", true);
const pdfEndToEndDuration = new Trend("pdf_end_to_end_duration", true);
const writesAttempts = new Counter("writes_attempts");
const writesCompleted = new Counter("writes_completed");
const normalOperations = ["profile", "documents_list", "leaves_list", "notifications",
  "hr_directory", "hr_career_list", "hr_career_detail", "admin_activity", "career_save", "admin_document_create"];
const thresholds = {
  checks: ["rate==1"], normal_errors: ["rate<0.01"],
  pdf_admission_failure: ["count==0"], pdf_failure: ["count==0"], pdf_wait_timeout: ["count==0"],
  pdf_download_failure: ["count==0"], pdf_ownership_failure: ["count==0"]
};
for (const operation of normalOperations) {
  thresholds[`operation_duration{operation:${operation}}`] = ["p(95)<2000"];
}
for (const operation of ["document_submit", "leave_submit", "pdf_enqueue", "pdf_job_poll", "pdf_download", "pdf_download_denied"]) {
  // Materialize tagged latency submetrics in the JSON summary, without an arbitrary PDF latency gate.
  thresholds[`operation_duration{operation:${operation}}`] = [];
}
const scenarios = {};
if (browseMatch || phase === "soak" || phase === "mixed") {
  scenarios.browse = { executor: "constant-vus", exec: "browse", vus: phase === "mixed" ? 20 :
    phase === "soak" ? 25 : Number(browseMatch[1]), duration, gracefulStop: "5s" };
}
if (phase === "writes" || phase === "mixed") {
  scenarios.writes = { executor: "shared-iterations", exec: "writeRequests", vus: 10,
    iterations: 20, maxDuration: "120s", gracefulStop: "0s" };
}
if (pdfCount) {
  scenarios.pdf = { executor: "shared-iterations", exec: "issuePdf", vus: burstMatch ? pdfCount : 1,
    iterations: pdfCount, maxDuration: "480s", gracefulStop: "0s" };
}
export const options = {
  scenarios, thresholds, maxRedirects: 0, discardResponseBodies: true,
  summaryTrendStats: ["min", "avg", "med", "max", "p(90)", "p(95)", "p(99)"],
  systemTags: ["status", "method", "name", "scenario", "expected_response"],
  tags: { phase }
};

function request(actor, method, path, operation, body, extra = {}) {
  const tags = { operation, ...(extra.tags || {}) };
  const params = {
    headers: { Cookie: actor.cookie, ...(method === "GET" ? {} : {
      "Content-Type": "application/json", Origin: fixture.baseUrl, "X-CSRF-Token": actor.csrfToken
    }), ...(extra.headers || {}) },
    // A fresh jar prevents one role's response cookies from affecting another role.
    jar: new http.CookieJar(), redirects: 0, timeout: extra.timeout || "15s",
    responseType: extra.responseType || "text", tags: { ...tags, name: operation },
    responseCallback: http.expectedStatuses(...(extra.expectedStatuses || [200]))
  };
  const response = http.request(method, `${fixture.baseUrl}${path}`,
    body === undefined ? null : JSON.stringify(body), params);
  operationDuration.add(response.timings.duration, tags);
  return response;
}

function parsedBody(response) {
  try { return response.json(); } catch { return null; }
}

function read(actor, path, operation, valid) {
  const response = request(actor, "GET", path, operation);
  const body = parsedBody(response);
  const good = response.status === 200 && body !== null && valid(body);
  normalErrors.add(!good, { operation });
  check(good, { "read status and shape are valid": value => value }, { operation });
}

export function browse() {
  const sequence = execution.scenario.iterationInTest;
  const employee = employees[(sequence + execution.vu.idInTest - 1) % employees.length];
  switch (sequence % 8) {
    case 0: read(employee, "/api/employee/profile", "profile", body => !!body.profile); break;
    case 1: read(employee, "/api/document-requests", "documents_list", body => Array.isArray(body.requests)); break;
    case 2: read(employee, "/api/leave-requests", "leaves_list", body => Array.isArray(body.requests)); break;
    case 3: read(employee, "/api/notifications", "notifications", body => Array.isArray(body.notifications)); break;
    case 4: read(fixture.actors.hr, "/api/hr/employees?page=1", "hr_directory", body => Array.isArray(body.employees)); break;
    case 5: read(fixture.actors.hr, "/api/hr/career-records?section=civil&page=1", "hr_career_list",
      body => Array.isArray(body.employees)); break;
    case 6: read(fixture.actors.hr, `/api/hr/employees/${fixture.employeeIds[sequence % fixture.employeeIds.length]}/career-records`,
      "hr_career_detail", body => !!body.records); break;
    case 7: read(fixture.actors.admin, "/api/activity?page=1", "admin_activity", body => Array.isArray(body.activity)); break;
  }
  sleep(0.5 + Math.random() * 0.5);
}

export function writeRequests() {
  writesAttempts.add(1);
  const sequence = execution.scenario.iterationInTest;
  const actor = employees[sequence % employees.length];
  const document = sequence % 2 === 0;
  const operation = document ? "document_submit" : "leave_submit";
  const start = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 1 + sequence * 4));
  const end = new Date(start.getTime() + 2 * 86400000);
  const body = document ? { typeId: "workVisaAttestation", details: { purpose: "Synthetic load verification" } } :
    { typeId: "ministryBirth", startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10),
      reason: "Synthetic load verification", details: {} };
  const response = request(actor, "POST", document ? "/api/document-requests" : "/api/leave-requests", operation,
    body, { headers: { "Idempotency-Key": `load_${phase}_${Date.now()}_${execution.vu.idInTest}_${sequence}` },
      expectedStatuses: [201] });
  const result = parsedBody(response);
  const good = response.status === 201 && Number.isSafeInteger(result?.request?.id) && result.request.id > 0;
  normalErrors.add(!good, { operation });
  check(good, { "new request was created": value => value }, { operation });

  const update = careerUpdates[sequence];
  const career = request(fixture.actors.hr, "POST", `/api/hr/employees/${update.employeeId}/career-records/current`,
    "career_save", { data: update.data, expectedVersion: update.expectedVersion,
      expectedCivilVersion: update.expectedCivilVersion, reason: update.reason });
  const careerBody = parsedBody(career);
  const corrected = career.status === 200 && careerBody?.record?.version === 2;
  normalErrors.add(!corrected, { operation: "career_save" });
  check(corrected, { "career correction increments the version": value => value }, { operation: "career_save" });

  const type = { kind: "attestation", names: { fr: `Load ${phase} ${sequence}`, en: `Load ${phase} ${sequence}`, ar: `اختبار حمل ${phase} ${sequence}` },
    template: { language: "en", title: "Synthetic load document", body: "Employee: {{employeeName}}" } };
  const catalog = request(fixture.actors.admin, "POST", "/api/admin/document-types", "admin_document_create", type,
    { expectedStatuses: [201] });
  const catalogBody = parsedBody(catalog);
  const created = catalog.status === 201 && typeof catalogBody?.type?.id === "string" &&
    catalogBody.type.names?.fr === type.names.fr && Number.isSafeInteger(catalogBody.type.templateRevisionId) &&
    catalogBody.type.templateRevisionId > 0;
  normalErrors.add(!created, { operation: "admin_document_create" });
  check(created, { "admin creates a type with its text template": value => value }, { operation: "admin_document_create" });
  if (good && corrected && created) writesCompleted.add(1);
}

export function issuePdf() {
  const job = fixture.pdfJobs[pdfOffset + execution.scenario.iterationInTest];
  const path = `/api/${job.kind === "document" ? "document" : "leave"}-requests/${job.id}`;
  const tags = { kind: job.kind, language: job.language };
  const endToEndStartedAt = Date.now();
  pdfAttempts.add(1, tags);
  const response = request(fixture.actors.hr, "POST", `${path}/issue`, "pdf_enqueue",
    { paperData: job.paperData, ...(job.templateReviewRequired ? { templateReviewConfirmed: true } : {}) },
    { tags, expectedStatuses: [202], timeout: "20s" });
  pdfEnqueueDuration.add(response.timings.duration, tags);
  const result = parsedBody(response);
  const accepted = validPaperJobResponse(response.status, result,
    { requestId: job.id, kind: job.kind, admission: true });
  check(accepted, { "PDF job was durably accepted": value => value }, tags);
  if (!accepted) { pdfAdmissionFailure.add(1, tags); return; }
  const acceptedJob = result.job;
  console.log(`${PDF_JOB_EVENT_PREFIX}${JSON.stringify({ event: "accepted", id: acceptedJob.id,
    requestId: acceptedJob.requestId, kind: acceptedJob.kind, status: acceptedJob.status, attempts: acceptedJob.attempts })}`);
  pdfAccepted.add(1, tags);

  const enqueueFinishedAt = Date.now();
  const waitStartedAt = enqueueFinishedAt;
  const deadline = waitStartedAt + pdfWaitTimeoutSeconds * 1000;
  let finalJob = acceptedJob;
  while (!["succeeded", "failed"].includes(finalJob.status) && Date.now() < deadline) {
    sleep(0.5);
    const statusResponse = request(fixture.actors.hr, "GET", `/api/paper-jobs/${acceptedJob.id}`, "pdf_job_poll",
      undefined, { tags });
    const statusBody = parsedBody(statusResponse);
    const valid = validPaperJobResponse(statusResponse.status, statusBody,
      { id: acceptedJob.id, requestId: job.id, kind: job.kind });
    check(valid, { "PDF job status matches its admission": value => value }, tags);
    if (!valid) { pdfFailure.add(1, tags); return; }
    finalJob = statusBody.job;
  }
  if (!["succeeded", "failed"].includes(finalJob.status)) {
    pdfWaitTimeout.add(1, tags);
    pdfFailure.add(1, tags);
    check(false, { "PDF job reached a terminal state before the wait limit": value => value }, tags);
    return;
  }
  const terminalAt = Date.now();
  const queueWaitMs = Date.parse(finalJob.startedAt) - Date.parse(finalJob.createdAt);
  if (Number.isFinite(queueWaitMs) && queueWaitMs >= 0) pdfWaitDuration.add(queueWaitMs, tags);
  else { pdfFailure.add(1, tags); check(false, { "PDF job timestamps permit queue wait measurement": value => value }, tags); return; }
  pdfCompletionWaitDuration.add(terminalAt - waitStartedAt, tags);
  pdfEndToEndDuration.add(terminalAt - endToEndStartedAt, tags);
  console.log(`${PDF_JOB_EVENT_PREFIX}${JSON.stringify({ event: "terminal", id: finalJob.id,
    requestId: finalJob.requestId, kind: finalJob.kind, status: finalJob.status, attempts: finalJob.attempts,
    startedAt: finalJob.startedAt, completedAt: finalJob.completedAt })}`);
  if (finalJob.status !== "succeeded") {
    pdfFailure.add(1, tags);
    check(false, { "PDF job completed successfully": value => value }, tags);
    return;
  }
  pdfSuccess.add(1, tags);
  const owner = employees[job.ownerIndex];
  const download = request(owner, "GET", `${path}/download`, "pdf_download", undefined,
    { tags, responseType: "binary" });
  const bytes = download.body instanceof ArrayBuffer ? new Uint8Array(download.body) : [];
  const valid = download.status === 200 && String(download.headers["Content-Type"] || "").includes("application/pdf") &&
    bytes.length > 1024 && bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70 && bytes[4] === 45;
  check(valid, { "owner receives nonempty PDF bytes": value => value }, tags);
  if (valid) pdfDownloaded.add(1, tags); else pdfDownloadFailure.add(1, tags);
  const outsider = employees.find(actor => actor.employeeId !== owner.employeeId);
  if (!outsider) { pdfOwnershipFailure.add(1, tags); check(false, { "another employee is available": value => value }, tags); return; }
  const denied = request(outsider, "GET", `${path}/download`, "pdf_download_denied", undefined,
    { tags, expectedStatuses: [404] });
  const inaccessible = denied.status === 404;
  check(inaccessible, { "another employee cannot download the PDF": value => value }, tags);
  if (!inaccessible) pdfOwnershipFailure.add(1, tags);
}

export function handleSummary(data) {
  const metrics = data.metrics;
  const count = name => metrics[name]?.values?.count || 0;
  const summary = {
    phase, durationSeconds: data.state.testRunDurationMs / 1000,
    metrics, rootGroup: data.root_group
  };
  const output = { stdout: `${phase}: requests=${count("http_reqs")} pdf_attempts=${count("pdf_attempts")} ` +
    `writes_completed=${count("writes_completed")}/${count("writes_attempts")} ` +
    `pdf_accepted=${count("pdf_accepted")} pdf_success=${count("pdf_success")} pdf_failure=${count("pdf_failure")} ` +
    `pdf_download_failure=${count("pdf_download_failure")} ownership_failure=${count("pdf_ownership_failure")}\n` };
  if (__ENV.K6_SUMMARY_PATH) output[__ENV.K6_SUMMARY_PATH] = JSON.stringify(summary, null, 2);
  return output;
}
