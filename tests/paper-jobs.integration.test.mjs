import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { createAuthFeature } from "../server/features/auth.mjs";
import { createDocumentFeature } from "../server/features/documents.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { openDatabase } from "../server/db/mysql.mjs";
import { createPaperJobQueue } from "../server/db/paper-jobs.mjs";
import { templateDigest } from "../server/lib/admin-document-template.mjs";
import { saveSession } from "../server/db/sessions.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { hashSessionToken, newToken } from "../server/lib/crypto.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = ["host", "port", "user", "password"].filter(key => process.env[`TEST_DB_${key.toUpperCase()}`] === undefined);

function postIssue(feature, id, token, csrfToken) {
  const pathname = `/api/document-requests/${id}/issue`;
  const request = { method: "POST", url: pathname,
    headers: { host: "localhost:3000", origin: "http://localhost:3000", cookie: `portal_session=${token}`,
      "content-type": "application/json", "x-csrf-token": csrfToken },
    socket: { remoteAddress: "127.0.0.1" }, async *[Symbol.asyncIterator]() { yield Buffer.from("{}"); } };
  const response = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
  return feature.handle(request, response, pathname).then(() => response);
}

async function waitForJob(pool, id, expected) {
  const deadline = Date.now() + 8000;
  let last;
  while (Date.now() < deadline) {
    const [[row]] = await pool.execute("SELECT status, attempts, last_error_code FROM paper_jobs WHERE job_id = ?", [id]);
    last = row;
    if (row?.status === expected) return row;
    if (expected === "succeeded" && row?.status === "failed") throw new Error(`Paper job ${id} failed: ${row.last_error_code}`);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Paper job ${id} did not reach ${expected}; last status=${last?.status}, attempts=${last?.attempts}, error=${last?.last_error_code}`);
}

async function insertRequest(pool, employeeId, userId, typeId) {
  const [created] = await pool.execute(`INSERT INTO document_requests
    (employee_id, requested_by_user_id, document_type, status, handled_by_user_id)
    VALUES (?, ?, ?, 'APPROVED', ?)`, [employeeId, userId, typeId, userId]);
  await pool.execute(`UPDATE document_requests r JOIN document_catalog_types c ON c.type_id = r.document_type
    SET r.template_revision_id = c.active_template_revision_id WHERE r.document_request_id = ?`, [created.insertId]);
  return Number(created.insertId);
}

test("durable paper queue serializes capacity, recovers expired work, and fences exhausted attempts", {
  skip: missing.length ? "Set explicit TEST_DB_HOST, TEST_DB_PORT, TEST_DB_USER and TEST_DB_PASSWORD for disposable MySQL" : false
}, async () => {
  assert.equal(config.host, "127.0.0.1");
  assert.ok(Number.isInteger(config.port) && config.port > 1024 && config.port !== 3306,
    "Queue tests must use an isolated loopback MySQL instance");
  const schemaName = `spe_test_paper_jobs_${randomUUID().replaceAll("-", "")}`;
  const admin = await mysql.createConnection(config);
  let pool;
  const queues = [];
  let auth;
  try {
    await admin.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = await openDatabase({ ...config, database: schemaName, connectionLimit: 8 });
    await migrate(pool);
    await seedDevelopment(pool);
    const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
    const [[employee]] = await pool.execute("SELECT e.employee_id, u.user_id FROM employees e JOIN users u ON u.employee_id = e.employee_id WHERE e.employee_number = 'EMP-00128'");
    const [[hr]] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
    const [[employeeData]] = await pool.execute("SELECT employee_id, user_id FROM employees JOIN users USING (employee_id) WHERE employee_number = 'EMP-00128'");
    const typeId = `paper-job-${randomUUID()}`;
    await pool.execute(`INSERT INTO document_catalog_types (type_id, kind, name_fr, name_en, name_ar)
      VALUES (?, 'autre', 'Document test', 'Test document', 'ÙˆØ«ÙŠÙ‚Ø© Ø§Ø®ØªØ¨Ø§Ø±')`, [typeId]);
    const requestIds = [];
    for (let index = 0; index < 3; index += 1) {
      requestIds.push(await insertRequest(pool, employee.employee_id, employee.user_id, typeId));
    }

    const customTypeId = `paper-job-custom-${randomUUID()}`;
    await pool.execute(`INSERT INTO document_catalog_types
      (type_id, kind, name_fr, name_en, name_ar, active) VALUES (?, 'autre', 'Document personnalisé', 'Custom document', 'وثيقة مخصصة', TRUE)`, [customTypeId]);
    const customTemplate = { language: "en", title: "Synthetic certificate", body: "{{employeeNumber}}" };
    const [revision] = await pool.execute(`INSERT INTO document_template_revisions
      (type_id, version, language, title, body, content_sha256, correction_reason, created_by_user_id)
      VALUES (?, 1, ?, ?, ?, ?, 'Synthetic integration fixture', ?)`,
    [customTypeId, customTemplate.language, customTemplate.title, customTemplate.body, templateDigest(customTemplate), hr.user_id]);
    await pool.execute("UPDATE document_catalog_types SET active_template_revision_id = ? WHERE type_id = ?", [revision.insertId, customTypeId]);
    const [customCreated] = await pool.execute(`INSERT INTO document_requests
      (employee_id, requested_by_user_id, document_type, status, handled_by_user_id, template_revision_id)
      VALUES (?, ?, ?, 'APPROVED', ?, ?)`, [employee.employee_id, employee.user_id, customTypeId, hr.user_id, revision.insertId]);
    const customRequestId = Number(customCreated.insertId);

    const sessionToken = newToken();
    const csrfToken = newToken();
    await saveSession(pool, hashSessionToken(sessionToken), hr.user_id, csrfToken, Date.now() + 60 * 60 * 1000);
    const secondSessionToken = newToken();
    const secondCsrfToken = newToken();
    await saveSession(pool, hashSessionToken(secondSessionToken), hr.user_id, secondCsrfToken, Date.now() + 60 * 60 * 1000);
    auth = await createAuthFeature({ logger: () => {}, db: pool });
    let conversions = 0;
    const syntheticConverter = async docx => {
      conversions += 1;
      assert.ok(docx.length > 0);
      return Buffer.from("%PDF-1.4\nsynthetic converter output\n");
    };
    const queue = createPaperJobQueue(pool, { protection,
      paperConverter: syntheticConverter,
      env: { PAPER_JOB_QUEUE_LIMIT: "1" }, pollMs: 30, leaseMs: 1000 });
    queues.push(queue);
    const feature = createDocumentFeature(auth, pool, protection, undefined, queue);

    const competing = await Promise.all([
      postIssue(feature, requestIds[0], sessionToken, csrfToken),
      postIssue(feature, requestIds[1], secondSessionToken, secondCsrfToken)
    ]);
    assert.deepEqual(competing.map(item => item.status).sort(), [202, 503]);
    assert.equal(await pool.execute("SELECT job_id FROM paper_jobs WHERE status IN ('queued', 'running', 'retrying')").then(([rows]) => rows.length), 1);
    const accepted = competing.find(item => item.status === 202);
    const activeJobId = Number(accepted.body.job.id);
    const duplicate = await postIssue(feature, accepted.body.job.requestId, sessionToken, csrfToken);
    assert.equal(duplicate.status, 202);
    assert.equal(duplicate.body.job.id, accepted.body.job.id);

    await pool.execute(`UPDATE paper_jobs SET status = 'running', attempts = 1, worker_token = ?,
      lease_until = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE job_id = ?`, [randomUUID(), activeJobId]);
    // Separate queue instances share the portal DB and compete for the same
    // converter-wide advisory lock. Only one may recover/issue the expired job.
    const secondWorker = createPaperJobQueue(pool, { protection, paperConverter: syntheticConverter,
      env: { PAPER_JOB_QUEUE_LIMIT: "1" }, pollMs: 30, leaseMs: 1000 });
    queues.push(secondWorker);
    queue.start();
    secondWorker.start();
    const recovered = await waitForJob(pool, activeJobId, "succeeded");
    assert.equal(recovered.attempts, 2, "expired worker lease is recovered as the next bounded invocation");
    const [[issued]] = await pool.execute("SELECT status FROM document_requests WHERE document_request_id = ?", [accepted.body.job.requestId]);
    assert.equal(issued.status, "ISSUED");
    assert.equal((await pool.execute(`SELECT f.document_id FROM document_files f JOIN documents d ON d.document_id = f.document_id
      WHERE d.reference_number = ?`, [`DEM-${String(accepted.body.job.requestId).padStart(6, "0")}`]))[0].length, 1);

    // A database failure while finalizing the queue row rolls the document,
    // workflow and notification back with it; no partial issuance is visible.
    await Promise.all([queue.stop(), secondWorker.stop()]);
    const atomicity = await postIssue(feature, requestIds[2], sessionToken, csrfToken);
    assert.equal(atomicity.status, 202);
    const atomicityJobId = Number(atomicity.body.job.id);
    await pool.query(`CREATE TRIGGER fail_paper_job_success BEFORE UPDATE ON paper_jobs
      FOR EACH ROW BEGIN
        IF OLD.job_id = ${atomicityJobId} AND NEW.status = 'succeeded' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic commit fence failure';
        END IF;
      END`);
    // Pause this job after the previously recovered job completes. Inserting
    // it as an expired running lease drives the same restart recovery path.
    await pool.execute(`UPDATE paper_jobs SET status = 'running', attempts = 1, worker_token = ?,
      lease_until = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE job_id = ?`, [randomUUID(), atomicityJobId]);
    queue.start();
    secondWorker.start();
    const failedAtomicity = await waitForJob(pool, atomicityJobId, "failed");
    assert.equal(failedAtomicity.attempts, 2);
    const [[unissued]] = await pool.execute("SELECT status, issued_document_id FROM document_requests WHERE document_request_id = ?", [requestIds[2]]);
    assert.equal(unissued.status, "APPROVED");
    assert.equal(unissued.issued_document_id, null);
    const [[artifacts]] = await pool.execute(`SELECT
      (SELECT COUNT(*) FROM documents WHERE reference_number = ?) AS documents,
      (SELECT COUNT(*) FROM workflow_actions WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ? AND action = 'ISSUED') AS workflows,
      (SELECT COUNT(*) FROM paper_notifications WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?) AS notifications,
      (SELECT COUNT(*) FROM audit_logs WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ? AND action_type = 'GENERATE_DOCUMENT') AS issuance_audits`,
    [`DEM-${String(requestIds[2]).padStart(6, "0")}`, requestIds[2], requestIds[2], requestIds[2]]);
    assert.deepEqual(Object.values(artifacts).map(Number), [0, 0, 0, 0]);
    await pool.query("DROP TRIGGER fail_paper_job_success");

    // A custom text template reaches the actual DOCX conversion boundary. An
    // omitted review flag remains omitted and the captured template is issued.
    const custom = await postIssue(feature, customRequestId, sessionToken, csrfToken);
    assert.equal(custom.status, 202);
    const customDone = await waitForJob(pool, Number(custom.body.job.id), "succeeded");
    assert.equal(customDone.attempts, 1);
    assert.equal(conversions, 1);
    const [[customAudit]] = await pool.execute(`SELECT new_values FROM audit_logs
      WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ? AND action_type = 'GENERATE_DOCUMENT'`, [customRequestId]);
    assert.ok(customAudit, "custom-template issuance committed its normal audit artifact");

    await Promise.all([queue.stop(), secondWorker.stop()]);
    const terminalRetry = await postIssue(feature, requestIds[2], sessionToken, csrfToken);
    assert.equal(terminalRetry.status, 202);
    const exhaustedId = Number(terminalRetry.body.job.id);
    await pool.execute(`UPDATE paper_jobs SET status = 'running', attempts = 3, worker_token = ?,
      lease_until = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE job_id = ?`, [randomUUID(), exhaustedId]);
    queue.start();
    secondWorker.start();
    const exhausted = await waitForJob(pool, exhaustedId, "failed");
    assert.equal(exhausted.attempts, 3, "worker recovery never exceeds the total invocation cap");
    const [[audit]] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
      WHERE entity_type = 'PAPER_JOB' AND entity_id = ? AND action_status = 'FAILED'`, [exhaustedId]);
    assert.equal(Number(audit.total), 2, "both terminal failure transitions around an explicit retry are audited");

    // Revocation between admission and execution blocks issuance before a
    // conversion starts, even though the session was valid when queued.
    await Promise.all([queue.stop(), secondWorker.stop()]);
    const revokedRequestId = await insertRequest(pool, employee.employee_id, employee.user_id, customTypeId);
    const revoked = await postIssue(feature, revokedRequestId, secondSessionToken, secondCsrfToken);
    assert.equal(revoked.status, 202);
    await pool.execute("DELETE FROM portal_sessions WHERE token_hash = ?", [hashSessionToken(secondSessionToken)]);
    queue.start();
    secondWorker.start();
    const revokedJob = await waitForJob(pool, Number(revoked.body.job.id), "failed");
    assert.equal(revokedJob.attempts, 1);
    assert.equal(conversions, 1, "revoked issuing session never reaches the converter");
    const [[revokedRequest]] = await pool.execute("SELECT status, issued_document_id FROM document_requests WHERE document_request_id = ?", [revokedRequestId]);
    assert.equal(revokedRequest.status, "APPROVED");
    assert.equal(revokedRequest.issued_document_id, null);

    // Losing the converter lock during a slow Word call leaves a durable
    // 3-second test barrier. A second process must wait for it and the stale
    // result must not commit even though conversion returns successfully.
    await Promise.all([queue.stop(), secondWorker.stop()]);
    const lockLossRequestId = await insertRequest(pool, employee.employee_id, employee.user_id, customTypeId);
    const secondLockLossRequestId = await insertRequest(pool, employee.employee_id, employee.user_id, customTypeId);
    let lockWasKilled = false;
    let activeConversions = 0;
    let maximumConversions = 0;
    let firstConverterDone = false;
    let firstConverterStartedAt;
    let secondConverterStartedAt;
    let signalFirstStarted;
    const firstStarted = new Promise(resolve => { signalFirstStarted = resolve; });
    const killerQueue = createPaperJobQueue(pool, { protection,
      paperConverter: async docx => {
        assert.ok(docx.length > 0);
        activeConversions += 1;
        maximumConversions = Math.max(maximumConversions, activeConversions);
        firstConverterStartedAt = Date.now();
        try {
          const [[lock]] = await pool.execute("SELECT IS_USED_LOCK('spe_drh_paper_converter') AS owner");
          assert.ok(Number(lock.owner) > 0);
          await admin.query(`KILL CONNECTION ${Number(lock.owner)}`);
          lockWasKilled = true;
          signalFirstStarted();
          await new Promise(resolve => setTimeout(resolve, 1500));
          firstConverterDone = true;
          return Buffer.from("%PDF-1.4\nlate converter output\n");
        } finally { activeConversions -= 1; }
      }, env: { PAPER_JOB_QUEUE_LIMIT: "3" }, pollMs: 30, leaseMs: 5000, converterBarrierMs: 3000 });
    queues.push(killerQueue);
    const recoveryQueue = createPaperJobQueue(pool, { protection,
      paperConverter: async docx => {
        assert.ok(docx.length > 0);
        activeConversions += 1;
        maximumConversions = Math.max(maximumConversions, activeConversions);
        secondConverterStartedAt = Date.now();
        try { return Buffer.from("%PDF-1.4\nrecovery converter output\n"); }
        finally { activeConversions -= 1; }
      }, env: { PAPER_JOB_QUEUE_LIMIT: "3" }, pollMs: 30, leaseMs: 5000, converterBarrierMs: 3000 });
    queues.push(recoveryQueue);
    const killerFeature = createDocumentFeature(auth, pool, protection, undefined, killerQueue);
    killerQueue.start();
    const lockLoss = await postIssue(killerFeature, lockLossRequestId, sessionToken, csrfToken);
    assert.equal(lockLoss.status, 202);
    await Promise.race([firstStarted, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error("Lock-loss fixture did not enter the converter")), 8000);
      timer.unref();
    })]);
    assert.equal(lockWasKilled, true);
    const recoveryFeature = createDocumentFeature(auth, pool, protection, undefined, recoveryQueue);
    recoveryQueue.start();
    const secondIssue = await postIssue(recoveryFeature, secondLockLossRequestId, sessionToken, csrfToken);
    assert.equal(secondIssue.status, 202);
    const recoveredJob = await waitForJob(pool, Number(secondIssue.body.job.id), "succeeded");
    assert.equal(recoveredJob.attempts, 1);
    assert.equal(firstConverterDone, true, "replacement conversion began after the prior conversion drained");
    assert.ok(secondConverterStartedAt - firstConverterStartedAt >= 2800, "replacement honors most of the persisted barrier window");
    assert.equal(maximumConversions, 1, "two queue workers never overlap Word conversion after lock loss");
    const [[staleJob]] = await pool.execute("SELECT status, attempts FROM paper_jobs WHERE job_id = ?", [lockLoss.body.job.id]);
    assert.equal(staleJob.status, "running", "the stale owner cannot finalize or clear another worker's lease");
    assert.equal(staleJob.attempts, 1);
    const [[fencedRequest]] = await pool.execute("SELECT status, issued_document_id FROM document_requests WHERE document_request_id = ?", [lockLossRequestId]);
    assert.equal(fencedRequest.status, "APPROVED");
    assert.equal(fencedRequest.issued_document_id, null);
  } finally {
    await Promise.all(queues.map(queue => queue.stop()));
    auth?.dispose();
    await pool?.end();
    await admin.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
    await admin.end();
  }
});
