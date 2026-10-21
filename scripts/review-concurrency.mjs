// Review harness: synthetic data only, in an owned disposable MySQL schema.
// Never loads .env, never connects to the running portal, never invokes Word.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import mysql from "mysql2/promise";
import { migrate } from "../server/db/migrate.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { createPortalServer } from "../server/server.mjs";
import { databaseConfig, openDatabase } from "../server/db/mysql.mjs";
import { saveSession } from "../server/db/sessions.mjs";
import { hashSessionToken, newToken } from "../server/lib/crypto.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { waitForPaperJob } from "../tests/support/paper-jobs.mjs";

const port = Number(process.env.TEST_DB_PORT);
assert.ok(process.env.TEST_DB_USER && process.env.TEST_DB_PASSWORD !== undefined &&
  process.env.TEST_DB_HOST === "127.0.0.1" && Number.isInteger(port) && port > 1024 && port !== 3306,
"Use TEST_DB_* credentials for a disposable loopback MySQL instance on a nondefault port");
const config = { host: "127.0.0.1", port, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const schema = `spe_drh_review_${randomBytes(12).toString("hex")}`;
assert.match(schema, /^spe_drh_review_[a-f0-9]{24}$/u);
let admin, pool, server, base;
let releaseConversion;
let conversionStarted;
const started = new Promise(resolve => { conversionStarted = resolve; });
const conversionGate = new Promise(resolve => { releaseConversion = resolve; });
const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
const results = { runtime: process.version, users: 100, poolConnections: 10,
  caveats: "Local synthetic workload; pre-created authenticated sessions; no real Word conversion or production capacity claim", phases: [] };

async function session(userId) {
  const token = newToken();
  const csrfToken = newToken();
  await saveSession(pool, hashSessionToken(token), userId, csrfToken, Date.now() + 3600000);
  return { cookie: `portal_session=${token}`, csrfToken, userId };
}
async function call(actor, path, data, operationKey) {
  const response = await fetch(`${base}${path}`, { method: data ? "POST" : "GET",
    headers: { Cookie: actor.cookie, ...(data ? { Origin: base, "Content-Type": "application/json",
      "X-CSRF-Token": actor.csrfToken, ...(operationKey ? { "Idempotency-Key": operationKey } : {}) } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(20000) });
  return { status: response.status, body: await response.json() };
}
const round = value => Math.round(value * 10) / 10;
try {
  admin = await mysql.createConnection(config);
  await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  pool = await openDatabase(databaseConfig({ DB_HOST: config.host, DB_PORT: String(port), DB_USER: config.user,
    DB_PASSWORD: config.password, DB_NAME: schema }));
  await migrate(pool);
  await seedDevelopment(pool);
  const [[hrRow]] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
  const [[original]] = await pool.execute("SELECT password_hash FROM users WHERE username = 'employee@example.com'");
  const [[role]] = await pool.execute("SELECT role_id FROM roles WHERE role_name = 'employee'");
  const actors = [];
  for (let index = 0; index < 100; index++) {
    const [employee] = await pool.execute(`INSERT INTO employees (employee_number, first_name, last_name, date_of_birth)
      VALUES (?, 'Synthetic', 'Review', '1990-01-01')`, [`REVIEW-${index}`]);
    const [user] = await pool.execute("INSERT INTO users (username, password_hash, employee_id) VALUES (?, ?, ?)",
      [`review-${index}@example.test`, original.password_hash, employee.insertId]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [user.insertId, role.role_id]);
    actors.push({ ...await session(user.insertId), employeeId: employee.insertId });
  }
  const hr = await session(hrRow.user_id);
  server = await createPortalServer({ database: pool, seedDemo: false, personnelProtection: protection,
    logger() {}, paperConverter: async () => { conversionStarted(); await conversionGate; return Buffer.from("%PDF-1.4\nSYNTHETIC REVIEW ONLY\n%%EOF"); } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const concurrency of [10, 50, 100]) {
    const total = 400;
    let next = 0;
    const latencies = [], statuses = {};
    const before = performance.now();
    const loop = monitorEventLoopDelay({ resolution: 10 }); loop.enable();
    let peakRss = process.memoryUsage().rss;
    const sampler = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 10);
    await Promise.all(Array.from({ length: concurrency }, async () => {
      for (;;) {
        const index = next++; if (index >= total) break;
        const begin = performance.now();
        const kind = index % 4;
        try {
          const response = await call(kind === 3 ? hr : actors[index % actors.length], kind === 0 ? "/api/employee/profile" :
            kind === 1 ? "/api/document-requests" : kind === 2 ? "/api/notifications" : "/api/hr/employees?page=1");
          statuses[response.status] = (statuses[response.status] || 0) + 1;
        } catch { statuses.networkError = (statuses.networkError || 0) + 1; }
        latencies.push(performance.now() - begin);
      }
    }));
    clearInterval(sampler); loop.disable();
    latencies.sort((a, b) => a - b);
    const elapsed = performance.now() - before;
    const result = { concurrency, requests: total, statuses, elapsedMs: round(elapsed), requestsPerSecond: round(total / elapsed * 1000),
      p50Ms: round(latencies[Math.ceil(total * .5) - 1]), p95Ms: round(latencies[Math.ceil(total * .95) - 1]),
      p99Ms: round(latencies[Math.ceil(total * .99) - 1]), peakRssMiB: round(peakRss / 1048576), eventLoopP99Ms: round(loop.percentile(99) / 1e6) };
    results.phases.push(result); console.log(JSON.stringify(result));
    assert.deepEqual(statuses, { 200: total }, "read workload must complete without hidden failures");
  }
  // Hold only this disposable pool's leases. Verify bounded overload and recovery
  // instead of assuming socket timeouts cancel queued database work.
  const held = await Promise.all(Array.from({ length: 10 }, () => pool.getConnection()));
  let overload;
  try {
    overload = Promise.all(Array.from({ length: 180 }, (_, index) => call(actors[index % actors.length], "/api/employee/profile")));
    await new Promise(resolveDelay => setTimeout(resolveDelay, 500));
  } finally { for (const lease of held) lease.release(); }
  const overloaded = await overload;
  results.overload = { requests: overloaded.length, statuses: overloaded.reduce((counts, row) =>
    ({ ...counts, [row.status]: (counts[row.status] || 0) + 1 }), {}), pool: pool.metrics() };
  assert.ok(results.overload.statuses[503] > 0, "overload receives controlled retry responses");
  assert.ok(overloaded.every(row => [200, 503].includes(row.status)));
  assert.equal((await call(actors[0], "/api/employee/profile")).status, 200, "service recovers after releasing contention");
  assert.equal(pool.metrics().active, 0);
  const submissions = await Promise.all(actors.map(actor => call(actor, "/api/document-requests", { typeId: "workVisaAttestation", details: {} })));
  results.concurrentSubmissions = { requests: submissions.length, statuses: submissions.reduce((counts, row) =>
    ({ ...counts, [row.status]: (counts[row.status] || 0) + 1 }), {}) };
  assert.deepEqual(results.concurrentSubmissions.statuses, { 201: 100 });
  const firstId = submissions[0].body.request.id;
  results.crossEmployee = await call(actors[1], `/api/document-requests/${firstId}`);
  const operationKey = randomUUID();
  const repeated = await Promise.all([1, 2].map(() => call(actors[0], "/api/document-requests", { typeId: "workVisaAttestation", details: {} }, operationKey)));
  results.duplicateRetry = { statuses: repeated.map(row => row.status), distinctRequests: new Set(repeated.map(row => row.body.request?.id)).size };
  assert.deepEqual([...results.duplicateRetry.statuses].sort(), [200, 201]);
  assert.equal(results.duplicateRetry.distinctRequests, 1);
  await call(hr, `/api/document-requests/${firstId}/take`, {});
  await call(hr, `/api/document-requests/${firstId}/approve`, {});
  const issuance = call(hr, `/api/document-requests/${firstId}/issue`, { paperData: { rank: "Ingenieur", employmentStart: "2015-01-01" } });
  await Promise.race([started, new Promise((_, reject) => setTimeout(() => reject(new Error("Fixture conversion never started")), 10000).unref())]);
  let finished = false;
  const blockedBegin = performance.now();
  const blockedSubmission = call(actors[1], "/api/document-requests", { typeId: "workVisaAttestation", details: {} }).then(value => { finished = true; return value; });
  const unrelatedRead = await call(actors[2], "/api/employee/profile");
  await new Promise(resolve => setTimeout(resolve, 1500));
  results.conversionLock = { submissionFinishedWhileConversionPaused: finished, unrelatedReadStatus: unrelatedRead.status };
  releaseConversion();
  const queuedIssue = await issuance;
  results.conversionLock.issueStatus = queuedIssue.status;
  assert.equal(queuedIssue.status, 202);
  const issuedJob = await waitForPaperJob(() => call(hr, `/api/paper-jobs/${queuedIssue.body.job.id}`));
  results.conversionLock.jobStatus = issuedJob.status;
  results.conversionLock.submissionStatus = (await blockedSubmission).status;
  results.conversionLock.submissionMs = round(performance.now() - blockedBegin);
  assert.equal(results.conversionLock.submissionFinishedWhileConversionPaused, true);
  assert.equal(results.conversionLock.jobStatus, "succeeded");
  const [[totals]] = await pool.query(`SELECT (SELECT COUNT(*) FROM document_requests) AS requests,
    (SELECT COUNT(*) FROM workflow_actions WHERE entity_type = 'DOCUMENT_REQUEST' AND action = 'SUBMITTED') AS submissions,
    (SELECT COUNT(*) FROM audit_logs WHERE entity_type = 'DOCUMENT_REQUEST' AND action_type = 'CREATE') AS submissionAudits,
    (SELECT COUNT(*) FROM audit_logs WHERE action_type = 'READ') AS readAudits`);
  results.integrity = totals;
  assert.equal(totals.requests, totals.submissions); assert.equal(totals.requests, totals.submissionAudits);
  assert.equal(results.crossEmployee.status, 404);
  const leave = await call(actors[4], "/api/leave-requests", { typeId: "ministryBirth",
    startDate: "2090-01-01", endDate: "2090-01-03", details: {} });
  assert.equal(leave.status, 201, JSON.stringify(leave));
  const leaveApproval = await call(hr, `/api/leave-requests/${leave.body.request.id}/approve`, {});
  assert.equal(leaveApproval.status, 200, JSON.stringify(leaveApproval));
  assert.equal(leaveApproval.body.request.days, 3);
  results.fixedDurationLeave = { submissionStatus: leave.status, approvalStatus: leaveApproval.status,
    approvedDays: leaveApproval.body.request?.days, sourceTemplateDays: 3 };
  const [[beforeDenial]] = await pool.query("SELECT COUNT(*) AS total FROM audit_logs");
  const denied = await call(actors[0], "/api/hr/employees");
  const [[afterDenial]] = await pool.query("SELECT COUNT(*) AS total FROM audit_logs");
  results.authorizationDenial = { status: denied.status, newAuditEntries: afterDenial.total - beforeDenial.total };
  const [[denialAudit]] = await pool.query(`SELECT action_type, entity_type, action_status, new_values FROM audit_logs
    WHERE entity_type = 'SECURITY_EVENT' AND action_type = 'OTHER' AND action_status = 'FAILED'
    ORDER BY audit_id DESC LIMIT 1`);
  assert.equal(denied.status, 403);
  assert.equal(Number(afterDenial.total - beforeDenial.total), 1);
  assert.equal(denialAudit?.entity_type, "SECURITY_EVENT");
  results.authorizationDenial.audit = denialAudit;
  const loginStart = performance.now();
  let loginPeakRss = process.memoryUsage().rss;
  const loginSampler = setInterval(() => { loginPeakRss = Math.max(loginPeakRss, process.memoryUsage().rss); }, 10);
  try {
    const attempts = await Promise.all(Array.from({ length: 24 }, (_, index) => {
      const csrfToken = newToken();
      return call({ cookie: `portal_csrf=${csrfToken}`, csrfToken }, "/api/auth/login",
        { username: `review-${index}@example.test`, password: "employee" });
    }));
    results.loginBurst = { attempts: attempts.length, elapsedMs: round(performance.now() - loginStart),
      statuses: attempts.reduce((counts, row) => ({ ...counts, [row.status]: (counts[row.status] || 0) + 1 }), {}),
      peakRssMiB: round(loginPeakRss / 1048576) };
  } finally { clearInterval(loginSampler); }
  assert.ok(Object.keys(results.loginBurst.statuses).every(status => ["200", "503"].includes(status)));
  const [[evidence]] = await pool.query(`SELECT (SELECT COUNT(*) FROM audit_logs) AS audits,
    (SELECT COUNT(*) FROM audit_export_outbox) AS exportEvents`);
  assert.equal(evidence.audits, evidence.exportEvents, "every committed audit has an export event");
  results.auditEvidence = evidence;
  const ready = await fetch(`${base}/health/ready`);
  assert.equal(ready.status, 200);
  results.recoveryReadiness = ready.status;
  if (process.env.LOAD_REPORT) {
    const target = resolve(process.env.LOAD_REPORT);
    assert.ok(/security-load-results\.json$/u.test(target), "report path must explicitly name security-load-results.json");
    await writeFile(target, `${JSON.stringify(results, null, 2)}\n`, { flag: "wx" });
  }
  console.log('REVIEW_RESULTS=' + JSON.stringify(results));
} finally {
  releaseConversion();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (pool) await pool.end();
  if (admin) {
    if (/^spe_drh_review_[a-f0-9]{24}$/u.test(schema)) await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``);
    await admin.end();
  }
}
