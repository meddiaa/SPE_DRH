import { createHash, randomUUID } from "node:crypto";
import { appendAudit } from "./audit.mjs";
import { inTransaction } from "./mysql.mjs";
import { readSession } from "./sessions.mjs";
import { captureDocumentIssue, changeDocumentRequest } from "./documents.mjs";
import { captureLeaveIssue, issueLeavePaper, leaveIssueEmployee } from "./leave-papers.mjs";
import { paperJobDto } from "../lib/paper-job-contract.mjs";
import { convertWordToPdf } from "../lib/word-pdf.mjs";

const MAX_ATTEMPTS = 3;
const safeRead = `job_id, kind, request_id, status, attempts, created_at, updated_at, started_at, completed_at`;
const CONVERTER_LOCK = "spe_drh_paper_converter";
// Word conversion may run for 120s, plus bounded preparation and cleanup.
// After advisory-lock loss, replacement workers honor this durable barrier.
const DEFAULT_CONVERTER_BARRIER_MS = 150_000;
const retryableCodes = new Set(["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT", "PROTOCOL_CONNECTION_LOST",
  "ECONNRESET", "ETIMEDOUT", "EPIPE"]);

function queueLimitFrom(env) {
  const value = Number(env.PAPER_JOB_QUEUE_LIMIT ?? 100);
  if (!Number.isSafeInteger(value) || value < 1 || value > 10000) throw new Error("PAPER_JOB_QUEUE_LIMIT must be between 1 and 10000");
  return value;
}

function safeFailureCode(result, error) {
  if (error?.code?.startsWith("WORD_PDF_")) return "CONVERSION_UNAVAILABLE";
  if (result?.status === 403) return "ISSUING_AUTHORITY_REVOKED";
  if (result?.status === 404) return "REQUEST_NOT_FOUND";
  if (result?.status === 409) return "SOURCE_CHANGED_OR_ALREADY_ISSUED";
  if (result?.status === 400) return "ISSUANCE_VALIDATION_FAILED";
  if (result?.status === 503) return "TEMPORARY_SERVICE_UNAVAILABLE";
  return "PROCESSING_FAILED";
}

function isTransient(result, error) {
  return result?.status === 503 || error?.code?.startsWith("WORD_PDF_") || retryableCodes.has(error?.code);
}

export function createPaperJobQueue(pool, { protection, paperConverter, logger = () => {}, env = process.env,
  pollMs = 300, leaseMs = 60000, converterBarrierMs = DEFAULT_CONVERTER_BARRIER_MS } = {}) {
  const queueLimit = queueLimitFrom(env);
  if (!Number.isSafeInteger(pollMs) || pollMs < 20 || pollMs > 10000 ||
      !Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 300000 ||
      !Number.isSafeInteger(converterBarrierMs) || converterBarrierMs < 100 || converterBarrierMs > 300000) {
    throw new TypeError("Paper job worker timing is invalid");
  }
  const converter = paperConverter || convertWordToPdf;
  let stopping = false;
  let loop;
  let waitTimer;
  let wakeWait;

  const findJob = async (db, id) => {
    const [rows] = await db.execute(`SELECT ${safeRead} FROM paper_jobs WHERE job_id = ?`, [id]);
    return paperJobDto(rows[0]);
  };

  async function lockRequest(db, kind, id) {
    const [rows] = kind === "document" ?
      await db.execute("SELECT document_request_id FROM document_requests WHERE document_request_id = ? FOR UPDATE", [id]) :
      await db.execute("SELECT leave_request_id FROM leave_requests WHERE leave_request_id = ? FOR UPDATE", [id]);
    return rows.length > 0;
  }

  async function enqueue({ kind, id, paperData = {}, templateReviewConfirmed, userId, ip, viewer,
    authorize, sessionHash }) {
    if (!Number.isSafeInteger(id) || id < 1 || !["document", "leave"].includes(kind) ||
        typeof sessionHash !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(sessionHash)) return { status: 400 };
    const leaveIdentity = kind === "leave" ? await leaveIssueEmployee(pool, id, authorize) : null;
    if (leaveIdentity?.status) return leaveIdentity;
    return inTransaction(pool, async db => {
      if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
      // Match finalization's job-before-request lock order. Admission is
      // serialized before taking parent/personnel locks so two RH actors
      // cannot form a request→job / job→request cycle.
      await db.execute("SELECT control_id FROM paper_job_queue_control WHERE control_id = 1 FOR UPDATE");
      const [activeJobs] = await db.execute(`SELECT job_id FROM paper_jobs
        WHERE status IN ('queued', 'running', 'retrying') FOR UPDATE`);
      if (kind === "leave") {
        await db.execute("SELECT employee_id FROM employees WHERE employee_id = ? FOR UPDATE", [leaveIdentity.employeeId]);
      }
      await lockRequest(db, kind, id);
      // The parent request row lock serializes duplicate enqueue for this
      // request. Avoid a missing-row gap lock here: distinct requests can then
      // wait on admission control without deadlocking on the unique index gap.
      const [priorRows] = await db.execute("SELECT * FROM paper_jobs WHERE kind = ? AND request_id = ?", [kind, id]);
      const prior = priorRows[0];
      if (prior && ["queued", "running", "retrying"].includes(prior.status)) {
        return { status: 202, job: paperJobDto(prior) };
      }
      if (prior?.status === "succeeded") return { status: 409, error: "Request already issued" };
      const captured = kind === "document" ?
        await captureDocumentIssue(db, { id, paperData, templateReviewConfirmed }, protection) :
        await captureLeaveIssue(db, { id, employeeId: leaveIdentity.employeeId, paperData, templateReviewConfirmed, viewer }, protection);
      if (captured.status) return captured;
      if (activeJobs.length >= queueLimit) return { status: 503, error: "Paper queue is busy" };

      let jobId = prior?.job_id;
      if (prior) {
        await db.execute(`UPDATE paper_jobs SET actor_user_id = ?, employee_id = ?, session_hash = ?,
          encrypted_payload = '', status = 'queued', attempts = 0, available_at = UTC_TIMESTAMP(3),
          updated_at = UTC_TIMESTAMP(3), started_at = NULL, completed_at = NULL,
          worker_token = NULL, lease_until = NULL, last_error_code = NULL WHERE job_id = ? AND status = 'failed'`,
        [userId, captured.employeeId, sessionHash, jobId]);
      } else {
        const [created] = await db.execute(`INSERT INTO paper_jobs
          (kind, request_id, actor_user_id, employee_id, session_hash, encrypted_payload,
            available_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, '', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
        [kind, id, userId, captured.employeeId, sessionHash]);
        jobId = created.insertId;
      }
      const payload = { paperData: captured.paperData,
        ...(templateReviewConfirmed === undefined ? {} : { templateReviewConfirmed }),
        snapshotHash: createHash("sha256").update(captured.fingerprint).digest("hex"), ip: ip || null };
      const encrypted = protection.encrypt(payload, { employeeId: captured.employeeId, section: "paper-job", version: Number(jobId) });
      await db.execute("UPDATE paper_jobs SET encrypted_payload = ? WHERE job_id = ?", [encrypted, jobId]);
      await appendAudit(db, { userId, action: "OTHER", entityType: "PAPER_JOB", entityId: jobId, ip,
        sessionHash, description: prior ? "Paper job retried after explicit request" : "Paper issuance queued",
        newValues: { kind, requestId: id, status: "queued" } });
      return { status: 202, job: await findJob(db, jobId) };
    });
  }

  async function get(db, id) {
    if (!Number.isSafeInteger(id) || id < 1) return null;
    return findJob(db, id);
  }

  async function claimJob(lockName, lockOwnerId) {
    const token = randomUUID();
    return inTransaction(pool, async db => {
      const [[owner]] = await db.execute("SELECT IS_USED_LOCK(?) AS owner", [lockName]);
      if (Number(owner.owner) !== lockOwnerId) return null;
      const [rows] = await db.execute(`SELECT * FROM paper_jobs
        WHERE ((status IN ('queued', 'retrying') AND available_at <= UTC_TIMESTAMP(3))
          OR (status = 'running' AND lease_until <= UTC_TIMESTAMP(3) AND attempts < ?))
        ORDER BY created_at, job_id LIMIT 1 FOR UPDATE`, [MAX_ATTEMPTS]);
      if (!rows.length) return null;
      const row = rows[0];
      await db.execute(`UPDATE paper_jobs SET status = 'running', attempts = attempts + 1,
        started_at = COALESCE(started_at, UTC_TIMESTAMP(3)), updated_at = UTC_TIMESTAMP(3),
        worker_token = ?, lease_until = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND), last_error_code = NULL
        WHERE job_id = ?`, [token, leaseMs * 1000, row.job_id]);
      row.attempts = Number(row.attempts) + 1;
      row.status = "running";
      row.worker_token = token;
      await appendAudit(db, { userId: row.actor_user_id, action: "OTHER", entityType: "PAPER_JOB", entityId: row.job_id,
        description: "Paper job started", newValues: { kind: row.kind, requestId: Number(row.request_id),
          status: "running", attempt: row.attempts } });
      return row;
    });
  }

  async function failExhaustedJobs(lockName, lockOwnerId) {
    return inTransaction(pool, async db => {
      const [[owner]] = await db.execute("SELECT IS_USED_LOCK(?) AS owner", [lockName]);
      if (Number(owner.owner) !== lockOwnerId) return 0;
      const [rows] = await db.execute(`SELECT job_id, kind, request_id, actor_user_id FROM paper_jobs
        WHERE status = 'running' AND lease_until <= UTC_TIMESTAMP(3) AND attempts >= ? FOR UPDATE`, [MAX_ATTEMPTS]);
      for (const row of rows) {
        await db.execute(`UPDATE paper_jobs SET status = 'failed', updated_at = UTC_TIMESTAMP(3),
          completed_at = UTC_TIMESTAMP(3), worker_token = NULL, lease_until = NULL,
          last_error_code = 'WORKER_INTERRUPTED' WHERE job_id = ?`, [row.job_id]);
        await appendAudit(db, { userId: row.actor_user_id, action: "OTHER", entityType: "PAPER_JOB", entityId: row.job_id,
          status: "FAILED", description: "Paper job failed after worker interruption",
          newValues: { kind: row.kind, requestId: Number(row.request_id), reason: "WORKER_INTERRUPTED" } });
      }
      return rows.length;
    });
  }

  async function updateFailure(job, code, transient, lockName, lockOwnerId) {
    return inTransaction(pool, async db => {
      const [[owner]] = await db.execute("SELECT IS_USED_LOCK(?) AS owner", [lockName]);
      if (Number(owner.owner) !== lockOwnerId) return false;
      const retry = transient && Number(job.attempts) < MAX_ATTEMPTS;
      const [result] = await db.execute(`UPDATE paper_jobs SET status = ?, available_at =
        IF(? = 'retrying', DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND), available_at),
        updated_at = UTC_TIMESTAMP(3), completed_at = IF(? = 'failed', UTC_TIMESTAMP(3), NULL),
        worker_token = NULL, lease_until = NULL, last_error_code = ?
        WHERE job_id = ? AND status = 'running' AND worker_token = ?`,
      [retry ? "retrying" : "failed", retry ? "retrying" : "failed", 2 ** (Number(job.attempts) - 1),
        retry ? "retrying" : "failed", code, job.job_id, job.worker_token]);
      if (result.affectedRows !== 1) return false;
      await appendAudit(db, { userId: job.actor_user_id, action: "OTHER", entityType: "PAPER_JOB",
        entityId: job.job_id, status: retry ? "SUCCESS" : "FAILED",
        description: retry ? "Paper job scheduled for retry" : "Paper job failed",
        newValues: { kind: job.kind, requestId: Number(job.request_id), status: retry ? "retrying" : "failed",
          attempt: Number(job.attempts), reason: code } });
      return true;
    });
  }

  async function lockTransaction(lock, work) {
    const db = lock.connection;
    await db.beginTransaction();
    try {
      const result = await work(db);
      await db.commit();
      return result;
    } catch (error) {
      try { await db.rollback(); } catch { db.destroy?.(); }
      throw error;
    }
  }

  async function reserveConverterGate(job, lock) {
    while (true) {
      const result = await lockTransaction(lock, async db => {
        const [[owner]] = await db.execute("SELECT IS_USED_LOCK(?) AS owner", [lock.lockName]);
        if (Number(owner.owner) !== lock.lockOwnerId) return { lost: true };
        const [[gate]] = await db.execute(`SELECT GREATEST(0,
          TIMESTAMPDIFF(MICROSECOND, UTC_TIMESTAMP(3), converter_safe_after)) AS wait_us
          FROM paper_job_queue_control WHERE control_id = 1 FOR UPDATE`);
        const waitUs = Number(gate?.wait_us || 0);
        if (waitUs > 0) return { waitMs: Math.ceil(waitUs / 1000) };
        const [jobs] = await db.execute(`SELECT job_id FROM paper_jobs WHERE job_id = ? AND status = 'running'
          AND worker_token = ? AND lease_until > UTC_TIMESTAMP(3) FOR UPDATE`, [job.job_id, job.worker_token]);
        if (jobs.length !== 1) return { lost: true };
        await db.execute(`UPDATE paper_job_queue_control SET converter_owner_token = ?,
          converter_safe_after = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND) WHERE control_id = 1`,
        [job.worker_token, converterBarrierMs * 1000]);
        return { acquired: true };
      });
      if (result.acquired) return true;
      if (result.lost) return false;
      await new Promise(resolve => setTimeout(resolve, Math.max(1, Math.min(pollMs, result.waitMs))));
    }
  }

  async function releaseConverterGate(job, lock) {
    return lockTransaction(lock, async db => {
      const [[owner]] = await db.execute("SELECT IS_USED_LOCK(?) AS owner", [lock.lockName]);
      if (Number(owner.owner) !== lock.lockOwnerId) return false;
      await db.execute(`UPDATE paper_job_queue_control SET converter_owner_token = NULL, converter_safe_after = NULL
        WHERE control_id = 1 AND converter_owner_token = ?`, [job.worker_token]);
      return true;
    });
  }

  async function processJob(job, lock) {
    const { lockName, lockOwnerId } = lock;
    const employeeId = Number(job.employee_id);
    let payload;
    try {
      payload = protection.decrypt(job.encrypted_payload, { employeeId, section: "paper-job", version: Number(job.job_id) });
    } catch {
      await updateFailure(job, "PAYLOAD_UNAVAILABLE", false, lockName, lockOwnerId);
      return;
    }
    let leaseLost = false;
    let heartbeatTask = Promise.resolve();
    const renew = async () => {
      if (leaseLost) return;
      heartbeatTask = (async () => {
        try {
          const [[owner]] = await pool.execute("SELECT IS_USED_LOCK(?) AS owner", [lockName]);
          if (Number(owner.owner) !== lockOwnerId) { leaseLost = true; return; }
          const [result] = await pool.execute(`UPDATE paper_jobs SET lease_until = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND),
            updated_at = UTC_TIMESTAMP(3) WHERE job_id = ? AND status = 'running' AND worker_token = ?`,
          [leaseMs * 1000, job.job_id, job.worker_token]);
          if (result.affectedRows !== 1) leaseLost = true;
        } catch { leaseLost = true; }
      })();
      await heartbeatTask;
    };
    const timer = setInterval(() => { void renew(); }, Math.max(1000, Math.floor(leaseMs / 3)));
    timer.unref?.();
    const viewer = { role: "hr", employeeId: null };
    const authorize = async db => {
      const current = await readSession(db, job.session_hash, { lock: true });
      return Boolean(current && Number(current.session.userId) === Number(job.actor_user_id) &&
        current.session.user.role === "hr" && current.session.user.permissions.includes("documents.issue"));
    };
    const beforeCommit = async db => {
      if (leaseLost) return false;
      const [[owner]] = await db.execute("SELECT IS_USED_LOCK(?) AS owner", [lockName]);
      if (Number(owner.owner) !== lockOwnerId) return false;
      const [rows] = await db.execute(`SELECT job_id FROM paper_jobs WHERE job_id = ? AND status = 'running'
        AND worker_token = ? AND lease_until > UTC_TIMESTAMP(3) FOR UPDATE`, [job.job_id, job.worker_token]);
      return rows.length === 1;
    };
    const finalizeJob = async db => {
      const [result] = await db.execute(`UPDATE paper_jobs SET status = 'succeeded', updated_at = UTC_TIMESTAMP(3),
        completed_at = UTC_TIMESTAMP(3), worker_token = NULL, lease_until = NULL, last_error_code = NULL
        WHERE job_id = ? AND status = 'running' AND worker_token = ?`, [job.job_id, job.worker_token]);
      if (result.affectedRows !== 1) throw new Error("Paper job fence was lost");
      await appendAudit(db, { userId: job.actor_user_id, action: "OTHER", entityType: "PAPER_JOB", entityId: job.job_id,
        description: "Paper job succeeded", newValues: { kind: job.kind, requestId: Number(job.request_id),
          status: "succeeded", attempt: Number(job.attempts) } });
    };
    const guardedConverter = async docx => {
      if (!await reserveConverterGate(job, lock)) {
        const error = new Error("Paper converter lease was lost");
        error.code = "PAPER_JOB_FENCE_LOST";
        throw error;
      }
      try { return await converter(docx); }
      finally {
        try { await releaseConverterGate(job, lock); }
        catch { /* Keep the durable gate until its converter deadline expires. */ }
      }
    };
    try {
      const issue = job.kind === "document" ?
        await changeDocumentRequest(pool, { id: Number(job.request_id), action: "issue", ...payload, userId: job.actor_user_id,
          ip: payload.ip, viewer, authorize, expectedFingerprint: payload.snapshotHash, beforeCommit, finalizeJob,
          sessionHash: job.session_hash }, protection, guardedConverter) :
        await issueLeavePaper(pool, { id: Number(job.request_id), ...payload, userId: job.actor_user_id,
          ip: payload.ip, viewer, authorize, expectedFingerprint: payload.snapshotHash, beforeCommit, finalizeJob,
          sessionHash: job.session_hash }, protection, guardedConverter);
      if (issue.status === 200 || issue.status === 409 && leaseLost) return;
      await updateFailure(job, safeFailureCode(issue), isTransient(issue), lockName, lockOwnerId);
    } catch (error) {
      await updateFailure(job, safeFailureCode(null, error), isTransient(null, error), lockName, lockOwnerId);
      logger(JSON.stringify({ event: "paper_job_processing_failed", code: safeFailureCode(null, error) }));
    } finally {
      clearInterval(timer);
      await heartbeatTask;
    }
  }

  async function acquireLock() {
    const connection = await pool.getConnection();
    try {
      const lockName = CONVERTER_LOCK;
      const [[lock]] = await connection.execute("SELECT GET_LOCK(?, 0) AS acquired", [lockName]);
      if (lock.acquired !== 1) { connection.release(); return null; }
      const [[identity]] = await connection.query("SELECT CONNECTION_ID() AS id");
      return { connection, lockName, lockOwnerId: Number(identity.id) };
    } catch (error) {
      connection.destroy?.();
      throw error;
    }
  }

  async function releaseLock(lock) {
    try {
      await lock.connection.execute("SELECT RELEASE_LOCK(?)", [lock.lockName]);
      lock.connection.release();
    } catch { lock.connection.destroy?.(); }
  }

  async function runLoop() {
    while (!stopping) {
      try {
        const lock = await acquireLock();
        if (lock) {
          try {
            while (!stopping) {
              const [[owner]] = await lock.connection.execute("SELECT IS_USED_LOCK(?) AS owner", [lock.lockName]);
              if (Number(owner.owner) !== lock.lockOwnerId) break;
              await failExhaustedJobs(lock.lockName, lock.lockOwnerId);
              const job = await claimJob(lock.lockName, lock.lockOwnerId);
              if (!job) break;
              await processJob(job, lock);
            }
          } finally { await releaseLock(lock); }
        }
      } catch (error) {
        logger(JSON.stringify({ event: "paper_job_worker_unavailable",
          code: /^[A-Z0-9_]{1,64}$/u.test(error?.code || "") ? error.code : "WORKER_ERROR" }));
      }
      if (stopping) break;
      await new Promise(resolve => {
        wakeWait = resolve;
        waitTimer = setTimeout(() => { wakeWait = null; waitTimer = null; resolve(); }, pollMs);
        waitTimer.unref?.();
      });
    }
  }

  function start() {
    if (loop) return;
    stopping = false;
    loop = runLoop().finally(() => { loop = null; });
    void loop;
  }

  async function stop() {
    stopping = true;
    if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; wakeWait?.(); wakeWait = null; }
    await loop;
  }

  return Object.freeze({ enqueue, get, start, stop, queueLimit, maxAttempts: MAX_ATTEMPTS, converterBarrierMs });
}
