import assert from "node:assert/strict";
import { test } from "node:test";
import { createDocumentFeature } from "../server/features/documents.mjs";
import { createLeaveRequestFeature } from "../server/features/leave-requests.mjs";
import { createPaperJobQueue } from "../server/db/paper-jobs.mjs";
import { paperJobDto } from "../server/lib/paper-job-contract.mjs";

const token = "a".repeat(43);
const job = { id: "job-1", status: "queued", requestId: 12, kind: "document", attempts: 0,
  createdAt: "2026-10-21T10:00:00.000Z", updatedAt: "2026-10-21T10:00:00.000Z" };

function request(pathname, payload = {}) {
  return { method: "POST", url: pathname,
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json",
      "x-csrf-token": token }, socket: { remoteAddress: "127.0.0.1" },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(payload)); } };
}

for (const [name, createFeature, pathname, kind] of [
  ["document", createDocumentFeature, "/api/document-requests/12/issue", "document"],
  ["leave", createLeaveRequestFeature, "/api/leave-requests/12/issue", "leave"]
]) {
  test(`${name} issue endpoint queues work and returns the safe 202 job DTO`, async () => {
    const current = { key: "b".repeat(43), session: { userId: 7, employeeId: null,
      user: { role: "hr", permissions: ["documents.issue"] }, csrfToken: token } };
    const auth = { getSession: async () => current, hasPermission: () => true };
    let input;
    const queue = { enqueue: async value => { input = value; return { status: 202, job }; } };
    const feature = createFeature(auth, {}, {}, undefined, queue);
    const response = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };

    await feature.handle(request(pathname, { paperData: { rank: "Test" } }), response, pathname);

    assert.equal(response.status, 202);
    assert.deepEqual(response.body, { job });
    assert.equal(input.kind, kind);
    assert.equal(input.id, 12);
    assert.equal(input.sessionHash, current.key);
    assert.equal(typeof input.authorize, "function");
  });
}

test("paper job DTO omits encrypted payload, session hash, lease token, and internal failure code", () => {
  const dto = paperJobDto({ job_id: 3, status: "failed", request_id: 12, kind: "document", attempts: 3,
    created_at: new Date("2026-10-21T10:00:00Z"), updated_at: new Date("2026-10-21T10:01:00Z"),
    started_at: new Date("2026-10-21T10:00:01Z"), completed_at: new Date("2026-10-21T10:01:00Z"),
    encrypted_payload: "secret", session_hash: "private", worker_token: "private", last_error_code: "private" });

  assert.deepEqual(dto, { id: "3", status: "failed", requestId: 12, kind: "document", attempts: 3,
    createdAt: "2026-10-21T10:00:00.000Z", updatedAt: "2026-10-21T10:01:00.000Z",
    startedAt: "2026-10-21T10:00:01.000Z", completedAt: "2026-10-21T10:01:00.000Z" });
});

test("paper job lookup requires RH documents.issue permission and returns only the public DTO", async () => {
  const current = { session: { userId: 7, employeeId: null, user: { role: "hr", permissions: ["documents.issue"] } } };
  const statements = [];
  const connection = { async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql) { statements.push(sql); return [{ affectedRows: 1 }]; } };
  const db = { async getConnection() { return connection; }, execute: connection.execute };
  let lookup;
  const queue = { get: async (transaction, id) => { lookup = { transaction, id }; return job; } };
  const auth = { getSession: async () => current, hasPermission: () => true };
  const feature = createDocumentFeature(auth, db, {}, undefined, queue);
  const response = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
  const request = { method: "GET", url: "/api/paper-jobs/12", headers: { host: "localhost:3000" },
    socket: { remoteAddress: "127.0.0.1" } };

  await feature.handle(request, response, request.url);

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { job });
  assert.equal(lookup.id, 12);
  assert.equal(lookup.transaction, connection);
  assert.equal(statements.some(sql => sql.startsWith("INSERT INTO audit_logs")), true);

  current.session.user.role = "employee";
  let lookedUp = false;
  queue.get = async () => { lookedUp = true; return job; };
  const denied = { writeHead(status) { this.status = status; }, end() {} };
  await feature.handle(request, denied, request.url);
  assert.equal(denied.status, 403);
  assert.equal(lookedUp, false);
});

test("paper queue returns the same active job and enforces its configured backlog limit", async () => {
  const jobs = [];
  const rowFor = id => ({ document_request_id: id, status: "APPROVED", employee_id: 9, document_type: "example",
    protected_details: null, issued_document_id: null, template_key: null, template_review_required: false,
    request_fields: [], template_revision_id: null, template_sha256: null, type_name: "Example", kind: "autre",
    employee_number: "SYNTHETIC", first_name: "Test", last_name: "Employee" });
  const connection = { async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql, values = []) {
      if (sql.startsWith("SELECT document_request_id FROM document_requests")) return [[{ document_request_id: values[0] }]];
      if (sql.includes("FROM document_requests r") && sql.includes("FOR UPDATE")) return [[rowFor(values[0])]];
      if (sql.includes("FROM employee_career_records")) return [[]];
      if (sql.includes("SELECT e.recruitment_date, g.grade_name")) return [[{}]];
      if (sql.startsWith("SELECT active_revision_id FROM ministry_letterhead_state")) return [[{ active_revision_id: null }]];
      if (sql.startsWith("SELECT * FROM paper_jobs WHERE kind")) return [jobs.filter(job => job.kind === values[0] && job.request_id === values[1])];
      if (sql.startsWith("SELECT control_id FROM paper_job_queue_control")) return [[{ control_id: 1 }]];
      if (sql.includes("SELECT job_id FROM paper_jobs") && sql.includes("status IN ('queued', 'running', 'retrying')")) {
        return [jobs.filter(job => ["queued", "running", "retrying"].includes(job.status)).map(job => ({ job_id: job.job_id }))];
      }
      if (sql.startsWith("INSERT INTO paper_jobs")) {
        const job = { job_id: jobs.length + 1, kind: values[0], request_id: values[1], actor_user_id: values[2],
          employee_id: values[3], session_hash: values[4], encrypted_payload: values[5], status: "queued", attempts: 0,
          created_at: new Date("2026-10-21T10:00:00Z"), updated_at: new Date("2026-10-21T10:00:00Z"),
          started_at: null, completed_at: null };
        jobs.push(job);
        return [{ insertId: job.job_id }];
      }
      if (sql.startsWith("UPDATE paper_jobs SET encrypted_payload")) {
        jobs.find(job => job.job_id === values[1]).encrypted_payload = values[0];
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith("UPDATE paper_jobs SET actor_user_id")) {
        const job = jobs.find(item => item.job_id === values[3]);
        Object.assign(job, { actor_user_id: values[0], employee_id: values[1], session_hash: values[2],
          encrypted_payload: "", status: "queued", attempts: 0, started_at: null, completed_at: null });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith("SELECT job_id, kind, request_id, status, attempts")) return [jobs.filter(job => job.job_id === values[0])];
      if (sql.startsWith("INSERT INTO audit_logs")) return [{ affectedRows: 1 }];
      throw new Error(`Unexpected queue query: ${sql}`);
    }
  };
  const pool = { async getConnection() { return connection; } };
  let nonce = 0;
  const protection = { encrypt: value => JSON.stringify({ ...value, nonce: ++nonce }) };
  const queue = createPaperJobQueue(pool, { protection, env: { PAPER_JOB_QUEUE_LIMIT: "1" } });
  const input = { kind: "document", id: 12, paperData: {}, userId: 7, viewer: { role: "hr" },
    sessionHash: "b".repeat(43), authorize: async () => true };

  const queued = await queue.enqueue(input);
  const duplicate = await queue.enqueue(input);
  const full = await queue.enqueue({ ...input, id: 13 });

  assert.equal(queued.status, 202);
  assert.deepEqual(duplicate, queued);
  assert.equal(full.status, 503);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].status, "queued");
  assert.equal(jobs[0].encrypted_payload.includes("snapshotHash"), true);
  assert.equal(Object.hasOwn(JSON.parse(jobs[0].encrypted_payload), "templateReviewConfirmed"), false);
  assert.equal(queue.maxAttempts, 3);
  assert.equal(queue.converterBarrierMs, 150_000, "durable barrier exceeds the maximum Word conversion deadline and cleanup");

  jobs[0].status = "failed";
  jobs[0].attempts = 3;
  jobs[0].completed_at = new Date("2026-10-21T10:01:00Z");
  const retried = await queue.enqueue(input);
  assert.equal(retried.job.id, queued.job.id);
  assert.equal(retried.job.status, "queued");
  assert.equal(retried.job.attempts, 0);
});
