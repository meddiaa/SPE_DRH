// Runs only against a newly created synthetic schema and an ephemeral local portal.
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { cpus, totalmem, platform, tmpdir } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises";
import { resolve, join, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, strFromU8 } from "fflate";
import { convertWordToPdf, wordPdfTimeout } from "../../server/lib/word-pdf.mjs";
import { loadDatabaseConfig, workloadConfig, summarizeSamples } from "./config.mjs";
import { createLoadFixture, callFixture, syntheticCivil } from "./fixture.mjs";
import { pdfLoadAccounting } from "./accounting.mjs";
import { validPaperJobResponse } from "./job-contract.mjs";
import { parsePdfJobEvents } from "./job-events.mjs";

const execFileAsync = promisify(execFile);
const config = loadDatabaseConfig(process.env);
const workload = workloadConfig(process.env);
const k6 = process.env.K6_PATH || "k6";
const python = process.env.LOAD_PYTHON || "python";
const root = fileURLToPath(new URL("../../", import.meta.url));
const target = resolve(process.env.LOAD_REPORT || join(root, "docs", "reviews", `real-pdf-load-${Date.now()}.json`));
assert.ok(target.endsWith(".json"), "LOAD_REPORT must name a new JSON file");
try { await stat(target); throw new Error("Refusing to overwrite an existing load report"); }
catch (error) { if (error.code !== "ENOENT") throw error; }
const k6Version = (await execFileAsync(k6, ["version"], { windowsHide: true, timeout: 15000 })).stdout.trim();
await execFileAsync(python, ["-c", "import pypdf"], { windowsHide: true, timeout: 15000 });
await execFileAsync(python, [join(root, "tests", "load-pdf-inspection.test.py")], { windowsHide: true, timeout: 15000 });
const directory = await mkdtemp(join(tmpdir(), "drh-real-load-"));
// Restrict the temporary bearer-session fixture on Windows as well as POSIX.
if (process.platform === "win32") {
  const identity = (await execFileAsync("whoami", [], { windowsHide: true })).stdout.trim();
  await execFileAsync("icacls", [directory, "/inheritance:r", "/grant:r", `${identity}:(OI)(CI)F`, "SYSTEM:(OI)(CI)F"], { windowsHide: true });
}
const results = { startedAt: new Date().toISOString(), tool: k6Version, runtime: process.version,
  hardware: { platform: platform(), cpuModel: cpus()[0]?.model, logicalCpus: cpus().length,
    totalMemoryGiB: Math.round(totalmem() / 1073741824 * 10) / 10 },
  configuration: { ...workload, employees: 100, databaseConnections: 10, paperJobQueueCapacity: Number(process.env.PAPER_JOB_QUEUE_LIMIT ?? 100),
    converterConcurrency: 1, converterWaitingQueue: 0, converterTimeoutMs: wordPdfTimeout(process.env), converterMaxAttempts: 3 },
  caveats: ["Local co-located load generator, portal, MySQL and Microsoft Word; not ministry server capacity",
    "Pre-created authenticated sessions; login bursts are measured by the separate existing concurrency harness",
    "Real Windows Word conversion, without converter stubs",
    "PDF jobs are admitted separately from conversion completion; converter attempts are attributed by request ID"],
  latencyDefinitions: { enqueueMs: "k6 POST /issue duration", queueWaitMs: "job createdAt to startedAt",
    completionWaitMs: "enqueue response to observed terminal job state", generationMs: "Word converter callback elapsed",
    endToEndMs: "k6 POST start to observed terminal job state" },
  phases: [], conversions: [], reconciliation: [], inspections: [] };
let fixture, phase = "setup", saved = false, processSampler = null;
let pdfJobByRequestId = new Map(), pdfJobByOwnerIndex = new Map();
let activeChild = null, interrupted = false;
const interrupt = () => { interrupted = true; activeChild?.kill(); };
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);
const progress = message => console.log(JSON.stringify({ event: "load_progress", message }));
const bytesDigest = bytes => createHash("sha256").update(bytes).digest("hex");
const childEnvironment = () => Object.fromEntries(["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
const metric = (summary, name) => summary.metrics?.[name]?.values?.count || 0;
const requestKey = value => `${value.kind}:${value.requestId ?? value.id}`;
const converter = async bytes => {
  let converterStartedAt;
  const sample = { inputBytes: bytes.length, outcome: "pending" };
  try {
    // Link each real converter invocation to the request whose source identity it contains.
    const parts = unzipSync(bytes);
    const xml = Object.entries(parts).filter(([name]) => /^word\/.*\.xml$/u.test(name)).map(([, value]) => strFromU8(value)).join("");
    const owners = [...pdfJobByOwnerIndex.entries()].filter(([ownerIndex]) => {
      const person = syntheticCivil(ownerIndex);
      return xml.includes(person.familyNameAr) || xml.includes(person.familyNameLatin);
    });
    sample.sourceIdentityMatches = owners.length;
    assert.equal(sample.sourceIdentityMatches, 1, "Filled source must identify exactly one synthetic employee");
    const job = pdfJobByOwnerIndex.get(owners[0][0]);
    sample.requestId = job.id;
    sample.kind = job.kind;
    sample.phase = job.loadPhase;
    converterStartedAt = performance.now();
    const pdf = await convertWordToPdf(bytes);
    sample.outcome = "success"; sample.outputBytes = pdf.length;
    return pdf;
  } catch (error) { sample.outcome = error.code || "CONVERSION_ERROR"; throw error; }
  finally {
    sample.elapsedMs = converterStartedAt === undefined ? 0 : Math.round((performance.now() - converterStartedAt) * 10) / 10;
    results.conversions.push(sample);
    const completed = results.conversions.filter(item => item.outcome === "success").length;
    if (sample.outcome === "success" && completed % 5 === 0) progress(`${completed} real PDF conversions succeeded`);
  }
};

async function runPhase(name, { duration, offset, count } = {}) {
  if (interrupted) throw new Error("LOAD_PHASE_INTERRUPTED");
  phase = name;
  const summaryFile = join(directory, `${name}.json`);
  const loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable();
  const begin = performance.now(), cpu = process.cpuUsage();
  let peakRss = process.memoryUsage().rss;
  const sampler = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 100);
  let output = "", outputTruncated = false, exitCode;
  try {
    exitCode = await new Promise((resolveExit, reject) => {
      const child = spawn(k6, ["run", "--quiet", "--no-color", "--log-format", "raw", "--config", join(directory, "k6-config.json"),
        join(root, "scripts", "load", "portal.k6.js")], {
        cwd: root, windowsHide: true, env: { ...childEnvironment(), K6_CONFIG: join(directory, "k6-config.json"),
          K6_NO_USAGE_REPORT: "true", K6_WEB_DASHBOARD: "false", NO_PROXY: "*",
          PORTAL_LOAD_FIXTURE: join(directory, "fixture.json"), LOAD_PHASE: name,
          K6_SUMMARY_PATH: summaryFile, LOAD_DURATION: `${duration || workload.browseDurationSeconds}s`,
          PDF_WAIT_TIMEOUT_SECONDS: String(workload.pdfWaitTimeoutSeconds),
          PDF_OFFSET: String(offset || 0), PDF_COUNT: String(count || 1) }, stdio: ["ignore", "pipe", "pipe"] });
      activeChild = child;
      const deadline = setTimeout(() => child.kill(), 9 * 60 * 1000);
      // Output is private and bounded. Never echo a request body, fixture or bearer cookie.
      const collect = data => {
        const chunk = data.toString(), remaining = 100000 - output.length;
        if (remaining > 0) output += chunk.slice(0, remaining);
        if (chunk.length > remaining) outputTruncated = true;
      };
      child.stdout.on("data", collect); child.stderr.on("data", collect);
      child.once("error", error => { clearTimeout(deadline); activeChild = null; reject(error); });
      child.once("exit", code => { clearTimeout(deadline); activeChild = null; resolveExit(code); });
    });
  } finally { clearInterval(sampler); loop.disable(); }
  const elapsed = performance.now() - begin;
  const used = process.cpuUsage(cpu);
  let summary = null;
  try { summary = JSON.parse(await readFile(summaryFile, "utf8")); } catch { /* Recorded as a failed measurement below. */ }
  await writeFile(join(directory, `${name}.log`), output, { mode: 0o600 });
  const sample = { name, exitCode, durationMs: Math.round(elapsed), summary, logOutputTruncated: outputTruncated,
    node: { peakRssMiB: Math.round(peakRss / 1048576 * 10) / 10,
      cpuCorePercent: Math.round((used.user + used.system) / elapsed) / 10,
      eventLoopP99Ms: Math.round(loop.percentile(99) / 1e5) / 10 } };
  results.phases.push(sample);
  progress(`${name} completed; exit ${exitCode}; ${summary ? "metrics collected" : "metrics unavailable"}`);
  if (!summary) throw new Error(`LOAD_PHASE_NO_SUMMARY:${name}`);
  const expectedPdfs = name === "pdf-single" ? count : name === "mixed" ? 3 : /^pdf-burst/u.test(name) ? Number(name.slice(9)) : 0;
  sample.coveragePassed = metric(summary, "dropped_iterations") === 0 && metric(summary, "iterations") > 0;
  if (expectedPdfs) {
    const expectedJobs = fixture.publicFixture.pdfJobs.slice(offset || 0, (offset || 0) + expectedPdfs);
    const parsedEvents = parsePdfJobEvents(output, expectedJobs);
    const acceptedJobs = parsedEvents.acceptedPdfJobs;
    const terminalJobs = parsedEvents.terminalPdfJobs;
    const exactRequests = rows => Array.isArray(rows) && rows.length === expectedJobs.length &&
      new Set(rows.map(requestKey)).size === expectedJobs.length &&
      expectedJobs.every(job => rows.some(row => row.requestId === job.id && row.kind === job.kind));
    const attempts = metric(summary, "pdf_attempts"), accepted = metric(summary, "pdf_accepted"),
      successes = metric(summary, "pdf_success");
    sample.acceptedPdfJobs = acceptedJobs;
    sample.terminalPdfJobs = terminalJobs;
    sample.pdfJobEventFailures = parsedEvents.failures;
    sample.pdfLatency = Object.fromEntries(["pdf_enqueue_duration", "pdf_wait_duration", "pdf_completion_wait_duration", "pdf_end_to_end_duration"]
      .map(key => [key, summary.metrics?.[key]?.values || null]));
    sample.coveragePassed &&= !outputTruncated && parsedEvents.valid && attempts === expectedPdfs && accepted === expectedPdfs && successes === expectedPdfs &&
      metric(summary, "pdf_admission_failure") === 0 && metric(summary, "pdf_failure") === 0 &&
      metric(summary, "pdf_wait_timeout") === 0 && metric(summary, "pdf_download_success") === expectedPdfs &&
      exactRequests(acceptedJobs) && exactRequests(terminalJobs) &&
      terminalJobs.every(job => job.status === "succeeded" && Number.isInteger(job.attempts) && job.attempts >= 1 && job.attempts <= 3);
    if (name !== "mixed") sample.coveragePassed &&= metric(summary, "iterations") === expectedPdfs;
  }
  if (name === "writes") sample.coveragePassed &&= metric(summary, "iterations") === 20 && metric(summary, "http_reqs") === 60;
  if (name === "writes" || name === "mixed") sample.coveragePassed &&= metric(summary, "writes_attempts") === 20 && metric(summary, "writes_completed") === 20;
}

async function inspectPdf(job, bytes) {
  const path = join(directory, `${job.kind}-${job.id}.pdf`);
  await writeFile(path, bytes, { mode: 0o600 });
  const civil = syntheticCivil(job.ownerIndex);
  const expected = job.language === "ar" ? [civil.firstNameAr, civil.familyNameAr] : [civil.firstNameLatin, civil.familyNameLatin];
  return new Promise((resolveInspect, reject) => {
    const child = spawn(python, [join(root, "scripts", "load", "inspect-pdf.py")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    child.stdout.on("data", data => { if (output.length < 2000) output += data.toString(); });
    child.once("error", reject);
    activeChild = child;
    const deadline = setTimeout(() => child.kill(), 15000);
    child.once("exit", code => {
      clearTimeout(deadline); activeChild = null;
      if (code !== 0) reject(new Error("PDF_INSPECTION_FAILED"));
      else { try { resolveInspect(JSON.parse(output)); } catch { reject(new Error("PDF_INSPECTION_INVALID")); } }
    });
    const forbidden = Array.from({ length: 35 }, (_, index) => index === job.ownerIndex ? null : syntheticCivil(index))
      .filter(Boolean).map(person => job.language === "ar" ? person.familyNameAr : person.familyNameLatin);
    child.stdin.end(JSON.stringify({ path, expected, forbidden }));
  });
}

async function pollQueuedPaperJob(accepted, request, deadline = Date.now() + workload.pdfWaitTimeoutSeconds * 1000) {
  let current = accepted;
  while (!["succeeded", "failed"].includes(current?.status) && Date.now() < deadline) {
    const response = await callFixture(fixture.publicFixture.baseUrl, fixture.publicFixture.actors.hr,
      "GET", `/api/paper-jobs/${encodeURIComponent(accepted.id)}`);
    if (!validPaperJobResponse(response.status, response.body, { id: accepted.id, requestId: request.id, kind: request.kind })) {
      return { job: current, failure: "invalid_status_response" };
    }
    current = response.body.job;
    if (!["succeeded", "failed"].includes(current.status)) await new Promise(resolve => setTimeout(resolve, 500));
  }
  return { job: current, ...(current && ["succeeded", "failed"].includes(current.status) ? {} : { failure: "wait_timeout" }) };
}

async function enqueuePaperJob(request, deadline = Date.now() + workload.pdfWaitTimeoutSeconds * 1000) {
  const path = `/api/${request.kind === "document" ? "document" : "leave"}-requests/${request.id}/issue`;
  const response = await callFixture(fixture.publicFixture.baseUrl, fixture.publicFixture.actors.hr, "POST", path,
    { paperData: request.paperData, ...(request.templateReviewRequired ? { templateReviewConfirmed: true } : {}) });
  if (!validPaperJobResponse(response.status, response.body,
      { requestId: request.id, kind: request.kind, admission: true })) return { response, failure: "admission_rejected" };
  return { response, ...(await pollQueuedPaperJob(response.body.job, request, deadline)) };
}

try {
  progress("Creating isolated synthetic fixture; normal portal is not used");
  fixture = await createLoadFixture(config, converter, { jobCount: workload.maxPdfJobs, progress });
  pdfJobByRequestId = new Map(fixture.publicFixture.pdfJobs.map(job => [requestKey(job), job]));
  pdfJobByOwnerIndex = new Map(fixture.publicFixture.pdfJobs.map(job => [job.ownerIndex, job]));
  await writeFile(join(directory, "fixture.json"), JSON.stringify(fixture.publicFixture), { mode: 0o600, flag: "wx" });
  await writeFile(join(directory, "k6-config.json"), "{}", { mode: 0o600, flag: "wx" });
  if (process.platform === "win32") {
    processSampler = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
      join(root, "scripts", "load", "sample-processes.ps1"), "-PortalId", String(process.pid),
      "-MySqlId", /^\d+$/u.test(process.env.LOAD_MYSQL_PID || "") ? process.env.LOAD_MYSQL_PID : "0",
      "-MySqlPort", String(config.port),
      "-StopFile", join(directory, "sampler.stop"), "-OutputFile", join(directory, "processes.json")],
    { windowsHide: true, stdio: "ignore" });
    processSampler.on("error", () => { processSampler = null; });
  }
  for (const users of [10, 25, 50, 100]) await runPhase(`browse${users}`);
  await runPhase("writes");
  await runPhase("pdf-single", { offset: 0, count: 15 });
  await runPhase("pdf-burst2", { offset: 15 });
  await runPhase("pdf-burst5", { offset: 17 });
  await runPhase("pdf-burst10", { offset: 22 });
  await runPhase("mixed", { offset: 32, duration: 30 });
  await runPhase("soak", { duration: workload.soakDurationSeconds });
  results.expectedPdfJobs = fixture.publicFixture.pdfJobs.map(({ id, kind }) => ({ id, kind }));
  results.initialAcceptedJobs = results.phases.flatMap(item => item.acceptedPdfJobs || []);
  const k6TerminalJobs = results.phases.flatMap(item => item.terminalPdfJobs || []);
  const acceptedStatusDeadline = Date.now() + workload.pdfWaitTimeoutSeconds * 1000;
  results.initialCompletedJobs = (await Promise.all(results.initialAcceptedJobs.map(async accepted => {
    const expected = pdfJobByRequestId.get(requestKey(accepted));
    const observed = k6TerminalJobs.find(job => job.id === accepted.id && job.requestId === accepted.requestId);
    if (observed && ["succeeded", "failed"].includes(observed.status)) return observed;
    if (!expected) { results.jobStatusPollFailures = (results.jobStatusPollFailures || 0) + 1; return null; }
    try {
      const polled = await pollQueuedPaperJob(accepted, expected, acceptedStatusDeadline);
      if (polled.job && ["succeeded", "failed"].includes(polled.job.status)) return polled.job;
    } catch { /* Counted as a missing terminal job in the report. */ }
    results.jobStatusPollFailures = (results.jobStatusPollFailures || 0) + 1;
    return null;
  }))).filter(Boolean);
  phase = "reconciliation";
  const { baseUrl, actors, pdfJobs } = fixture.publicFixture;
  const [[preRetry]] = await fixture.pool.query(`SELECT (SELECT COUNT(*) FROM documents) AS documents,
    (SELECT COUNT(*) FROM document_files) AS files,
    (SELECT COUNT(*) FROM workflow_actions WHERE action = 'ISSUED') AS issueEvents,
    (SELECT COUNT(*) FROM paper_notifications) AS notifications`);
  results.beforeRecoveryIntegrity = preRetry;
  async function jobEvidence(job) {
    const type = job.kind === "document" ? "DOCUMENT_REQUEST" : "LEAVE_REQUEST";
    const [[row]] = await fixture.pool.execute(`SELECT
      (SELECT COUNT(*) FROM workflow_actions WHERE entity_type = ? AND entity_id = ? AND action = 'ISSUED') AS workflows,
      (SELECT COUNT(*) FROM audit_logs WHERE entity_type = ? AND entity_id = ? AND action_type = 'GENERATE_DOCUMENT') AS audits,
      (SELECT COUNT(*) FROM paper_notifications WHERE entity_type = ? AND entity_id = ?) AS notifications,
      (SELECT COUNT(*) FROM paper_notifications WHERE entity_type = ? AND entity_id = ? AND employee_id = ?) AS ownerNotifications`,
    [type, job.id, type, job.id, type, job.id, type, job.id, actors.employees[job.ownerIndex].employeeId]);
    const files = job.kind === "document" ?
      await fixture.pool.execute(`SELECT COUNT(*) AS count FROM document_requests r
        JOIN documents d ON d.document_id = r.issued_document_id JOIN document_files f ON f.document_id = d.document_id
        WHERE r.document_request_id = ?`, [job.id]) :
      await fixture.pool.execute(`SELECT COUNT(*) AS count FROM leave_request_documents l
        JOIN document_files f ON f.document_id = l.document_id WHERE l.leave_request_id = ?`, [job.id]);
    return { requestId: job.id, kind: job.kind, files: Number(files[0][0].count), issueEvents: Number(row.workflows),
      issueAudits: Number(row.audits), notifications: Number(row.notifications), ownerNotifications: Number(row.ownerNotifications) };
  }
  results.jobEvidence = [];
  results.recoveryNeeded = 0;
  const recoveryDeadline = Date.now() + workload.pdfWaitTimeoutSeconds * 1000;
  // Reconcile every real PDF and scan it; any recovery keeps the load phase marked as failed.
  for (const job of pdfJobs) {
    const path = `/api/${job.kind === "document" ? "document" : "leave"}-requests/${job.id}`;
    try {
      let current = await callFixture(baseUrl, actors.hr, "GET", path);
      assert.equal(current.status, 200);
      let issued = job.kind === "document" ? current.body.request.status === "issued" : current.body.request.documentAvailable;
      const before = await jobEvidence(job);
      results.jobEvidence.push(before);
      assert.ok(["files", "issueEvents", "issueAudits", "notifications", "ownerNotifications"]
        .every(key => before[key] === (issued ? 1 : 0)),
        "Issuance evidence must match this request before any recovery");
      if (!issued) {
        results.recoveryNeeded++;
        if (Date.now() >= recoveryDeadline) throw new Error("PDF_RECOVERY_DEADLINE");
        const started = performance.now();
        const recovered = await enqueuePaperJob(job, recoveryDeadline);
        results.reconciliation.push({ requestId: job.id, kind: job.kind, templateKey: job.templateKey,
          accepted: !!recovered.response?.body?.job, status: recovered.response?.status,
          terminalStatus: recovered.job?.status || null, failure: recovered.failure || null,
          elapsedMs: Math.round(performance.now() - started) });
        assert.equal(recovered.failure, undefined, "Recovery queue job must reach a terminal state");
        assert.equal(recovered.job.status, "succeeded", "Recovery queue job must succeed before inspecting the PDF");
        current = await callFixture(baseUrl, actors.hr, "GET", path);
        issued = job.kind === "document" ? current.body.request.status === "issued" : current.body.request.documentAvailable;
        assert.equal(issued, true);
      }
      const after = await jobEvidence(job);
      const evidenceIndex = results.jobEvidence.findIndex(row => requestKey(row) === requestKey(job));
      if (evidenceIndex >= 0) results.jobEvidence[evidenceIndex] = after;
      else results.jobEvidence.push(after);
      assert.ok(["files", "issueEvents", "issueAudits", "notifications", "ownerNotifications"]
        .every(key => after[key] === 1),
        "Exactly one request-specific file, issuance event, audit and owner notification required");
      const owner = actors.employees[job.ownerIndex];
      const downloaded = await callFixture(baseUrl, owner, "GET", `${path}/download`);
      assert.equal(downloaded.status, 200, "Issued paper owner download failed");
      assert.ok(downloaded.bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) && downloaded.bytes.length > 1024);
      const other = actors.employees[(job.ownerIndex + 1) % actors.employees.length];
      assert.equal((await callFixture(baseUrl, other, "GET", `${path}/download`)).status, 404);
      const stored = job.kind === "document" ?
        await fixture.pool.execute(`SELECT f.sha256, f.protected_content, d.employee_id FROM document_requests r
          JOIN documents d ON d.document_id = r.issued_document_id JOIN document_files f ON f.document_id = d.document_id
          WHERE r.document_request_id = ?`, [job.id]) :
        await fixture.pool.execute(`SELECT f.sha256, f.protected_content, d.employee_id FROM leave_request_documents l
          JOIN documents d ON d.document_id = l.document_id JOIN document_files f ON f.document_id = d.document_id
          WHERE l.leave_request_id = ?`, [job.id]);
      assert.equal(stored[0].length, 1, "Exactly one stored file must exist per issued request");
      const row = stored[0][0];
      assert.equal(row.employee_id, owner.employeeId);
      assert.equal(Number(row.protected_content), 1);
      assert.equal(row.sha256.toString("hex"), bytesDigest(downloaded.bytes));
      const [auditRows] = await fixture.pool.execute(`SELECT user_id, new_values FROM audit_logs
        WHERE entity_type = ? AND entity_id = ? AND action_type = 'GENERATE_DOCUMENT'`,
      [job.kind === "document" ? "DOCUMENT_REQUEST" : "LEAVE_REQUEST", job.id]);
      const auditData = typeof auditRows[0].new_values === "string" ? JSON.parse(auditRows[0].new_values) : auditRows[0].new_values;
      assert.equal(auditRows[0].user_id, actors.hr.userId);
      assert.equal(auditData.sha256, bytesDigest(downloaded.bytes));
      const inspection = await inspectPdf(job, downloaded.bytes);
      results.inspections.push({ requestId: job.id, kind: job.kind, templateKey: job.templateKey, language: job.language,
        bytes: downloaded.bytes.length, ownerVerified: true, crossEmployeeDenied: true,
        encryptedStorage: true, storedChecksumMatches: true, ...inspection });
    } catch (error) {
      results.reconciliationFailures = (results.reconciliationFailures || 0) + 1;
      results.reconciliation.push({ requestId: job.id, kind: job.kind, templateKey: job.templateKey,
        failure: error.code || error.name });
    }
  }
  const [[counts]] = await fixture.pool.query(`SELECT
    (SELECT COUNT(*) FROM documents) AS documents, (SELECT COUNT(*) FROM document_files) AS files,
    (SELECT COUNT(*) FROM workflow_actions WHERE action = 'ISSUED') AS issueEvents,
    (SELECT COUNT(*) FROM audit_logs WHERE action_type = 'GENERATE_DOCUMENT') AS issueAudits,
    (SELECT COUNT(*) FROM paper_notifications) AS notifications,
    (SELECT COUNT(*) FROM audit_logs) AS audits, (SELECT COUNT(*) FROM audit_export_outbox) AS evidence`);
  results.integrity = { ...counts, issuedRequests: Number(counts.documents), files: Number(counts.files),
    issueEvents: Number(counts.issueEvents), issueAudits: Number(counts.issueAudits),
    notifications: Number(counts.notifications), audits: Number(counts.audits), auditEvidence: Number(counts.evidence) };
  const downloadJob = pdfJobs[0], latencies = [];
  const downloadPath = `/api/${downloadJob.kind === "document" ? "document" : "leave"}-requests/${downloadJob.id}/download`;
  phase = "downloads";
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let i = 0; i < 10; i++) {
      const begin = performance.now();
      const response = await callFixture(baseUrl, actors.employees[downloadJob.ownerIndex], "GET", downloadPath);
      assert.equal(response.status, 200);
      latencies.push(performance.now() - begin);
    }
  }));
  results.existingDownload = { concurrency: 10, ...summarizeSamples(latencies) };
  const [[finalEvidence]] = await fixture.pool.query(`SELECT (SELECT COUNT(*) FROM audit_logs) AS audits,
    (SELECT COUNT(*) FROM audit_export_outbox) AS evidence`);
  assert.equal(finalEvidence.audits, finalEvidence.evidence);
  Object.assign(results.integrity, finalEvidence);
  results.integrity.audits = Number(finalEvidence.audits);
  results.integrity.auditEvidence = Number(finalEvidence.evidence);
  const health = await fetch(`${baseUrl}/health/ready`, { redirect: "error", signal: AbortSignal.timeout(10000) });
  results.recoveryReadiness = health.status;
  assert.equal(health.status, 200);
  const completed = results.conversions.filter(row => row.outcome === "success");
  results.conversionTimes = summarizeSamples(completed.map(row => row.elapsedMs));
  results.converterRetryAttempts = results.conversions.filter(row => row.outcome !== "success").length;
  results.converterGenerationByRequest = pdfJobs.map(job => ({ requestId: job.id, kind: job.kind, phase: job.loadPhase,
    elapsedMs: summarizeSamples(results.conversions.filter(row => requestKey(row) === requestKey(job) && row.outcome === "success")
      .map(row => row.elapsedMs)) }));
  results.successfulInspections = results.inspections.length;
  results.identityExtractionFailures = Math.max(0, 35 - results.inspections.length) + results.inspections.filter(item =>
    !item.hasText || item.otherEmployeeIdentityFound || item.identityFieldsFound?.some(found => !found)).length;
  results.executionCompleted = true;
} catch (error) {
  results.complete = false;
  results.failureCode = error.code || (String(error.message).startsWith("LOAD_PHASE_") ? error.message : error.name);
  results.failureStage = phase;
  if (error.code === "ERR_ASSERTION") results.failureCheck = String(error.message).split("\n")[0];
  console.error(JSON.stringify({ event: "load_run_failed", code: results.failureCode }));
  process.exitCode = 1;
} finally {
  results.finishedAt = new Date().toISOString();
  results.thresholdFailures = results.phases.filter(item => item.exitCode !== 0 || !item.coveragePassed).map(item => item.name);
  results.converterRetryAttempts = results.conversions.filter(item => item.outcome !== "success").length;
  results.converterFailures = (results.initialCompletedJobs || []).filter(item => item.status !== "succeeded").length;
  results.pdfLoadAccountingFailures = pdfLoadAccounting({ expectedJobs: results.expectedPdfJobs || [],
    acceptedJobs: results.initialAcceptedJobs || [], completedJobs: results.initialCompletedJobs || [],
    conversions: results.conversions, jobEvidence: results.jobEvidence || [], integrity: results.integrity });
  if (results.thresholdFailures.length || results.converterFailures || results.recoveryNeeded !== 0 ||
      results.reconciliationFailures || results.jobStatusPollFailures || results.successfulInspections !== 35 ||
      results.identityExtractionFailures || results.pdfLoadAccountingFailures.length) process.exitCode = 1;
  try {
    try {
      if (processSampler) {
        await writeFile(join(directory, "sampler.stop"), "stop", { mode: 0o600 });
        await new Promise(resolveSampler => {
          const deadline = setTimeout(() => { processSampler?.kill(); resolveSampler(); }, 5000);
          processSampler.once("exit", () => { clearTimeout(deadline); resolveSampler(); });
          if (processSampler.exitCode !== null) { clearTimeout(deadline); resolveSampler(); }
        });
        try { results.processResources = JSON.parse((await readFile(join(directory, "processes.json"), "utf8")).replace(/^\uFEFF/u, "")); }
        catch { results.processResourceSamplingUnavailable = true; }
      }
    } finally {
      await fixture?.dispose();
      results.fixtureDisposed = true;
    }
  } finally {
    const childPath = relative(resolve(tmpdir()), resolve(directory));
    assert.ok(childPath.startsWith("drh-real-load-") && !isAbsolute(childPath) && childPath !== ".." && !childPath.startsWith(`..${sep}`));
    await rm(directory, { recursive: true, force: false, maxRetries: 3, retryDelay: 100 });
    results.privateFilesRemoved = true;
    results.complete = results.executionCompleted === true && process.exitCode !== 1 && results.fixtureDisposed && results.privateFilesRemoved;
    await writeFile(target, `${JSON.stringify(results, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    saved = true;
  }
  progress(`Isolated run finished; report saved: ${saved}; complete: ${results.complete}`);
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
}
