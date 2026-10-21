import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import mysql from "mysql2/promise";
import test from "node:test";
import { waitForPaperJob } from "./support/paper-jobs.mjs";
import { unzipSync, strFromU8 } from "fflate";
import { migrate } from "../server/db/migrate.mjs";
import { createPortalServer } from "../server/server.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = Object.values(config).some(value => value === undefined);
test("admin provisioning and versioned template issuance are authorized, audited, durable and employee-bound", {
  skip: missing ? "Set TEST_DB_* for a disposable MySQL server; .env is never loaded" : false
}, async () => {
  const schema = `spe_admin_test_${randomBytes(10).toString("hex")}`;
  assert.match(schema, /^spe_admin_test_[a-f0-9]{20}$/u);
  const root = await mysql.createConnection(config);
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  let pool, server, base, renderedXml = "";
  const converter = async docx => {
    renderedXml = strFromU8(unzipSync(docx)["word/document.xml"]);
    return Buffer.from(`%PDF-1.4\n${createHash("sha256").update(renderedXml).digest("hex")}`);
  };
  async function start() {
    server = await createPortalServer({ database: pool, seedDemo: true, personnelProtection: protection, paperConverter: converter, logger() {} });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); base = `http://127.0.0.1:${server.address().port}`;
  }
  async function stop() { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
  const headersFor = actor => ({ Cookie: [...actor.cookies].map(([key, value]) => `${key}=${value}`).join("; ") });
  function remember(actor, response) {
    for (const cookie of response.headers.getSetCookie()) {
      const first = cookie.split(";", 1)[0], split = first.indexOf("="); actor.cookies.set(first.slice(0, split), first.slice(split + 1));
    }
  }
  async function call(actor, method, path, body, overrides = {}) {
    const response = await fetch(`${base}${path}`, { method, headers: { ...headersFor(actor),
      ...(method === "GET" ? {} : { Origin: base, "X-CSRF-Token": actor.csrfToken, "Content-Type": "application/json" }), ...overrides },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    remember(actor, response);
    const payload = response.headers.get("content-type")?.includes("application/pdf") ? Buffer.from(await response.arrayBuffer()) : await response.json();
    return { status: response.status, body: payload };
  }
  async function login(username, password) {
    const actor = { cookies: new Map() };
    const response = await fetch(`${base}/api/auth/session`); remember(actor, response); actor.csrfToken = (await response.json()).csrfToken;
    const result = await call(actor, "POST", "/api/auth/login", { username, password });
    assert.equal(result.status, 200, JSON.stringify(result.body)); actor.csrfToken = result.body.csrfToken; actor.user = result.body.user; return actor;
  }
  try {
    await root.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...config, database: schema, timezone: "Z", connectionLimit: 8 });
    await migrate(pool); await start();
    const admin = await login("admin", "admin"), hr = await login("rh@example.com", "rhrh"), other = await login("employee@example.com", "employee");
    const [[actor]] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
    const employeeIds = [];
    for (let index = 1; index <= 5; index++) {
      const [created] = await pool.execute(`INSERT INTO employees (employee_number, first_name, last_name, date_of_birth, email)
        VALUES (?, 'Synthetic', ?, '1990-01-02', ?)`, [`ADMIN-TEST-${index}`, `Person${index}`, `synthetic${index}@example.test`]);
      const id = Number(created.insertId); employeeIds.push(id);
      const sections = { civil: { firstNameLatin: "Synthetic", familyNameLatin: `Person${index}`, firstNameAr: "اختبار", familyNameAr: "تجريبي",
        birthDate: "1990-01-02", birthPlace: "Alger" }, initial: { recruitmentStartDate: "2010-01-01", recruitmentGrade: "Engineer" }, current: { currentGrade: "Engineer" } };
      for (const [section, data] of Object.entries(sections)) await pool.execute(`INSERT INTO employee_career_records
        (employee_id, section, version, encrypted_payload, updated_by_user_id) VALUES (?, ?, 1, ?, ?)`,
      [id, section, protection.encrypt(data, { employeeId: id, section, version: 1 }), actor.user_id]);
    }
    const strongPassword = "Synthetic-test-password-1234!";
    const account = (index, role = "employee") => ({ username: `provisioned${index}@example.test`, password: strongPassword,
      employeeId: employeeIds[index], expectedCivilVersion: 1, role });
    const template = { language: "fr", title: "Attestation de travail", body: "Revision one : {{employeeName}}\n{{rank}}\n{{employmentStart}}\n{{outgoingNumber}} {{deliveryDate}}" };
    for (const denied of [hr, other]) {
      assert.equal((await call(denied, "POST", "/api/admin/users", account(0))).status, 403);
      assert.equal((await call(denied, "GET", "/api/admin/users/employees")).status, 403);
      assert.equal((await call(denied, "PUT", "/api/admin/document-types/workVisaAttestation/template", { template, expectedVersion: 0, reason: "Synthetic update" })).status, 403);
    }
    assert.equal((await call(admin, "POST", "/api/admin/users", account(0), { "X-CSRF-Token": "wrong" })).status, 403);
    assert.equal((await call(admin, "POST", "/api/admin/users", { ...account(0), password: "short" })).status, 400);
    assert.equal((await call(admin, "POST", "/api/admin/users", { ...account(0), expectedCivilVersion: 99 })).status, 409);
    const candidates = await call(admin, "GET", "/api/admin/users/employees?q=ADMIN-TEST&page=1");
    assert.equal(candidates.body.employees.length, 5);
    assert.doesNotMatch(JSON.stringify(candidates.body), /encrypted_payload|password|nin|nss|birthDate/u);
    for (const [index, role] of ["employee", "hr", "admin"].entries()) {
      const created = await call(admin, "POST", "/api/admin/users", account(index, role)); assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.doesNotMatch(JSON.stringify(created.body), /password|hash|salt/u);
      const linked = await login(account(index).username, strongPassword); assert.equal(linked.user.role, role);
    }
    assert.equal((await call(admin, "POST", "/api/admin/users", account(0))).status, 409);
    const concurrent = await Promise.all([call(admin, "POST", "/api/admin/users", account(3)), call(admin, "POST", "/api/admin/users", { ...account(3), username: "concurrent@example.test" })]);
    assert.deepEqual(concurrent.map(result => result.status).sort(), [201, 409]);
    const [[stored]] = await pool.execute("SELECT password_hash FROM users WHERE username = ?", [account(0).username]);
    assert.ok(stored.password_hash.startsWith("scrypt-v1$")); assert.ok(!stored.password_hash.includes(strongPassword));
    const person = await login(account(0).username, strongPassword);
    const createdType = await call(admin, "POST", "/api/admin/document-types", { kind: "attestation",
      names: { fr: "Attestation personnalisée", en: "Custom attestation", ar: "شهادة مخصصة" }, template });
    assert.equal(createdType.status, 201, JSON.stringify(createdType.body));
    const typeId = createdType.body.type.id;
    const duplicateType = await call(admin, "POST", "/api/admin/document-types", { kind: "attestation",
      names: createdType.body.type.names, template });
    assert.equal(duplicateType.status, 409);
    assert.equal(duplicateType.body.existingType?.id, typeId, "duplicate response must identify the saved catalog entry");
    for (const viewer of [admin, other]) {
      const catalog = await call(viewer, "GET", "/api/document-types");
      assert.equal(catalog.status, 200);
      assert.equal(catalog.body.types[0].id, typeId, "the newly created document remains first after a fresh read");
      const savedType = catalog.body.types.find(type => type.id === typeId);
      assert.ok(savedType?.active, "committed document type must be discoverable by admin and employee");
      assert.ok(savedType.templateRevisionId, "catalog type retains its editable template link");
    }
    const templatePath = `/api/admin/document-types/${typeId}/template`;
    assert.equal((await call(other, "GET", templatePath)).status, 403);
    const version1 = await call(admin, "GET", templatePath); assert.equal(version1.body.template.version, 1);
    const submitted = await call(person, "POST", "/api/document-requests", { typeId }); assert.equal(submitted.status, 201);
    const requestId = submitted.body.request.id;
    const changed = await call(admin, "PUT", templatePath, { template: { ...template, body: template.body.replace("Revision one", "Revision two") },
      expectedVersion: 1, reason: "Approved wording correction" });
    assert.equal(changed.status, 200); assert.equal(changed.body.template.version, 2);
    const latest = await call(person, "POST", "/api/document-requests", { typeId });
    assert.equal(latest.status, 201);
    const latestDetail = await call(hr, "GET", `/api/document-requests/${latest.body.request.id}`);
    assert.match(latestDetail.body.request.templatePreview.body, /Revision two/u,
      "subsequent employee requests must use the administrator's updated template");
    assert.equal((await call(admin, "PUT", templatePath, { template, expectedVersion: 1, reason: "A stale change" })).status, 409);
    assert.equal((await call(admin, "PUT", templatePath, { template: { ...template, body: "{{nin}}" }, expectedVersion: 2, reason: "Invalid fields" })).status, 400);
    const detail = await call(hr, "GET", `/api/document-requests/${requestId}`);
    assert.match(detail.body.request.templatePreview.body, /Revision one.*Person1 Synthetic/u);
    assert.ok(!detail.body.request.templatePreview.body.includes("{{"));
    for (const action of ["take", "approve", "issue"]) {
      const result = await call(hr, "POST", `/api/document-requests/${requestId}/${action}`, {});
      assert.equal(result.status, action === "issue" ? 202 : 200, `${action}: ${JSON.stringify(result.body)}`);
      if (action === "issue") {
        const job = await waitForPaperJob(() => call(hr, "GET", `/api/paper-jobs/${result.body.job.id}`));
        assert.equal(job.status, "succeeded");
        assert.equal(job.attempts, 1);
      }
    }
    assert.match(renderedXml, /Revision one/u); assert.doesNotMatch(renderedXml, /Revision two/u);
    assert.match(renderedXml, /Person1 Synthetic/u); assert.match(renderedXml, /Engineer/u); assert.match(renderedXml, /01\/01\/2010/u);
    assert.equal((await call(other, "GET", `/api/document-requests/${requestId}/download`)).status, 404);
    const downloaded = await call(person, "GET", `/api/document-requests/${requestId}/download`); assert.equal(downloaded.status, 200);
    await assert.rejects(pool.execute("UPDATE document_template_revisions SET body = 'tampered' WHERE type_id = ?", [typeId]));
    await assert.rejects(pool.execute("DELETE FROM document_template_revisions WHERE type_id = ?", [typeId]));
    await pool.query(`CREATE TRIGGER admin_audit_failure BEFORE INSERT ON audit_logs FOR EACH ROW
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic audit outage'`);
    try {
      assert.equal((await call(admin, "POST", "/api/admin/users", account(4))).status, 500);
      const [[count]] = await pool.execute("SELECT COUNT(*) AS total FROM users WHERE employee_id = ?", [employeeIds[4]]); assert.equal(Number(count.total), 0);
      assert.equal((await call(admin, "PUT", templatePath, { template, expectedVersion: 2, reason: "Audited replacement" })).status, 500);
      const [[countVersions]] = await pool.execute("SELECT COUNT(*) AS total FROM document_template_revisions WHERE type_id = ?", [typeId]); assert.equal(Number(countVersions.total), 2);
    } finally { await pool.query("DROP TRIGGER admin_audit_failure"); }
    await stop(); await start();
    const again = await login(account(0).username, strongPassword); assert.equal(again.user.role, "employee");
    const savedTemplate = await call(admin, "GET", templatePath); assert.equal(savedTemplate.body.template.version, 2);
    const restartedCatalog = await call(again, "GET", "/api/document-types");
    assert.ok(restartedCatalog.body.types.some(type => type.id === typeId && type.active), "custom types survive restart");
    assert.deepEqual((await call(again, "GET", `/api/document-requests/${requestId}/download`)).body, downloaded.body);
    const [audits] = await pool.query("SELECT old_values, new_values, description FROM audit_logs");
    assert.doesNotMatch(JSON.stringify(audits), new RegExp(strongPassword, "u"));
    if (process.env.ADMIN_MANAGEMENT_BROWSER === "1") {
      const { verifyAdminManagementBrowser } = await import("./ui/admin-management.browser.mjs");
      await verifyAdminManagementBrowser({ base });
    }
  } finally {
    await stop(); if (pool) await pool.end();
    try { await root.query(`DROP DATABASE IF EXISTS \`${schema}\``); } finally { await root.end(); }
  }
});
