import assert from "node:assert/strict";
import { test } from "node:test";
import { submitDocumentRequest, changeDocumentRequest } from "../server/db/documents.mjs";
import { submitLeaveRequest, setLeaveBalance, decideLeaveRequest } from "../server/db/leave-requests.mjs";
import { issueLeavePaper } from "../server/db/leave-papers.mjs";
import { createDocumentType, retireDocumentType, createLeaveType, retireLeaveType } from "../server/db/catalog.mjs";
import { recordManualSignature } from "../server/db/manual-signature.mjs";
import { markPaperNotificationRead } from "../server/db/paper-notifications.mjs";
import { createManualSignatureFeature } from "../server/features/manual-signature.mjs";
import { createDocumentFeature } from "../server/features/documents.mjs";
import { createLeaveRequestFeature } from "../server/features/leave-requests.mjs";
import { createCatalogFeature } from "../server/features/catalog.mjs";
import { createLeaveFeature } from "../server/features/leaves.mjs";
import { createNotificationFeature } from "../server/features/notifications.mjs";
import { createCareerRecordsFeature } from "../server/features/career-records.mjs";
import { createCareerHistoryFeature } from "../server/features/career-history.mjs";
import { createCareerSupplementsFeature } from "../server/features/career-supplements.mjs";
import { createCareerReferencesFeature } from "../server/features/career-references.mjs";
import { createCareerFeature } from "../server/features/careers.mjs";
import { createCareerExportsFeature } from "../server/features/career-exports.mjs";
import { workbookCareerReferences } from "../src/features/hr/career-workbook-logic.js";

function transactionFixture() {
  const statements = [];
  const connection = { async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql) { statements.push(sql); return [[]]; },
    async query(sql) { statements.push(sql); return [[{ total: 0 }]]; } };
  return { connection, statements, pool: { async getConnection() { return connection; } } };
}

const mutations = [
  ["document submission", (pool, input) => submitDocumentRequest(pool, input)],
  ...["take", "approve", "reject", "issue"].map(action => [
    `document ${action}`, (pool, input) => changeDocumentRequest(pool, { ...input, action })]),
  ["leave submission", (pool, input) => submitLeaveRequest(pool, { ...input, startDate: "2026-10-01", endDate: "2026-10-03" })],
  ["leave allocation", (pool, input) => setLeaveBalance(pool, input)],
  ...["approve", "reject"].map(decision => [
    `leave ${decision}`, (pool, input) => decideLeaveRequest(pool, { ...input, decision })]),
  ["leave issuance", (pool, input) => issueLeavePaper(pool, input)],
  ["document type creation", (pool, input) => createDocumentType(pool, { ...input, names: { fr: "Example" } })],
  ["document type retirement", retireDocumentType],
  ["leave type creation", (pool, input) => createLeaveType(pool, { ...input, names: { fr: "Example" } })],
  ["leave type retirement", retireLeaveType],
  ["manual signature", recordManualSignature]
];

for (const [name, mutate] of mutations) {
  test(`${name} rejects revoked authority before reading business data`, async () => {
    const { pool, connection, statements } = transactionFixture();
    let authorizations = 0;
    const result = await mutate(pool, { id: 1, userId: 7, actorId: 7, entityType: "DOCUMENT_REQUEST",
      authorize: async db => { assert.equal(db, connection); authorizations++; return false; } });
    assert.equal(result.status, 403);
    assert.equal(authorizations, 1);
    assert.deepEqual(statements, []);
  });
}

test("notification read update rejects revoked authority before reading the inbox", async () => {
  const { connection, statements } = transactionFixture();
  const result = await markPaperNotificationRead(connection, { id: 1, employeeId: 2, userId: 7,
    authorize: async db => { assert.equal(db, connection); return false; } });
  assert.equal(result?.status, 403);
  assert.deepEqual(statements, []);
});

test("manual signature rejects a session revoked while its POST body is being read", async () => {
  const { pool, connection, statements } = transactionFixture();
  connection.execute = async sql => { statements.push(sql); return sql.startsWith("SELECT d.document_id") ?
    [[{ document_id: 12, manual_signed_at: null }]] : [{ affectedRows: 1 }]; };
  let revoked = false;
  const current = { session: { userId: 7, employeeId: 2, user: { role: "hr" }, csrfToken: "a".repeat(43) } };
  const auth = { getSession: async () => revoked ? null : current, hasPermission: () => true };
  const request = { method: "POST", url: "/api/document-requests/1/manual-signature",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", "x-csrf-token": "a".repeat(43) },
    socket: { remoteAddress: "127.0.0.1" },
    async *[Symbol.asyncIterator]() { revoked = true; yield Buffer.from('{"confirmed":true}'); } };
  const response = { writeHead(status) { this.status = status; }, end() {} };
  await createManualSignatureFeature(auth, pool).handle(request, response, request.url);
  assert.equal(response.status, 403);
  assert.deepEqual(statements, []);
});

const routes = [
  ["document submission", createDocumentFeature, "employee", "/api/document-requests", { typeId: "example" }],
  ...["take", "approve", "reject", "issue"].map(action => [`document ${action}`, createDocumentFeature, "hr",
    `/api/document-requests/1/${action}`, action === "reject" ? { reason: "Example reason" } : {}]),
  ["leave submission", createLeaveRequestFeature, "employee", "/api/leave-requests",
    { typeId: "example", startDate: "2026-10-01", endDate: "2026-10-03" }],
  ["leave allocation", createLeaveRequestFeature, "hr", "/api/hr/leave-balances",
    { employeeNumber: "SYNTHETIC", typeId: "example", year: 2026, allocatedDays: 30, reason: "Example reason" }],
  ...["approve", "reject", "issue"].map(action => [`leave ${action}`, createLeaveRequestFeature, "hr",
    `/api/leave-requests/1/${action}`, action === "reject" ? { reason: "Example reason" } : {}]),
  ["document type creation", createCatalogFeature, "admin", "/api/admin/document-types",
    { kind: "autre", names: { fr: "Example", en: "Example", ar: "مثال" } }],
  ["document type retirement", createCatalogFeature, "admin", "/api/admin/document-types/example", {}, "DELETE"],
  ["leave type creation", createLeaveFeature, "admin", "/api/admin/leave-types",
    { names: { fr: "Example", en: "Example", ar: "مثال" }, defaultDays: 30 }],
  ["leave type retirement", createLeaveFeature, "admin", "/api/admin/leave-types/example", {}, "DELETE"],
  ["notification read", createNotificationFeature, "employee", "/api/notifications/1/read", {}],
  ["civil record", createCareerRecordsFeature, "hr", "/api/hr/employees/12/career-records/civil",
    { data: {}, expectedVersion: 0 }],
  ["career history", createCareerHistoryFeature, "hr", "/api/hr/employees/12/career-history/rank",
    { data: {}, expectedCivilVersion: 1 }],
  ["career supplement", createCareerSupplementsFeature, "hr", "/api/hr/employees/12/career-supplements/training",
    { data: {}, expectedCivilVersion: 1 }],
  ["career references", createCareerReferencesFeature, "admin", "/api/admin/career-references",
    { data: workbookCareerReferences, expectedVersion: 1, source: "hr-correction", reason: "Example reason", effectiveFrom: "2026-01-01" }],
  ["career export", createCareerExportsFeature, "hr", "/api/hr/career-records/export", { section: "civil", lang: "fr" }],
  ["career print", createCareerExportsFeature, "hr", "/api/hr/employees/12/career-records/print", { lang: "fr" }],
  ["career decision", createCareerFeature, "hr", "/api/hr/employees/12/career-events",
    { type: "TRANSFER", effectiveDate: "2020-01-01", decisionDate: "2020-01-01", decisionNumber: "SYNTHETIC",
      directionId: 1, positionId: null, gradeId: null, expectedVersion: 0 }]
];

for (const [name, createFeature, role, url, body, method = "POST"] of routes) {
  test(`${name} route rechecks a revoked session before business data access`, async () => {
    const { pool, statements } = transactionFixture();
    let reads = 0;
    const current = { session: { userId: 7, employeeId: 2, user: { role }, csrfToken: "a".repeat(43) } };
    const auth = { getSession: async () => ++reads === 1 ? current : null, hasPermission: () => true, logAuthEvent() {} };
    const request = { method, url,
      headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", "x-csrf-token": "a".repeat(43),
        ...(url === "/api/leave-requests" ? { "idempotency-key": "synthetic-leave-key-123456" } : {}) },
      socket: { remoteAddress: "127.0.0.1" },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); } };
    const response = { writeHead(status) { this.status = status; }, end() {} };
    await createFeature(auth, pool, {}).handle(request, response, url);
    assert.equal(response.status, 403);
    assert.deepEqual(statements, []);
  });
}

test("document processing rechecks requests.process independently from documents.issue", async () => {
  const { pool, statements } = transactionFixture();
  const token = "a".repeat(43);
  const current = { session: { userId: 7, employeeId: null, user: { role: "hr" }, csrfToken: token } };
  const auth = { getSession: async () => current, hasPermission: (_current, permission) => permission === "requests.process" };
  const url = "/api/document-requests/1/take";
  const request = { method: "POST", url,
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", "x-csrf-token": token },
    socket: { remoteAddress: "127.0.0.1" }, async *[Symbol.asyncIterator]() { yield Buffer.from("{}"); } };
  const response = { writeHead(status) { this.status = status; }, end() {} };
  await createDocumentFeature(auth, pool).handle(request, response, url);
  assert.equal(response.status, 404);
  assert.equal(statements.length, 1);
});
