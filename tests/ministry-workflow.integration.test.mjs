import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { waitForPaperJob } from "./support/paper-jobs.mjs";
import { createPortalServer } from "../server/server.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { readMinistryTemplate } from "../server/lib/ministry-docx.mjs";
import { assertConvertedSource, createTestMinistryConverter } from "./support/ministry-converter.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = ["host", "user", "password"].filter(key => config[key] === undefined);
const DOCUMENT_IDS = ["formerWorkCertificate", "workVisaAttestation", "employmentDeclaration", "installationMinutes"];
const LEAVE_IDS = ["ministryAnnual", "ministryAnnualAbroad", "ministryExceptional", "ministryBirth",
  "ministryCircumcision", "ministryMarriage", "ministryDeath", "ministryMaternity", "ministrySick"];
const paperDataForAnnual = { rank: "مهندس دولة", appointmentDecisionNumber: "DEC-TEST-1",
  appointmentDecisionDate: "2010-01-02", appointmentEffectiveDate: "2010-02-01" };
const medicalPaperData = { medicalCertificateDate: "2015-01-02", doctorName: "طبيب تجريبي",
  medicalCorrespondenceNumber: "MED-TEST-1", medicalCorrespondenceDate: "2015-01-03", medicalSource: "عيادة تجريبية",
  legalDecreeNumber: "DEC-TEST-MED", legalDecreeDate: "2010-01-02", coveredEmployeeCategory: "فئة تجريبية" };

async function persistCivilIdentity(pool, protection, employeeId, updatedByUserId, names) {
  const version = 1;
  const encrypted = protection.encrypt(names, { employeeId, section: "civil", version });
  await pool.execute(`INSERT INTO employee_career_records
    (employee_id, section, version, encrypted_payload, updated_by_user_id)
    VALUES (?, 'civil', ?, ?, ?)
    ON DUPLICATE KEY UPDATE version = VALUES(version), encrypted_payload = VALUES(encrypted_payload),
      updated_by_user_id = VALUES(updated_by_user_id)`, [employeeId, version, encrypted, updatedByUserId]);
}

function cookiesFrom(response, cookies) {
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(";", 1)[0];
    const separator = pair.indexOf("=");
    if (separator > 0) cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
}

function cookieHeader(cookies) {
  return [...cookies].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function login(base, username, password) {
  const cookies = new Map();
  const session = await fetch(`${base}/api/auth/session`);
  cookiesFrom(session, cookies);
  assert.equal(session.status, 401);
  const anonymous = await session.json();
  const response = await fetch(`${base}/api/auth/login`, { method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieHeader(cookies),
      "X-CSRF-Token": anonymous.csrfToken }, body: JSON.stringify({ username, password }) });
  cookiesFrom(response, cookies);
  assert.equal(response.status, 200, `login failed for ${username}`);
  const body = await response.json();
  return { cookies, csrfToken: body.csrfToken, user: body.user };
}

async function call(base, actor, method, path, payload, extraHeaders = {}) {
  const headers = { Cookie: cookieHeader(actor.cookies) };
  if (method !== "GET") Object.assign(headers, { "Content-Type": "application/json", Origin: base,
    "X-CSRF-Token": actor.csrfToken });
  Object.assign(headers, extraHeaders);
  const response = await fetch(`${base}${path}`, { method, headers,
    ...(method === "GET" ? {} : { body: JSON.stringify(payload ?? {}) }) });
  const bytes = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get("content-type") || "";
  return { status: response.status, headers: response.headers, bytes,
    body: contentType.includes("application/json") ? JSON.parse(bytes.toString("utf8")) : null };
}

async function startPortal(pool, protection, paperConverter) {
  const server = await createPortalServer({ database: pool, seedDemo: true,
    personnelProtection: protection, paperConverter, logger: () => {} });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function closePortal(server) {
  if (!server?.listening) return;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

const requestCount = async (pool, table) => {
  const [rows] = await pool.query(`SELECT COUNT(*) AS total FROM ${table}`);
  return Number(rows[0].total);
};
const countWorkflowActions = async (pool, entityType, entityId, action) => {
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total FROM workflow_actions
    WHERE entity_type = ? AND entity_id = ? AND action = ?`, [entityType, entityId, action]);
  return Number(rows[0].total);
};

test("ministry employee and RH workflows protect requests, papers, balances, and history across restart", {
  skip: missing.length ? `set TEST_DB_${missing.map(key => key.toUpperCase()).join(", TEST_DB_")} to a disposable MySQL server; credentials need CREATE/DROP DATABASE; DB_NAME/DB_USER/DB_PASSWORD are never read` : false
}, async () => {
  const schemaName = `spe_test_ministry_flow_${randomUUID().replaceAll("-", "")}`;
  assert.match(schemaName, /^spe_test_ministry_flow_[a-f0-9]{32}$/u);
  const admin = await mysql.createConnection(config);
  let pool;
  let portal;
  let base;
  const sourceConverter = createTestMinistryConverter();
  let pauseNextConversion = false;
  let conversionStarted;
  let releaseConversion;
  const paperConverter = async docx => {
    if (pauseNextConversion) {
      pauseNextConversion = false;
      conversionStarted?.();
      await new Promise(resolve => { releaseConversion = resolve; });
    }
    return sourceConverter(docx);
  };
  paperConverter.calls = sourceConverter.calls;
  try {
    await admin.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...config, database: schemaName, timezone: "Z", connectionLimit: 6 });
    await migrate(pool);
    const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
    ({ server: portal, base } = await startPortal(pool, protection, paperConverter));

    const [[primaryEmployee]] = await pool.execute("SELECT employee_id FROM employees WHERE employee_number = 'EMP-00128'");
    const [[demoAccount]] = await pool.execute(`SELECT u.password_hash FROM users u
      JOIN employees e ON e.employee_id = u.employee_id WHERE e.employee_number = 'EMP-00128'`);
    const [[employeeRole]] = await pool.execute("SELECT role_id FROM roles WHERE role_name = 'employee'");
    const [[hrUserRow]] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
    const [[grade]] = await pool.execute("SELECT grade_id FROM grades WHERE grade_name = 'Grade fictif A'");
    const employeeNumber = `MINISTRY-${randomUUID().slice(0, 12)}`;
    const [otherEmployeeResult] = await pool.execute(`INSERT INTO employees
      (employee_number, first_name, last_name, date_of_birth, recruitment_date, grade_id)
      VALUES (?, 'Other', 'Employee', '1990-01-01', '2015-03-04', ?)`, [employeeNumber, grade.grade_id]);
    const otherEmployeeId = Number(otherEmployeeResult.insertId);
    const otherUsername = `other-${randomUUID()}@example.test`;
    const [otherUserResult] = await pool.execute(`INSERT INTO users (username, password_hash, employee_id)
      VALUES (?, ?, ?)`, [otherUsername, demoAccount.password_hash, otherEmployeeId]);
    const otherUserId = Number(otherUserResult.insertId);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [otherUserId, employeeRole.role_id]);
    await pool.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
      [otherUserId, `other-${randomUUID()}`, "Other Test Employee"]);

    const employee = await login(base, "employee@example.com", "employee");
    const other = await login(base, otherUsername, "employee");
    const hr = await login(base, "rh@example.com", "rhrh");
    async function settleIssue(admission) {
      if (admission.status !== 202) return admission;
      assert.ok(admission.body.job?.id, "accepted issuance has a durable job identity");
      const job = await waitForPaperJob(async () => {
        // Direct database observation also works after intentional session
        // revocation; it does not turn a revoked HTTP read into a success.
        const [[row]] = await pool.execute("SELECT status, attempts FROM paper_jobs WHERE job_id = ?", [admission.body.job.id]);
        return { status: 200, body: { job: { ...admission.body.job, ...row } } };
      });
      if (job.status === "failed") return { ...admission, body: { job } };
      const prefix = job.kind === "leave" ? "leave-requests" : "document-requests";
      const result = await call(base, hr, "GET", `/api/${prefix}/${job.requestId}`);
      return { ...result, body: { ...result.body, job } };
    }
    const adminActor = await login(base, "admin", "admin");
    const employeeId = Number(primaryEmployee.employee_id);
    await persistCivilIdentity(pool, protection, employeeId, Number(hrUserRow.user_id), {
      firstNameAr: "سميرة", familyNameAr: "بن علي", firstNameLatin: "Samira", familyNameLatin: "Benali"
    });
    await persistCivilIdentity(pool, protection, otherEmployeeId, Number(hrUserRow.user_id), {
      firstNameAr: "مستخدم", familyNameAr: "آخر", firstNameLatin: "Other", familyNameLatin: "Employee"
    });

    const documentCatalog = await call(base, employee, "GET", "/api/document-types");
    const leaveCatalog = await call(base, employee, "GET", "/api/leave-types");
    assert.equal(documentCatalog.status, 200);
    assert.deepEqual(documentCatalog.body.types.filter(type => type.active).map(type => type.id).sort(), DOCUMENT_IDS.slice().sort());
    assert.equal(leaveCatalog.status, 200);
    assert.deepEqual(leaveCatalog.body.types.filter(type => type.active).map(type => type.id).sort(), LEAVE_IDS.slice().sort());
    assert.equal(documentCatalog.body.types.find(type => type.id === "formerWorkCertificate").templateKey, "work-certificate");
    assert.equal(leaveCatalog.body.types.find(type => type.id === "ministryMaternity").templateReviewRequired, true);
    assert.equal(leaveCatalog.body.types.find(type => type.id === "ministryExceptional").templateReviewRequired, true);

    const beforeInvalid = await requestCount(pool, "document_requests");
    const csrfRejected = await fetch(`${base}/api/document-requests`, { method: "POST",
      headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieHeader(employee.cookies) },
      body: JSON.stringify({ typeId: "workVisaAttestation", details: { purpose: "Should be rejected" } }) });
    assert.equal(csrfRejected.status, 403, "mutations require the session CSRF token");
    assert.equal(await requestCount(pool, "document_requests"), beforeInvalid, "CSRF rejection creates no request");
    const spoofed = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "workVisaAttestation", details: { purpose: "Visa processing", nin: "TEST-NIN-SPOOF" }
    });
    assert.equal(spoofed.status, 400);
    const controlled = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "workVisaAttestation", details: { purpose: "Visa\u0001processing" }
    });
    assert.equal(controlled.status, 400);
    const future = `${new Date().getUTCFullYear() + 5}-01-01`;
    const futureEvent = await call(base, employee, "POST", "/api/leave-requests", {
      typeId: "ministryBirth", startDate: "2098-01-01", endDate: "2098-01-01", details: { eventDate: future }
    });
    assert.equal(futureEvent.status, 400);
    assert.equal(await requestCount(pool, "document_requests"), beforeInvalid, "invalid details never create a request");

    const documentSubmissionKey = randomUUID();
    const keyedDocumentPayload = { typeId: "workVisaAttestation", details: { purpose: "Idempotent retry" } };
    const keyedDocumentSubmissions = await Promise.all([1, 2].map(() => call(base, employee, "POST",
      "/api/document-requests", keyedDocumentPayload, { "Idempotency-Key": documentSubmissionKey })));
    assert.deepEqual(keyedDocumentSubmissions.map(result => result.status).sort(), [200, 201],
      "same-actor concurrent retries return the created result");
    assert.equal(keyedDocumentSubmissions[0].body.request.id, keyedDocumentSubmissions[1].body.request.id);
    assert.equal(await requestCount(pool, "document_requests"), beforeInvalid + 1);
    assert.equal((await call(base, employee, "POST", "/api/document-requests",
      { ...keyedDocumentPayload, details: { purpose: "Changed payload" } },
      { "Idempotency-Key": documentSubmissionKey })).status, 409,
    "reusing a document submission key with a different payload conflicts");
    assert.equal((await call(base, employee, "POST", "/api/document-requests", keyedDocumentPayload,
      { "Idempotency-Key": documentSubmissionKey })).body.request.id, keyedDocumentSubmissions[0].body.request.id);
    await pool.execute("UPDATE document_catalog_types SET active = FALSE WHERE type_id = ?", [keyedDocumentPayload.typeId]);
    const retiredDocumentReplay = await call(base, employee, "POST", "/api/document-requests", keyedDocumentPayload,
      { "Idempotency-Key": documentSubmissionKey });
    assert.equal(retiredDocumentReplay.status, 200, "a committed retry replays after its catalog type is retired");
    assert.equal(retiredDocumentReplay.body.request.id, keyedDocumentSubmissions[0].body.request.id);
    await pool.execute("UPDATE document_catalog_types SET active = TRUE WHERE type_id = ?", [keyedDocumentPayload.typeId]);
    const otherActorKeyedSubmission = await call(base, other, "POST", "/api/document-requests", keyedDocumentPayload,
      { "Idempotency-Key": documentSubmissionKey });
    assert.equal(otherActorKeyedSubmission.status, 201, "idempotency keys are scoped to the authenticated actor");
    assert.notEqual(otherActorKeyedSubmission.body.request.id, keyedDocumentSubmissions[0].body.request.id);

    assert.equal((await call(base, employee, "POST", "/api/document-requests/1/issue", {
      paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
    })).status, 403, "employees cannot issue papers");

    const docSubmitted = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "workVisaAttestation", details: { purpose: "Visa processing confirmation" }
    });
    assert.equal(docSubmitted.status, 201);
    const documentRequestId = Number(docSubmitted.body.request.id);
    const [[docRow]] = await pool.execute(`SELECT employee_id, protected_details FROM document_requests
      WHERE document_request_id = ?`, [documentRequestId]);
    assert.equal(Number(docRow.employee_id), employeeId);
    assert.ok(docRow.protected_details);
    const protectedDocEnvelope = typeof docRow.protected_details === "string" ? JSON.parse(docRow.protected_details) : docRow.protected_details;
    assert.deepEqual(Object.keys(protectedDocEnvelope).sort(), ["ciphertext", "iv", "tag", "v"]);
    assert.equal(JSON.stringify(protectedDocEnvelope).includes("Visa processing confirmation"), false);
    assert.deepEqual(protection.decrypt(protectedDocEnvelope, { employeeId, section: "document-request", version: documentRequestId }),
      { details: { purpose: "Visa processing confirmation" } });

    const pendingIssue = await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
    });
    assert.equal(pendingIssue.status, 409, "a submitted request cannot be issued before RH approval");
    assert.equal(await requestCount(pool, "documents"), 0);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/take`)).status, 200);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/approve`)).status, 200);
    const noPaperFields = await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {});
    assert.equal(noPaperFields.status, 400, "required template data must be provided");
    const emptyPaperFields = await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "", employmentStart: "" }
    });
    assert.equal(emptyPaperFields.status, 400, "empty required template fields are rejected");
    const controlledPaperText = await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "Engineer\u0001", employmentStart: "2010-02-01" }
    });
    assert.equal(controlledPaperText.status, 400, "control characters remain invalid in source template fields");
    assert.equal(await requestCount(pool, "documents"), 0, "invalid text creates no artifact");
    assert.equal((await call(base, adminActor, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
    })).status, 403, "admin role cannot issue RH papers");
    pauseNextConversion = true;
    const conversionReady = new Promise(resolve => { conversionStarted = resolve; });
    const slowIssue = call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "Engineer-2", employmentStart: "2010-02-01" }
    });
    await conversionReady;
    const unrelatedRead = await call(base, employee, "GET", "/api/document-requests");
    assert.equal(unrelatedRead.status, 200, "a slow PDF conversion holds no database connection or request row lock");
    const competingIssue = await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "Engineer-2", employmentStart: "2010-02-01" }
    });
    assert.equal(competingIssue.status, 202, "a duplicate issuance attaches to the existing queued job");
    assert.equal(competingIssue.body.job.id, (await slowIssue).body.job.id);
    releaseConversion?.();
    const docIssued = await settleIssue(competingIssue);
    assert.equal(docIssued.status, 200);
    assert.equal(docIssued.body.request.status, "issued");
    const sourceDoc = await assertConvertedSource(paperConverter, "visa-attestation",
      ["Engineer-2", "Samira", "Benali", "01/02/2010"]);
    assert.equal(sourceDoc.metadata.templateVersion, 3);
    const cleanVisaTemplate = await readMinistryTemplate("visa-attestation");
    assert.equal(sourceDoc.metadata.sourceSha256,
      cleanVisaTemplate.specification.sourceSha256 || cleanVisaTemplate.specification.sha256);
    assert.equal(sourceDoc.metadata.renderedTemplateSha256, cleanVisaTemplate.specification.sha256,
      "rendered checksum identifies the clean template used for filling");
    const [[templateAudit]] = await pool.execute(`SELECT new_values FROM audit_logs
      WHERE action_type = 'GENERATE_DOCUMENT' AND entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?
      ORDER BY audit_id DESC LIMIT 1`, [documentRequestId]);
    const templateAuditValues = typeof templateAudit.new_values === "string" ? JSON.parse(templateAudit.new_values) : templateAudit.new_values;
    assert.equal(templateAuditValues.templateVersion, 3);
    assert.equal(templateAuditValues.sourceTemplate.sourceSha256, sourceDoc.metadata.sourceSha256);
    assert.equal(templateAuditValues.sourceTemplate.renderedTemplateSha256, sourceDoc.metadata.renderedTemplateSha256);
    assert.equal(templateAuditValues.sourceTemplate.mappingSha256, sourceDoc.metadata.mappingSha256);
    assert.equal(templateAuditValues.sourceTemplate.letterheadVersion, 2);
    assert.equal(templateAuditValues.sourceTemplate.printedReference, "handwritten");
    assert.equal(templateAuditValues.sourceTemplate.printedIssueDate, "handwritten");
    assert.match(templateAuditValues.sourceTemplate.letterheadSha256, /^[a-f\d]{64}$/u);
    const [[issuedDocument]] = await pool.execute(`SELECT d.document_id, f.protected_content, f.content
      FROM document_requests r JOIN documents d ON d.document_id = r.issued_document_id
      JOIN document_files f ON f.document_id = d.document_id WHERE r.document_request_id = ?`, [documentRequestId]);
    assert.equal(Number(issuedDocument.protected_content), 1);
    const documentId = Number(issuedDocument.document_id);
    const ownerInbox = await call(base, employee, "GET", "/api/notifications");
    assert.equal(ownerInbox.status, 200);
    const docReadyNotice = ownerInbox.body.notifications.find(item => item.entityType === "DOCUMENT_REQUEST" && item.entityId === documentRequestId);
    assert.ok(docReadyNotice, "document issuance creates a private paper-ready notification");
    assert.equal(Object.hasOwn(docReadyNotice, "details"), false);
    assert.equal((await call(base, other, "POST", `/api/notifications/${docReadyNotice.id}/read`, {})).status, 404,
      "another employee cannot mark this paper-ready notice as read");
    const employeeSignature = await call(base, employee, "POST", `/api/document-requests/${documentRequestId}/manual-signature`, { confirmed: true });
    assert.equal(employeeSignature.status, 403, "employees cannot record the physical signature");
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/manual-signature`, {})).status, 400,
      "RH must explicitly confirm signature and stamp");
    const noSignatureCsrf = await fetch(`${base}/api/document-requests/${documentRequestId}/manual-signature`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: base,
        Cookie: cookieHeader(hr.cookies) }, body: JSON.stringify({ confirmed: true }) });
    assert.equal(noSignatureCsrf.status, 403, "manual signature recording requires CSRF");
    assert.equal((await call(base, employee, "POST", `/api/notifications/${docReadyNotice.id}/read`, { unexpected: true })).status, 400,
      "notification read mutations reject unknown body fields");
    const missingNotificationBody = await fetch(`${base}/api/notifications/${docReadyNotice.id}/read`, {
      method: "POST", headers: { Origin: base, Cookie: cookieHeader(employee.cookies),
        "X-CSRF-Token": employee.csrfToken } });
    assert.equal(missingNotificationBody.status, 400, "notification read mutations reject a missing JSON body");
    const readNotice = await call(base, employee, "POST", `/api/notifications/${docReadyNotice.id}/read`, {});
    assert.equal(readNotice.status, 200);
    assert.ok(readNotice.body.notification.readAt);
    const docArtifactBeforeSignature = Buffer.from((await pool.execute(
      "SELECT content FROM document_files WHERE document_id = ?", [documentId]))[0][0].content);
    const adminSignature = await call(base, adminActor, "POST", `/api/document-requests/${documentRequestId}/manual-signature`, { confirmed: true });
    assert.equal(adminSignature.status, 403, "only RH may record the physical signature and stamp");
    const documentsAfterFirstIssue = await requestCount(pool, "documents");
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/issue`, {
      paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
    })).status, 409);
    assert.equal(await requestCount(pool, "documents"), documentsAfterFirstIssue, "a repeated document issue creates no second file");
    const ownerDownload = await call(base, employee, "GET", `/api/document-requests/${documentRequestId}/download`);
    assert.equal(ownerDownload.status, 200);
    assert.equal(ownerDownload.bytes.subarray(0, 4).toString("ascii"), "%PDF");
    assert.match(ownerDownload.bytes.toString("latin1"), /PDFKit/u,
      "tests download a PDFKit fixture after validating the filled DOCX source, not a fake Word conversion");
    assert.equal((await call(base, adminActor, "GET", `/api/document-requests/${documentRequestId}/download`)).status, 403,
      "non-RH admin cannot read the RH document download route");
    await pool.query(`CREATE TRIGGER fail_manual_signature_audit BEFORE INSERT ON audit_logs FOR EACH ROW
      BEGIN IF NEW.entity_type = 'DOCUMENT_REQUEST' AND NEW.action_type = 'UPDATE' AND
        NEW.description = 'RH declared the printed paper physically signed and stamped by DRH' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'integration test manual signature audit failure';
      END IF; END`);
    try {
      assert.equal((await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/manual-signature`, { confirmed: true })).status, 500);
      const [[unsignedDocument]] = await pool.execute(`SELECT manual_signed_at, manual_signed_by_user_id
        FROM documents WHERE document_id = ?`, [documentId]);
      assert.equal(unsignedDocument.manual_signed_at, null, "failed signature audit rolls back signature timestamp");
      assert.equal(unsignedDocument.manual_signed_by_user_id, null, "failed signature audit rolls back signer attribution");
    assert.equal(await countWorkflowActions(pool, "DOCUMENT_REQUEST", documentRequestId, "MANUAL_SIGNED"), 0,
        "failed signature audit rolls back workflow history");
    } finally {
      await pool.query("DROP TRIGGER fail_manual_signature_audit");
    }
    const manualSigned = await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/manual-signature`, { confirmed: true });
    assert.equal(manualSigned.status, 200);
    const [[signatureRecord]] = await pool.execute(`SELECT manual_signed_at, manual_signed_by_user_id
      FROM documents WHERE document_id = ?`, [documentId]);
    assert.ok(signatureRecord.manual_signed_at);
    assert.equal(Number(signatureRecord.manual_signed_by_user_id), Number(hrUserRow.user_id));
    assert.equal(await countWorkflowActions(pool, "DOCUMENT_REQUEST", documentRequestId, "MANUAL_SIGNED"), 1);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${documentRequestId}/manual-signature`, { confirmed: true })).status, 409,
      "manual signature cannot be recorded twice");
    const docArtifactAfterSignature = (await pool.execute("SELECT content FROM document_files WHERE document_id = ?", [documentId]))[0][0].content;
    assert.deepEqual(Buffer.from(docArtifactAfterSignature), docArtifactBeforeSignature,
      "manual signature records RH's physical action without altering the generated PDF");

    const readAuditCount = async (entityType, entityId) => {
      const [rows] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
        WHERE action_type = 'READ' AND entity_type = ? AND entity_id = ?`, [entityType, entityId]);
      return Number(rows[0].total);
    };
    const docReadBeforeCross = await readAuditCount("DOCUMENT", documentId);
    const crossDocumentGet = await call(base, other, "GET", `/api/document-requests/${documentRequestId}`);
    const crossDocumentDownload = await call(base, other, "GET", `/api/document-requests/${documentRequestId}/download`);
    assert.equal(crossDocumentGet.status, 404);
    assert.equal(crossDocumentDownload.status, 404);
    assert.equal(JSON.stringify(crossDocumentGet.body).includes("Samira"), false);
    assert.equal(JSON.stringify(crossDocumentGet.body).includes("employee-"), false);
    assert.equal(await readAuditCount("DOCUMENT", documentId), docReadBeforeCross, "cross-owner download is not audited as a successful read");
    const otherList = await call(base, other, "GET", "/api/document-requests");
    assert.equal(otherList.status, 200);
    assert.ok(!otherList.body.requests.some(request => Number(request.id) === documentRequestId));

    const fileBeforeTamper = Buffer.from(issuedDocument.content);
    const envelope = JSON.parse(fileBeforeTamper.toString("utf8"));
    const ciphertext = Buffer.from(envelope.ciphertext, "base64");
    ciphertext[0] ^= 1;
    envelope.ciphertext = ciphertext.toString("base64");
    await pool.execute("UPDATE document_files SET content = ? WHERE document_id = ?", [Buffer.from(JSON.stringify(envelope)), documentId]);
    const artifactAuditBefore = await readAuditCount("DOCUMENT", documentId);
    assert.equal((await call(base, employee, "GET", `/api/document-requests/${documentRequestId}/download`)).status, 500);
    assert.equal(await readAuditCount("DOCUMENT", documentId), artifactAuditBefore, "tampered protected PDF creates no successful READ audit");
    await pool.execute("UPDATE document_files SET content = ? WHERE document_id = ?", [fileBeforeTamper, documentId]);

    const detailAuditBefore = await readAuditCount("DOCUMENT_REQUEST", documentRequestId);
    await pool.execute("UPDATE document_requests SET protected_details = ? WHERE document_request_id = ?",
      [JSON.stringify({ v: 1, iv: "bad", tag: "bad", ciphertext: "bad" }), documentRequestId]);
    const tamperedDetails = await call(base, hr, "GET", `/api/document-requests/${documentRequestId}`);
    assert.equal(tamperedDetails.status, 500);
    assert.equal(await readAuditCount("DOCUMENT_REQUEST", documentRequestId), detailAuditBefore,
      "unauthenticated detail ciphertext creates no successful READ audit");
    await pool.execute("UPDATE document_requests SET protected_details = ? WHERE document_request_id = ?",
      [JSON.stringify(protectedDocEnvelope), documentRequestId]);

    const staleSubmitted = await call(base, employee, "POST", "/api/document-requests", { typeId: "installationMinutes" });
    assert.equal(staleSubmitted.status, 201);
    const staleIssue = await call(base, hr, "POST", `/api/document-requests/${staleSubmitted.body.request.id}/issue`, {
      paperData: { rank: "مهندس دولة", installationDate: "2010-02-01" }
    });
    assert.equal(staleIssue.status, 409);
    assert.equal(await requestCount(pool, "documents"), 1);

    const allocation = async (typeId, days) => call(base, hr, "POST", "/api/hr/leave-balances", {
      employeeNumber: "EMP-00128", typeId, year: 2098, allocatedDays: days, reason: "Integration test allocation"
    });
    assert.equal((await allocation("ministryAnnual", 10)).status, 200);
    assert.equal((await allocation("ministryAnnualAbroad", 10)).status, 200);
    const [[annualType]] = await pool.execute("SELECT leave_type_id FROM leave_type_catalog WHERE type_id = 'ministryAnnual'");
    const [[abroadType]] = await pool.execute("SELECT leave_type_id, balance_type_id FROM leave_type_catalog WHERE type_id = 'ministryAnnualAbroad'");
    assert.notEqual(Number(annualType.leave_type_id), Number(abroadType.leave_type_id));
    assert.equal(Number(abroadType.balance_type_id), Number(annualType.leave_type_id));
    const [balancesBeforeLeave] = await pool.execute(`SELECT * FROM leave_balances
      WHERE employee_id = ? AND year = 2098 AND leave_type_id = ?`, [employeeId, annualType.leave_type_id]);
    assert.equal(balancesBeforeLeave.length, 1, "annual and abroad allocations share one balance row");
    assert.equal(Number(balancesBeforeLeave[0].allocated_days), 10);
    const annualBalances = await call(base, employee, "GET", "/api/leave-balances");
    assert.equal(annualBalances.status, 200);
    assert.deepEqual(annualBalances.body.balances.filter(balance => balance.year === 2098 &&
      ["ministryAnnual", "ministryAnnualAbroad"].includes(balance.typeId)).map(balance => balance.typeId),
    ["ministryAnnual"], "the shared annual entitlement is listed once under its canonical type");

    async function submitLeave(typeId, startDate, endDate, details = {}, reason = "", headers = {}) {
      const result = await call(base, employee, "POST", "/api/leave-requests",
        { typeId, startDate, endDate, details, reason }, headers);
      assert.ok(result.status === 201 || (headers["Idempotency-Key"] && result.status === 200), JSON.stringify(result.body));
      return Number(result.body.request.id);
    }
    const leaveSubmissionKey = randomUUID();
    const keyedLeavePayload = { typeId: "ministryBirth", startDate: "2097-09-01", endDate: "2097-09-03",
      details: { eventDate: "2025-08-31" } };
    const leaveCountBeforeKeyed = await requestCount(pool, "leave_requests");
    const keyedLeaveIds = await Promise.all([1, 2].map(() => submitLeave(keyedLeavePayload.typeId,
      keyedLeavePayload.startDate, keyedLeavePayload.endDate, keyedLeavePayload.details, "", {
        "Idempotency-Key": leaveSubmissionKey
      })));
    assert.equal(keyedLeaveIds[0], keyedLeaveIds[1], "same-actor concurrent leave retries return one request");
    assert.equal(await requestCount(pool, "leave_requests"), leaveCountBeforeKeyed + 1);
    assert.equal((await call(base, employee, "POST", "/api/leave-requests",
      { ...keyedLeavePayload, details: { eventDate: "2025-08-30" } },
      { "Idempotency-Key": leaveSubmissionKey })).status, 409,
    "reusing a leave submission key with a different payload conflicts");
    await pool.execute("UPDATE leave_type_catalog SET active = FALSE WHERE type_id = ?", [keyedLeavePayload.typeId]);
    const retiredLeaveReplay = await call(base, employee, "POST", "/api/leave-requests", keyedLeavePayload,
      { "Idempotency-Key": leaveSubmissionKey });
    assert.equal(retiredLeaveReplay.status, 200, "a committed retry replays after its catalog type is retired");
    assert.equal(retiredLeaveReplay.body.request.id, keyedLeaveIds[0]);
    await pool.execute("UPDATE leave_type_catalog SET active = TRUE WHERE type_id = ?", [keyedLeavePayload.typeId]);
    async function approveLeave(id) {
      const result = await call(base, hr, "POST", `/api/leave-requests/${id}/approve`, {});
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return result.body.request;
    }
    async function issueLeave(id, body) {
      return settleIssue(await call(base, hr, "POST", `/api/leave-requests/${id}/issue`, body));
    }
    const abroadId = await submitLeave("ministryAnnualAbroad", "2098-06-01", "2098-06-04");
    await approveLeave(abroadId);
    const abroadIssued = await issueLeave(abroadId, { paperData: paperDataForAnnual });
    assert.equal(abroadIssued.status, 200);
    const leaveInbox = await call(base, employee, "GET", "/api/notifications");
    assert.ok(leaveInbox.body.notifications.some(item => item.entityType === "LEAVE_REQUEST" && item.entityId === abroadId),
      "leave paper issuance creates a private paper-ready notification");
    const abroadDownload = await call(base, employee, "GET", `/api/leave-requests/${abroadId}/download`);
    assert.equal(abroadDownload.status, 200);
    assert.equal(abroadDownload.bytes.subarray(0, 4).toString("ascii"), "%PDF");
    const [abroadFiles] = await pool.execute(`SELECT d.document_id, f.protected_content, f.content
      FROM leave_request_documents ld JOIN documents d ON d.document_id = ld.document_id
      JOIN document_files f ON f.document_id = d.document_id WHERE ld.leave_request_id = ?`, [abroadId]);
    assert.equal(abroadFiles.length, 1);
    assert.equal(Number(abroadFiles[0].protected_content), 1);
    const abroadDocumentId = Number(abroadFiles[0].document_id);
    const documentContentBeforeSwap = Buffer.from(fileBeforeTamper);
    const abroadContentBeforeSwap = Buffer.from(abroadFiles[0].content);
    await pool.execute("UPDATE document_files SET content = ? WHERE document_id = ?", [abroadContentBeforeSwap, documentId]);
    await pool.execute("UPDATE document_files SET content = ? WHERE document_id = ?", [documentContentBeforeSwap, abroadDocumentId]);
    const documentReadBeforeSwap = await readAuditCount("DOCUMENT", documentId);
    const abroadReadBeforeSwap = await readAuditCount("DOCUMENT", abroadDocumentId);
    assert.equal((await call(base, employee, "GET", `/api/document-requests/${documentRequestId}/download`)).status, 500);
    assert.equal((await call(base, employee, "GET", `/api/leave-requests/${abroadId}/download`)).status, 500);
    assert.equal(await readAuditCount("DOCUMENT", documentId), documentReadBeforeSwap);
    assert.equal(await readAuditCount("DOCUMENT", abroadDocumentId), abroadReadBeforeSwap);
    await pool.execute("UPDATE document_files SET content = ? WHERE document_id = ?", [documentContentBeforeSwap, documentId]);
    await pool.execute("UPDATE document_files SET content = ? WHERE document_id = ?", [abroadContentBeforeSwap, abroadDocumentId]);
    assert.equal((await issueLeave(abroadId, { paperData: paperDataForAnnual })).status, 409);
    const crossLeaveDownload = await call(base, other, "GET", `/api/leave-requests/${abroadId}/download`);
    assert.equal(crossLeaveDownload.status, 404);

    const annualId = await submitLeave("ministryAnnual", "2098-07-01", "2098-07-03");
    await approveLeave(annualId);
    pauseNextConversion = true;
    const leaveConversionReady = new Promise(resolve => { conversionStarted = resolve; });
    const slowLeaveIssue = issueLeave(annualId, { paperData: paperDataForAnnual });
    await leaveConversionReady;
    assert.equal((await call(base, employee, "GET", "/api/leave-requests")).status, 200,
      "a slow leave paper conversion holds no database connection or request row lock");
    const competingLeaveIssue = await call(base, hr, "POST", `/api/leave-requests/${annualId}/issue`, { paperData: paperDataForAnnual });
    assert.equal(competingLeaveIssue.status, 202);
    releaseConversion?.();
    const firstLeaveResult = await slowLeaveIssue;
    assert.equal(firstLeaveResult.status, 200);
    assert.equal(firstLeaveResult.body.job.id, competingLeaveIssue.body.job.id,
      "both issuers observe one job and one generated paper");
    const [[sharedBalance]] = await pool.execute(`SELECT allocated_days, used_days FROM leave_balances
      WHERE employee_id = ? AND year = 2098 AND leave_type_id = ?`, [employeeId, annualType.leave_type_id]);
    assert.equal(Number(sharedBalance.allocated_days), 10);
    assert.equal(Number(sharedBalance.used_days), 7, "annual abroad and domestic requests charge the same pool once");
    const [annualBalanceRows] = await pool.execute(`SELECT leave_balance_id FROM leave_balances
      WHERE employee_id = ? AND year = 2098 AND leave_type_id IN (?, ?)`,
    [employeeId, annualType.leave_type_id, abroadType.leave_type_id]);
    assert.equal(annualBalanceRows.length, 1, "no second leave balance is created for annual abroad");

    const shortBirth = await call(base, employee, "POST", "/api/leave-requests", {
      typeId: "ministryBirth", startDate: "2097-10-01", endDate: "2097-10-02", details: { eventDate: "2025-09-30" }
    });
    assert.equal(shortBirth.status, 400, "fixed three-day source templates reject invalid periods on submission");
    const tamperedBirthId = await submitLeave("ministryBirth", "2097-10-01", "2097-10-03", { eventDate: "2025-09-30" });
    await pool.execute("UPDATE leave_requests SET end_date = '2097-10-02' WHERE leave_request_id = ?", [tamperedBirthId]);
    const tamperedDecision = await call(base, hr, "POST", `/api/leave-requests/${tamperedBirthId}/approve`, {});
    assert.equal(tamperedDecision.status, 409, "RH decision rechecks the source duration for legacy or altered requests");
    const filesBeforeShortBirth = await requestCount(pool, "documents");
    assert.equal((await issueLeave(tamperedBirthId, { paperData: paperDataForAnnual })).status, 409,
      "a request rejected by the duration guard cannot be issued");
    assert.equal(await requestCount(pool, "documents"), filesBeforeShortBirth);

    const deathId = await submitLeave("ministryDeath", "2097-10-14", "2097-10-16",
      { eventDate: "2025-10-13", relationship: "parent" });
    await approveLeave(deathId);
    const hrDeathView = await call(base, hr, "GET", `/api/leave-requests/${deathId}`);
    assert.ok(hrDeathView.body.request.issueFields.some(field => field.key === "relationship"),
      "the death template exposes the relationship source field to RH");
    const deathPaper = { paperData: { ...paperDataForAnnual, relationship: "والد" } };
    assert.equal((await issueLeave(deathId, deathPaper)).status, 200,
      "the death source can be issued for its fixed three-day period when relationship is supplied");
    await assertConvertedSource(paperConverter, "death-leave", ["والد"]);

    const maternityId = await submitLeave("ministryMaternity", "2098-09-01", "2099-01-28", { medicalCertificateDate: "2025-01-02" });
    await approveLeave(maternityId);
    const hrMaternityView = await call(base, hr, "GET", `/api/leave-requests/${maternityId}`);
    assert.equal(hrMaternityView.body.request.paperData.medicalCertificateDate, "2025-01-02",
      "RH can verify a prefilled certificate date without entering the employee's supplied date again");
    const employeeMaternityView = await call(base, employee, "GET", `/api/leave-requests/${maternityId}`);
    assert.equal(employeeMaternityView.status, 200);
    assert.equal(Object.hasOwn(employeeMaternityView.body.request, "paperData"), false,
      "employee leave reads never expose issuance paperData");
    assert.equal(Object.hasOwn(employeeMaternityView.body.request, "issueFields"), false,
      "employee leave reads never expose RH-only issuance fields");
    assert.equal(JSON.stringify(employeeMaternityView.body).includes("doctorName"), false);
    assert.equal(JSON.stringify(employeeMaternityView.body).includes("diagnosis"), false);
    const maternityFields = hrMaternityView.body.request.issueFields.map(field => field.key);
    for (const key of Object.keys(medicalPaperData)) assert.ok(maternityFields.includes(key), `maternity source requires ${key}`);
    assert.equal(hrMaternityView.body.request.days, 150, "maternity dates match the source grant of 150 days; its conflicting 98-day recital remains for RH review");
    const maternityPaper = { paperData: medicalPaperData };
    assert.equal((await issueLeave(maternityId, maternityPaper)).status, 400, "maternity requires explicit template review");
    const maternityIssued = await issueLeave(maternityId, { ...maternityPaper, templateReviewConfirmed: true });
    assert.equal(maternityIssued.status, 200);
    await assertConvertedSource(paperConverter, "maternity-leave", ["150", medicalPaperData.doctorName, "MED-TEST-1",
      medicalPaperData.medicalSource, "DEC-TEST-MED", medicalPaperData.coveredEmployeeCategory]);

    const sensitiveReason = "Confidential diagnosis details for privacy test";
    const sickId = await submitLeave("ministrySick", "2099-02-01", "2099-02-02", {}, sensitiveReason);
    const [[savedSickRequest]] = await pool.execute(`SELECT reason, protected_details FROM leave_requests
      WHERE leave_request_id = ?`, [sickId]);
    assert.equal(savedSickRequest.reason, null, "new ministry leave reasons are never stored in plaintext");
    assert.deepEqual(protection.decrypt(savedSickRequest.protected_details,
      { employeeId, section: "leave-request", version: sickId }), { details: {}, reason: sensitiveReason });
    const sickOwnerView = await call(base, employee, "GET", `/api/leave-requests/${sickId}`);
    assert.equal(sickOwnerView.status, 200);
    assert.equal(sickOwnerView.body.request.reason, sensitiveReason,
      "the owner still receives their protected reason after authenticated decryption");
    await approveLeave(sickId);
    const sickDetail = await call(base, hr, "GET", `/api/leave-requests/${sickId}`);
    for (const key of Object.keys(medicalPaperData)) assert.ok(sickDetail.body.request.issueFields.some(field => field.key === key), `sick source requires ${key}`);
    const sickIssued = await issueLeave(sickId, { paperData: medicalPaperData });
    assert.equal(sickIssued.status, 200);
    await assertConvertedSource(paperConverter, "sick-leave", [medicalPaperData.doctorName, "MED-TEST-1",
      medicalPaperData.medicalSource, "DEC-TEST-MED", medicalPaperData.coveredEmployeeCategory]);
    const sickNotification = (await call(base, employee, "GET", "/api/notifications")).body.notifications.find(item =>
      item.entityType === "LEAVE_REQUEST" && item.entityId === sickId);
    assert.ok(sickNotification);
    const sickManualSignature = await call(base, hr, "POST", `/api/leave-requests/${sickId}/manual-signature`, { confirmed: true });
    assert.equal(sickManualSignature.status, 200, "RH can record a physically signed and stamped leave paper");
    const [[sickDocument]] = await pool.execute(`SELECT d.document_id, d.manual_signed_at, d.manual_signed_by_user_id
      FROM leave_request_documents ld JOIN documents d ON d.document_id = ld.document_id
      WHERE ld.leave_request_id = ?`, [sickId]);
    assert.ok(sickDocument.manual_signed_at);
    assert.equal(Number(sickDocument.manual_signed_by_user_id), Number(hrUserRow.user_id));
    const [[issuedSickEnvelope]] = await pool.execute("SELECT protected_details FROM leave_requests WHERE leave_request_id = ?", [sickId]);
    const issuedSickPayload = protection.decrypt(issuedSickEnvelope.protected_details,
      { employeeId, section: "leave-request", version: sickId });
    assert.equal(issuedSickPayload.reason, sensitiveReason,
      "issuing the paper preserves the encrypted reason envelope");

    const revokedIssueId = await submitLeave("ministrySick", "2099-02-10", "2099-02-11");
    await approveLeave(revokedIssueId);
    const documentCountBeforeRevokedIssue = await requestCount(pool, "documents");
    const [[generatedAuditBeforeRevokedIssue]] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
      WHERE action_type = 'GENERATE_DOCUMENT' AND entity_type = 'LEAVE_REQUEST' AND entity_id = ?`, [revokedIssueId]);
    pauseNextConversion = true;
    const revokedConversionReady = new Promise(resolve => { conversionStarted = resolve; });
    const staleSessionIssue = issueLeave(revokedIssueId, { paperData: medicalPaperData });
    await revokedConversionReady;
    await pool.execute("DELETE FROM portal_sessions WHERE user_id = ?", [hrUserRow.user_id]);
    releaseConversion?.();
    const revokedResult = await staleSessionIssue;
    assert.equal(revokedResult.status, 202);
    assert.equal(revokedResult.body.job.status, "failed", "RH session revocation during conversion blocks final commit");
    assert.equal((await call(base, hr, "GET", `/api/paper-jobs/${revokedResult.body.job.id}`)).status, 401);
    assert.equal(await requestCount(pool, "documents"), documentCountBeforeRevokedIssue,
      "revoked issuance creates no document or PDF rows");
    const [[revokedRequest]] = await pool.execute("SELECT status FROM leave_requests WHERE leave_request_id = ?", [revokedIssueId]);
    assert.equal(revokedRequest.status, "APPROVED");
    const [[revokedPaper]] = await pool.execute("SELECT COUNT(*) AS total FROM leave_request_documents WHERE leave_request_id = ?", [revokedIssueId]);
    assert.equal(Number(revokedPaper.total), 0);
    const [[generatedAuditAfterRevokedIssue]] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
      WHERE action_type = 'GENERATE_DOCUMENT' AND entity_type = 'LEAVE_REQUEST' AND entity_id = ?`, [revokedIssueId]);
    assert.equal(Number(generatedAuditAfterRevokedIssue.total), Number(generatedAuditBeforeRevokedIssue.total),
      "revoked issuance creates no success audit");
    Object.assign(hr, await login(base, "rh@example.com", "rhrh"));

    const exceptionalId = await submitLeave("ministryExceptional", "2099-03-01", "2099-03-02");
    await approveLeave(exceptionalId);
    const incompleteExceptional = await issueLeave(exceptionalId, { paperData: { rank: "مهندس دولة" } });
    assert.equal(incompleteExceptional.status, 400, "required template data is validated before review confirmation");
    const exceptionalMissingReview = await issueLeave(exceptionalId, { paperData: paperDataForAnnual });
    assert.equal(exceptionalMissingReview.status, 400, "generic exceptional form requires explicit template review");
    const docsBeforeExceptional = await requestCount(pool, "documents");
    const exceptionalIssued = await issueLeave(exceptionalId, { paperData: paperDataForAnnual, templateReviewConfirmed: true });
    assert.equal(exceptionalIssued.status, 202);
    assert.equal(exceptionalIssued.body.job.status, "failed", "RH acknowledgement cannot make the unfinished generic source usable");
    assert.equal(await requestCount(pool, "documents"), docsBeforeExceptional,
      "the unusable generic template creates no document even after acknowledgement");
    assert.equal(await countWorkflowActions(pool, "LEAVE_REQUEST", exceptionalId, "ISSUED"), 0,
      "an unissuable generic source records no issuance workflow action");
    const [annualFiles] = await pool.execute(`SELECT document_id FROM leave_request_documents
      WHERE leave_request_id = ?`, [maternityId]);
    assert.equal(annualFiles.length, 1);

    const [[savedDocDetails]] = await pool.execute("SELECT protected_details FROM document_requests WHERE document_request_id = ?", [documentRequestId]);
    const [[savedDocFile]] = await pool.execute("SELECT content FROM document_files WHERE document_id = ?", [documentId]);
    const [[workflow]] = await pool.execute(`SELECT COUNT(*) AS total FROM workflow_actions
      WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?`, [documentRequestId]);
    assert.equal(Number(workflow.total), 5, "document transition and manual signature history is append-only");
    const [leaveWorkflow] = await pool.execute(`SELECT COUNT(*) AS total FROM workflow_actions
      WHERE entity_type = 'LEAVE_REQUEST' AND entity_id IN (?, ?, ?, ?, ?, ?)`,
    [abroadId, annualId, maternityId, exceptionalId, tamperedBirthId, deathId]);
    assert.equal(Number(leaveWorkflow[0].total), 15, "approved, issued, and rejected-duration leave history remains complete");
    const [issueAudits] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
      WHERE action_type = 'GENERATE_DOCUMENT' AND entity_type = 'LEAVE_REQUEST' AND entity_id IN (?, ?, ?, ?, ?)`,
    [abroadId, annualId, maternityId, exceptionalId, deathId]);
    assert.equal(Number(issueAudits[0].total), 4);

    const rollbackDoc = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "workVisaAttestation", details: { purpose: "Issue rollback test" }
    });
    assert.equal(rollbackDoc.status, 201);
    const rollbackDocId = Number(rollbackDoc.body.request.id);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${rollbackDocId}/take`)).status, 200);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${rollbackDocId}/approve`)).status, 200);
    const rollbackLeaveId = await submitLeave("ministryMarriage", "2099-05-01", "2099-05-03");
    await approveLeave(rollbackLeaveId);
    const workflowCount = async (entityType, entityId) => {
      const [rows] = await pool.execute(`SELECT COUNT(*) AS total FROM workflow_actions
        WHERE entity_type = ? AND entity_id = ?`, [entityType, entityId]);
      return Number(rows[0].total);
    };
    const generatedAuditCount = async (entityType, entityId) => {
      const [rows] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
        WHERE action_type = 'GENERATE_DOCUMENT' AND entity_type = ? AND entity_id = ?`, [entityType, entityId]);
      return Number(rows[0].total);
    };
    const rollbackCounts = {
      documents: await requestCount(pool, "documents"), files: await requestCount(pool, "document_files"),
      links: await requestCount(pool, "leave_request_documents")
    };
    const rollbackDocWorkflow = await workflowCount("DOCUMENT_REQUEST", rollbackDocId);
    const rollbackLeaveWorkflow = await workflowCount("LEAVE_REQUEST", rollbackLeaveId);
    await pool.query(`CREATE TRIGGER fail_ministry_generate_audit BEFORE INSERT ON audit_logs FOR EACH ROW
      BEGIN IF NEW.action_type = 'GENERATE_DOCUMENT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'integration test audit failure';
      END IF; END`);
    try {
      const failedDocIssue = await settleIssue(await call(base, hr, "POST", `/api/document-requests/${rollbackDocId}/issue`, {
        paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
      }));
      assert.equal(failedDocIssue.status, 202);
      assert.equal(failedDocIssue.body.job.status, "failed");
      const failedLeaveIssue = await issueLeave(rollbackLeaveId, { paperData: paperDataForAnnual });
      assert.equal(failedLeaveIssue.status, 202);
      assert.equal(failedLeaveIssue.body.job.status, "failed");
      assert.equal(await requestCount(pool, "documents"), rollbackCounts.documents,
        "failed generation audit rolls back inserted document rows");
      assert.equal(await requestCount(pool, "document_files"), rollbackCounts.files,
        "failed generation audit rolls back stored file artifacts");
      assert.equal(await requestCount(pool, "leave_request_documents"), rollbackCounts.links,
        "failed generation audit rolls back leave-to-document links");
      assert.equal(await workflowCount("DOCUMENT_REQUEST", rollbackDocId), rollbackDocWorkflow,
        "failed document audit rolls back workflow history");
      assert.equal(await workflowCount("LEAVE_REQUEST", rollbackLeaveId), rollbackLeaveWorkflow,
        "failed leave audit rolls back workflow history");
      assert.equal(await generatedAuditCount("DOCUMENT_REQUEST", rollbackDocId), 0);
      assert.equal(await generatedAuditCount("LEAVE_REQUEST", rollbackLeaveId), 0);
      const [[docState]] = await pool.execute("SELECT status, issued_document_id FROM document_requests WHERE document_request_id = ?", [rollbackDocId]);
      const [[leaveState]] = await pool.execute("SELECT status FROM leave_requests WHERE leave_request_id = ?", [rollbackLeaveId]);
      assert.equal(docState.status, "APPROVED");
      assert.equal(docState.issued_document_id, null);
      assert.equal(leaveState.status, "APPROVED");
    } finally {
      await pool.query("DROP TRIGGER fail_ministry_generate_audit");
    }

    const notifyRollbackCounts = {
      documents: await requestCount(pool, "documents"), files: await requestCount(pool, "document_files"),
      links: await requestCount(pool, "leave_request_documents"), notifications: await requestCount(pool, "paper_notifications"),
      attestations: await requestCount(pool, "attestations")
    };
    const notifyRollbackDocWorkflow = await workflowCount("DOCUMENT_REQUEST", rollbackDocId);
    const notifyRollbackLeaveWorkflow = await workflowCount("LEAVE_REQUEST", rollbackLeaveId);
    await pool.query(`CREATE TRIGGER fail_paper_notification_audit BEFORE INSERT ON audit_logs FOR EACH ROW
      BEGIN IF NEW.entity_type = 'PAPER_NOTIFICATION' AND NEW.action_type = 'CREATE' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'integration test notification audit failure';
      END IF; END`);
    try {
      const failedDocNotification = await settleIssue(await call(base, hr, "POST", `/api/document-requests/${rollbackDocId}/issue`, {
        paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
      }));
      assert.equal(failedDocNotification.status, 202);
      assert.equal(failedDocNotification.body.job.status, "failed");
      const failedLeaveNotification = await issueLeave(rollbackLeaveId, { paperData: paperDataForAnnual });
      assert.equal(failedLeaveNotification.status, 202);
      assert.equal(failedLeaveNotification.body.job.status, "failed");
      assert.equal(await requestCount(pool, "documents"), notifyRollbackCounts.documents,
        "notification audit failure rolls back generated document rows");
      assert.equal(await requestCount(pool, "document_files"), notifyRollbackCounts.files,
        "notification audit failure rolls back generated PDF files");
      assert.equal(await requestCount(pool, "leave_request_documents"), notifyRollbackCounts.links,
        "notification audit failure rolls back leave paper links");
      assert.equal(await requestCount(pool, "paper_notifications"), notifyRollbackCounts.notifications,
        "notification audit failure rolls back the notification insert");
      assert.equal(await requestCount(pool, "attestations"), notifyRollbackCounts.attestations,
        "notification audit failure rolls back related attestation rows");
      assert.equal(await workflowCount("DOCUMENT_REQUEST", rollbackDocId), notifyRollbackDocWorkflow);
      assert.equal(await workflowCount("LEAVE_REQUEST", rollbackLeaveId), notifyRollbackLeaveWorkflow);
      const [[docStateAfterNotificationFailure]] = await pool.execute(
        "SELECT status, issued_document_id FROM document_requests WHERE document_request_id = ?", [rollbackDocId]);
      const [[leaveStateAfterNotificationFailure]] = await pool.execute(
        "SELECT status FROM leave_requests WHERE leave_request_id = ?", [rollbackLeaveId]);
      assert.equal(docStateAfterNotificationFailure.status, "APPROVED");
      assert.equal(docStateAfterNotificationFailure.issued_document_id, null);
      assert.equal(leaveStateAfterNotificationFailure.status, "APPROVED");
    } finally {
      await pool.query("DROP TRIGGER fail_paper_notification_audit");
    }

    const noKeyRequest = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "workVisaAttestation", details: { purpose: "Protection outage check" }
    });
    assert.equal(noKeyRequest.status, 201);
    const noKeyRequestId = Number(noKeyRequest.body.request.id);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${noKeyRequestId}/take`)).status, 200);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${noKeyRequestId}/approve`)).status, 200);
    const documentCountBeforeNoKey = await requestCount(pool, "documents");
    const requestCountBeforeNoKey = await requestCount(pool, "document_requests");
    const leaveCountBeforeNoKey = await requestCount(pool, "leave_requests");

    await closePortal(portal);
    ({ server: portal, base } = await startPortal(pool, null, paperConverter));
    const noKeySubmission = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "workVisaAttestation", details: { purpose: "Must not persist without protection" }
    });
    assert.equal(noKeySubmission.status, 503, "protected requests fail closed without the encryption key");
    assert.equal(await requestCount(pool, "document_requests"), requestCountBeforeNoKey,
      "no-key submission does not persist an unprotected request");
    const noKeyLeave = await call(base, employee, "POST", "/api/leave-requests", {
      typeId: "ministrySick", startDate: "2098-12-04", endDate: "2098-12-04",
      reason: "Sensitive reason cannot be persisted without protection"
    });
    assert.equal(noKeyLeave.status, 503, "ministry leave reasons fail closed without the encryption key");
    assert.equal(await requestCount(pool, "leave_requests"), leaveCountBeforeNoKey,
      "no-key ministry leave submission does not persist a request");
    const noKeyIssue = await call(base, hr, "POST", `/api/document-requests/${noKeyRequestId}/issue`, {
      paperData: { rank: "Engineer", employmentStart: "2010-02-01" }
    });
    assert.equal(noKeyIssue.status, 503, "protected issuance fails closed without the encryption key");
    assert.equal(await requestCount(pool, "documents"), documentCountBeforeNoKey,
      "no-key issuance creates no document");
    const [[noKeyStatus]] = await pool.execute("SELECT status FROM document_requests WHERE document_request_id = ?", [noKeyRequestId]);
    assert.equal(noKeyStatus.status, "APPROVED", "no-key issuance does not advance workflow state");
    await closePortal(portal);
    await pool.end();
    pool = mysql.createPool({ ...config, database: schemaName, timezone: "Z", connectionLimit: 6 });
    ({ server: portal, base } = await startPortal(pool, protection, paperConverter));
    const restoredSession = await call(base, employee, "GET", "/api/auth/session");
    assert.equal(restoredSession.status, 200, "authenticated session survives a server restart");
    assert.equal(restoredSession.body.user.username, "employee@example.com");
    const restoredDoc = await call(base, hr, "GET", `/api/document-requests/${documentRequestId}`);
    assert.equal(restoredDoc.status, 200);
    assert.deepEqual(restoredDoc.body.request.details, { purpose: "Visa processing confirmation" });
    assert.ok(restoredDoc.body.request.history.some(item => item.action === "manualSignatureRecorded"),
      "manual signature history survives restart");
    const [[restoredSignature]] = await pool.execute("SELECT manual_signed_at, manual_signed_by_user_id FROM documents WHERE document_id = ?", [documentId]);
    assert.ok(restoredSignature.manual_signed_at);
    assert.equal(Number(restoredSignature.manual_signed_by_user_id), Number(hrUserRow.user_id));
    const restoredInbox = await call(base, employee, "GET", "/api/notifications");
    const restoredDocNotice = restoredInbox.body.notifications.find(item => item.id === docReadyNotice.id);
    assert.ok(restoredDocNotice);
    assert.equal(restoredDocNotice.readAt, readNotice.body.notification.readAt,
      "notification read state survives restart");
    const restoredDownload = await call(base, employee, "GET", `/api/document-requests/${documentRequestId}/download`);
    assert.equal(restoredDownload.status, 200);
    assert.equal(restoredDownload.bytes.subarray(0, 4).toString("ascii"), "%PDF");
    const restoredLeaveDownload = await call(base, employee, "GET", `/api/leave-requests/${abroadId}/download`);
    assert.equal(restoredLeaveDownload.status, 200);
    assert.equal(restoredLeaveDownload.bytes.subarray(0, 4).toString("ascii"), "%PDF");
    const restoredSickRequest = await call(base, employee, "GET", `/api/leave-requests/${sickId}`);
    assert.equal(restoredSickRequest.status, 200);
    assert.equal(restoredSickRequest.body.request.reason, sensitiveReason,
      "the protected reason survives restart and remains available to its owner");
    const [[restoredSickSignature]] = await pool.execute("SELECT manual_signed_at, manual_signed_by_user_id FROM documents WHERE document_id = ?",
      [sickDocument.document_id]);
    assert.ok(restoredSickSignature.manual_signed_at, "leave signature attribution survives restart");
    assert.equal(Number(restoredSickSignature.manual_signed_by_user_id), Number(hrUserRow.user_id));
    const restoredSickNotice = restoredInbox.body.notifications.find(item => item.entityType === "LEAVE_REQUEST" && item.entityId === sickId);
    assert.ok(restoredSickNotice, "leave paper-ready notification survives restart");
    assert.ok(savedDocDetails.protected_details);
    assert.ok(savedDocFile.content.length > 0);
    // A fresh issuance also resolves saved career fields inside its transaction,
    // even when the client sends no paperData. Only the selected employee is read.
    const savedCareer = {
      initial: { recruitmentGrade: "مهندس دولة", recruitmentStartDate: "2012-01-01",
        recruitmentDecisionNumber: "REC-1", recruitmentDecisionDate: "2012-01-01" },
      current: { currentGrade: "مهندس دولة", gradeDecisionNumber: "REC-2",
        gradeDecisionDate: "2020-01-01", gradeEffectiveDate: "2020-01-02" }
    };
    for (const [section, values] of Object.entries(savedCareer)) {
      await pool.execute(`INSERT INTO employee_career_records
        (employee_id, section, version, encrypted_payload, updated_by_user_id) VALUES (?, ?, 1, ?, ?)`,
      [employeeId, section, protection.encrypt(values, { employeeId, section, version: 1 }), hrUserRow.user_id]);
    }
    const prefilledSubmission = await call(base, employee, "POST", "/api/document-requests", {
      typeId: "employmentDeclaration", details: {}
    });
    assert.equal(prefilledSubmission.status, 201);
    const prefilledId = prefilledSubmission.body.request.id;
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${prefilledId}/take`)).status, 200);
    assert.equal((await call(base, hr, "POST", `/api/document-requests/${prefilledId}/approve`)).status, 200);
    const prefilledDetail = await call(base, hr, "GET", `/api/document-requests/${prefilledId}`);
    assert.deepEqual(prefilledDetail.body.request.paperData, { rank: "مهندس دولة", employmentStart: "2012-01-01" });
    const prefilledIssued = await settleIssue(await call(base, hr, "POST", `/api/document-requests/${prefilledId}/issue`, {}));
    assert.equal(prefilledIssued.status, 200, "issuance resolves saved fields without client resubmission");
    assert.equal((await call(base, other, "GET", `/api/document-requests/${prefilledId}/download`)).status, 404);
    const [[prefilledRow]] = await pool.execute("SELECT protected_details FROM document_requests WHERE document_request_id = ?", [prefilledId]);
    assert.deepEqual(protection.decrypt(prefilledRow.protected_details,
      { employeeId, section: "document-request", version: prefilledId }).paperData,
    { rank: "مهندس دولة", employmentStart: "2012-01-01" }, "resolved fields are stored encrypted with issuance");
  } finally {
    try {
      await closePortal(portal);
      if (pool) await pool.end();
    } finally {
      try {
        await admin.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
      } finally {
        await admin.end();
      }
    }
  }
});
