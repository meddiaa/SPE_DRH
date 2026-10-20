import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { migrate } from "../server/db/migrate.mjs";
import { createPortalServer } from "../server/server.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { careerSupplementReferenceData, supplementFields, supplementReferenceOptions } from "../src/shared/career-supplements.js";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = ["host", "user", "password"].some(key => config[key] === undefined);
const validData = kind => Object.fromEntries(supplementFields(kind).map(field => [field.name,
  field.type === "select" ? (supplementReferenceOptions(kind, field.name, careerSupplementReferenceData)[0]?.value || "") :
    field.type === "date" ? "2015-01-01" : "Synthetic workbook value"]));

test("career supplements persist workbook fields, references, encrypted revisions, and retention controls", {
  skip: missing ? "Set TEST_DB_* to a disposable MySQL server; .env is never loaded" : false
}, async () => {
  const schema = `spe_supplement_test_${randomBytes(10).toString("hex")}`;
  assert.match(schema, /^spe_supplement_test_[a-f0-9]{20}$/u);
  const admin = await mysql.createConnection(config);
  let pool, server, base;
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  async function start() {
    server = await createPortalServer({ database: pool, seedDemo: true, personnelProtection: protection, logger() {} });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  async function stop() { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
  const cookie = actor => [...actor.cookies].map(([key, value]) => `${key}=${value}`).join("; ");
  function remember(actor, response) {
    for (const value of response.headers.getSetCookie()) {
      const pair = value.split(";", 1)[0], position = pair.indexOf("=");
      actor.cookies.set(pair.slice(0, position), pair.slice(position + 1));
    }
  }
  async function call(actor, method, path, data) {
    const response = await fetch(`${base}${path}`, { method, headers: { Cookie: cookie(actor),
      ...(method === "GET" ? {} : { Origin: base, "X-CSRF-Token": actor.csrfToken, "Content-Type": "application/json" }) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    remember(actor, response);
    return { status: response.status, body: await response.json() };
  }
  async function login(username, password) {
    const actor = { cookies: new Map() };
    const first = await fetch(`${base}/api/auth/session`); remember(actor, first);
    actor.csrfToken = (await first.json()).csrfToken;
    const result = await call(actor, "POST", "/api/auth/login", { username, password });
    assert.equal(result.status, 200);
    actor.csrfToken = result.body.csrfToken;
    return actor;
  }
  try {
    await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...config, database: schema, timezone: "Z", connectionLimit: 8 });
    await migrate(pool); await start();
    const hr = await login("rh@example.com", "rhrh");
    const employee = await login("employee@example.com", "employee");
    const administrator = await login("admin", "admin");
    const [[actor]] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
    const [people] = await pool.execute("SELECT employee_id FROM employees WHERE employee_number IN ('EMP-00128','EMP-00888') ORDER BY employee_id");
    const [employeeId, otherEmployeeId] = people.map(row => Number(row.employee_id));
    for (const id of [employeeId, otherEmployeeId]) {
      const data = { firstNameLatin: "Synthetic", familyNameLatin: "Supplement", firstNameAr: "اختبار", familyNameAr: "تجريبي", birthDate: "1970-01-01" };
      await pool.execute(`INSERT INTO employee_career_records (employee_id, section, version, encrypted_payload, updated_by_user_id)
        VALUES (?, 'civil', 1, ?, ?)`, [id, protection.encrypt(data, { employeeId: id, section: "civil", version: 1 }), actor.user_id]);
    }
    const path = `/api/hr/employees/${employeeId}/career-supplements`;
    const otherPath = `/api/hr/employees/${otherEmployeeId}/career-supplements`;
    for (const denied of [employee, administrator]) assert.equal((await call(denied, "GET", `${path}?kind=termination`)).status, 403);
    assert.equal((await fetch(`${base}${path}?kind=termination`)).status, 401);

    const references = await call(hr, "GET", "/api/hr/career-supplements/references");
    assert.equal(references.status, 200);
    assert.equal(references.body.references.terminationReasons.length, 7);
    const initial = await call(hr, "GET", `${path}?kind=termination`);
    assert.equal(initial.status, 200);
    assert.equal(initial.body.employee.id, employeeId);
    assert.equal(initial.body.employee.birthDate, "1970-01-01");
    assert.equal(initial.body.civilVersion, 1);
    assert.equal(initial.body.references.active.id, references.body.referenceVersionId);
    const data = { ...validData("termination"), decisionNo: "Synthetic decision" };
    const payload = extra => ({ data, expectedCivilVersion: 1, referenceVersion: references.body.referenceVersionId, ...extra });
    const noCsrf = await fetch(`${base}${path}/termination`, { method: "POST", headers: {
      Cookie: cookie(hr), Origin: base, "Content-Type": "application/json" }, body: JSON.stringify(payload()) });
    assert.equal(noCsrf.status, 403);
    const before = await pool.execute(`SELECT employment_status FROM employees WHERE employee_id = ?`, [employeeId]);
    const saved = await call(hr, "POST", `${path}/termination`, payload());
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.equal(saved.body.entry.data.decisionNo, "Synthetic decision");
    assert.equal((await call(hr, "POST", `${path}/termination`, payload())).body.error, "CAREER_SUPPLEMENT_DUPLICATE");
    assert.equal((await call(hr, "POST", `${path}/termination`, payload({ expectedCivilVersion: 2 }))).body.error,
      "CAREER_SUPPLEMENT_CIVIL_VERSION_CONFLICT");
    const entryId = saved.body.entry.id;
    const edit = payload({ data: { ...data, decisionNo: "Corrected decision" }, expectedVersion: 1, reason: "Verified archival decision" });
    assert.equal((await call(hr, "POST", `${otherPath}/termination/${entryId}`, edit)).status, 404);
    assert.equal((await call(hr, "POST", `${path}/training/${entryId}`, edit)).status, 404);
    assert.equal((await call(hr, "POST", `${path}/termination/${entryId}`, { ...edit, expectedCivilVersion: 2 })).body.error,
      "CAREER_SUPPLEMENT_CIVIL_VERSION_CONFLICT");
    const concurrent = await Promise.all([call(hr, "POST", `${path}/termination/${entryId}`, edit), call(hr, "POST", `${path}/termination/${entryId}`, edit)]);
    assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409]);
    assert.equal((await call(hr, "DELETE", `${path}/termination/${entryId}`)).status, 405);

    const revisions = await call(hr, "GET", `${path}/termination/${entryId}/revisions`);
    assert.equal(revisions.status, 200);
    assert.deepEqual(revisions.body.revisions.map(row => row.version), [2, 1]);
    assert.equal(revisions.body.revisions[0].reason, edit.reason);
    const [[entryRow]] = await pool.execute("SELECT encrypted_payload FROM employee_career_supplement_entries WHERE id = ?", [entryId]);
    assert.ok(!entryRow.encrypted_payload.includes("Corrected decision"));
    assert.throws(() => protection.decrypt(entryRow.encrypted_payload,
      { employeeId: otherEmployeeId, section: "career-supplement", kind: "termination", recordId: entryId, version: 2 }), /authenticated/u);
    assert.throws(() => protection.decrypt(entryRow.encrypted_payload,
      { employeeId, section: "career-supplement", kind: "training", recordId: entryId, version: 2 }), /authenticated/u);
    const [[reasonRow]] = await pool.execute("SELECT encrypted_reason FROM employee_career_supplement_revisions WHERE entry_id = ? AND version = 2", [entryId]);
    assert.ok(!reasonRow.encrypted_reason.includes(edit.reason));
    const after = await pool.execute("SELECT employment_status FROM employees WHERE employee_id = ?", [employeeId]);
    assert.deepEqual(after[0], before[0], "termination records do not alter employee status");

    await assert.rejects(pool.execute("DELETE FROM employee_career_supplement_entries WHERE id = ?", [entryId]));
    await assert.rejects(pool.execute("UPDATE employee_career_supplement_revisions SET version = version + 1 WHERE entry_id = ?", [entryId]));
    await assert.rejects(pool.execute("DELETE FROM career_supplement_reference_snapshots WHERE id = ?", [references.body.referenceVersionId]));

    const [[countBeforeFailure]] = await pool.query("SELECT COUNT(*) AS total FROM employee_career_supplement_entries");
    await pool.query(`CREATE TRIGGER supplement_audit_failure BEFORE INSERT ON audit_logs FOR EACH ROW
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic audit outage'`);
    try {
      const failedRead = await call(hr, "GET", `${path}?kind=termination`);
      assert.equal(failedRead.status, 500);
      assert.equal(JSON.stringify(failedRead.body).includes("Corrected decision"), false);
      const failedWrite = await call(hr, "POST", `${path}/training`, { data: validData("training"), expectedCivilVersion: 1,
        referenceVersion: references.body.referenceVersionId });
      assert.equal(failedWrite.status, 500);
      const [[countAfterFailure]] = await pool.query("SELECT COUNT(*) AS total FROM employee_career_supplement_entries");
      assert.equal(countAfterFailure.total, countBeforeFailure.total);
    } finally { await pool.query("DROP TRIGGER supplement_audit_failure"); }
    await stop(); await start();
    const restored = await call(hr, "GET", `${path}?kind=termination`);
    assert.equal(restored.status, 200);
    assert.equal(restored.body.entries.find(row => row.id === entryId).data.decisionNo, "Corrected decision");
    if (process.env.CAREER_SUPPLEMENTS_BROWSER === "1") {
      const { verifyCareerSupplementsBrowser } = await import("./ui/career-supplements.browser.mjs");
      await verifyCareerSupplementsBrowser({ base, employeeId });
    }
  } finally {
    if (server?.listening) await stop();
    if (pool) await pool.end();
    try { await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``); } finally { await admin.end(); }
  }
});
