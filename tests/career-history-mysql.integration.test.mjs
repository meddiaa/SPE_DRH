import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { migrate } from "../server/db/migrate.mjs";
import { createPortalServer } from "../server/server.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = ["host", "user", "password"].some(key => config[key] === undefined);

test("career histories persist exact workbook fields with ownership, concurrency, encrypted revisions and atomic audit", {
  skip: missing ? "Set TEST_DB_* to a disposable MySQL server; .env is never loaded" : false
}, async () => {
  const schema = `spe_history_test_${randomBytes(10).toString("hex")}`;
  assert.match(schema, /^spe_history_test_[a-f0-9]{20}$/u);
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
    const [id, otherId] = people.map(row => row.employee_id);
    for (const employeeId of [id, otherId]) {
      for (const section of ["civil", "initial", "current"]) {
        const data = section === "civil" ? { firstNameLatin: "Synthetic", familyNameLatin: "Employee",
          firstNameAr: "موظف", familyNameAr: "تجريبي", birthDate: "1975-01-01" } : { preserved: section };
        await pool.execute(`INSERT INTO employee_career_records
          (employee_id, section, version, encrypted_payload, updated_by_user_id) VALUES (?, ?, 1, ?, ?)`,
        [employeeId, section, protection.encrypt(data, { employeeId, section, version: 1 }), actor.user_id]);
      }
    }
    const [before] = await pool.query("SELECT employee_id, section, version, encrypted_payload FROM employee_career_records ORDER BY employee_id, section");
    const path = `/api/hr/employees/${id}/career-history`;
    const otherPath = `/api/hr/employees/${otherId}/career-history`;
    for (const denied of [employee, administrator]) assert.equal((await call(denied, "GET", `${path}?kind=rank`)).status, 403);
    assert.equal((await fetch(`${base}${path}?kind=rank`)).status, 401);
    const list = await call(hr, "GET", `${path}?kind=rank`);
    assert.equal(list.status, 200); assert.equal(list.body.employee.id, id);
    const reference = list.body.references.active;
    const rank = reference.data.rankCategoryTable[0];
    const fn = reference.data.seniorFunctionCategoryTable[0];
    const level = reference.data.seniorPositionAllowanceTable[0];
    const payload = data => ({ data, expectedCivilVersion: 1, referenceVersion: reference.id });
    const rankData = { rank: rank.rank, appointmentDate: "2015-01-01", category: "999",
      decisionNo: "R-2015", decisionDate: "2015-02-01", financialVisaNo: "F-2015", financialVisaDate: "2014-12-15" };
    const noCsrf = await fetch(`${base}${path}/rank`, { method: "POST", headers: {
      Cookie: cookie(hr), Origin: base, "Content-Type": "application/json" }, body: JSON.stringify(payload(rankData)) });
    assert.equal(noCsrf.status, 403);
    const created = await call(hr, "POST", `${path}/rank`, payload(rankData));
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const entryId = created.body.entry.id;
    assert.equal(String(created.body.entry.data.category), String(rank.category), "server recomputes category");
    assert.equal((await call(hr, "POST", `${path}/rank`, payload(rankData))).status, 409, "double submit does not duplicate the event");
    assert.equal((await call(hr, "POST", `${path}/rank`, payload({ ...rankData, decisionNo: "EARLIER", appointmentDate: "2005-01-01" }))).status, 201);
    const chronology = await call(hr, "GET", `${path}?kind=rank`);
    assert.deepEqual(chronology.body.entries.map(row => row.data.appointmentDate), ["2005-01-01", "2015-01-01"]);
    assert.equal((await call(hr, "POST", `${path}/rank`, payload({ ...rankData, appointmentDate: "2099-01-01" }))).status, 400);
    assert.equal((await call(hr, "POST", `${path}/rank`, payload({ ...rankData, employeeId: otherId }))).status, 400);
    assert.equal((await call(hr, "POST", `${path}/rank`, { ...payload(rankData), expectedCivilVersion: 2 })).status, 409);
    const edit = { ...payload({ ...rankData, decisionNo: "CORRECTED" }), expectedVersion: 1, reason: "Verified archival decision" };
    assert.equal((await call(hr, "POST", `${otherPath}/rank/${entryId}`, edit)).status, 404);
    assert.equal((await call(hr, "POST", `${path}/senior-position/${entryId}`, edit)).status, 404);
    const attempts = await Promise.all([call(hr, "POST", `${path}/rank/${entryId}`, edit), call(hr, "POST", `${path}/rank/${entryId}`, edit)]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409], "concurrent edits retain one correction");
    assert.equal((await call(hr, "DELETE", `${path}/rank/${entryId}`)).status, 405);
    const positions = { title: "رئيس مكتب تجريبي", level: String(level.level), indexAllowance: "99999",
      decisionNo: "P-01", decisionDate: "2010-01-01", financialVisaNo: "PV-01", financialVisaDate: "2009-12-01" };
    const position = await call(hr, "POST", `${path}/senior-position`, payload(positions));
    assert.equal(position.status, 201, JSON.stringify(position.body));
    assert.equal(Number(position.body.entry.data.indexAllowance), level.allowance);
    const functions = { title: "Fonction libre de test", category: fn.category, interimDecisionNo: "INT-01", interimDecisionDate: "2013-01-01",
      financialVisaNo: "FV-01", financialVisaDate: "2012-12-01", appointmentDecreeRef: "مرسوم رئاسي", appointmentDecreeDate: "2014-01-01",
      endDecisionNo: "END-01", endDecisionDate: "2017-01-01", endFinancialVisaNo: "EFV-01", endFinancialVisaDate: "2016-12-01",
      endDecreeRef: "END-DECREE", endDecreeDate: "2017-02-01", endReason: "بطلب منه" };
    const higherFunction = await call(hr, "POST", `${path}/senior-function`, payload(functions));
    assert.equal(higherFunction.status, 201, JSON.stringify(higherFunction.body));
    assert.equal(Object.keys(higherFunction.body.entry.data).length, 15);
    for (const employeeId of [id, otherId]) {
      const dossier = await call(hr, "GET", `/api/hr/employees/${employeeId}/career-records`);
      assert.equal(dossier.status, 200);
      assert.equal(dossier.body.employee.id, employeeId);
      assert.equal(dossier.body.links.employeeId, employeeId);
      assert.deepEqual(Object.keys(dossier.body.records).sort(), ["civil", "current", "initial"]);
      for (const kind of ["rank", "senior-position", "senior-function"]) {
        const history = await call(hr, "GET", `/api/hr/employees/${employeeId}/career-history?kind=${kind}`);
        assert.equal(history.status, 200);
        assert.equal(history.body.employee.id, employeeId);
        assert.equal(history.body.civilVersion, dossier.body.records.civil.version);
        assert.equal(history.body.entries.length > 0, employeeId === id, `${kind} must stay attached to its civil employee`);
      }
    }
    const personnel = await call(hr, "GET", `/api/hr/employees/${id}`);
    assert.equal(personnel.status, 200);
    assert.equal(personnel.body.employee.careerHistory?.rank.total, 2,
      "Employees must include saved archival history, not just legacy career_events");
    for (const kind of ["rank", "senior-position", "senior-function"]) {
      assert.ok(personnel.body.employee.careerHistory[kind].entries.length > 0);
      assert.ok(personnel.body.employee.careerHistory[kind].entries.every(entry => entry.kind === kind));
    }
    const otherPersonnel = await call(hr, "GET", `/api/hr/employees/${otherId}`);
    assert.equal(otherPersonnel.status, 200);
    assert.equal(otherPersonnel.body.employee.careerHistory.rank.total, 0);
    const [[row]] = await pool.execute("SELECT encrypted_payload FROM employee_career_history_entries WHERE id = ?", [entryId]);
    assert.ok(!row.encrypted_payload.includes("CORRECTED"));
    assert.throws(() => protection.decrypt(row.encrypted_payload,
      { employeeId: otherId, section: "career-history", kind: "rank", recordId: entryId, version: 2 }), /authenticated/u);
    assert.throws(() => protection.decrypt(row.encrypted_payload,
      { employeeId: id, section: "career-history", kind: "rank", recordId: entryId + 1, version: 2 }), /authenticated/u);
    const revisions = await call(hr, "GET", `${path}/rank/${entryId}/revisions`);
    assert.equal(revisions.status, 200); assert.deepEqual(revisions.body.revisions.map(value => value.version), [2, 1]);
    const [[reason]] = await pool.execute("SELECT encrypted_reason FROM employee_career_history_revisions WHERE entry_id = ? AND version = 2", [entryId]);
    assert.ok(!reason.encrypted_reason.includes(edit.reason));
    const [[count]] = await pool.query("SELECT COUNT(*) AS total FROM employee_career_history_entries");
    await pool.query(`CREATE TRIGGER history_audit_failure BEFORE INSERT ON audit_logs FOR EACH ROW
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic audit outage'`);
    try {
      const failedRead = await call(hr, "GET", `${path}?kind=rank`);
      assert.equal(failedRead.status, 500); assert.equal(JSON.stringify(failedRead.body).includes("CORRECTED"), false);
      const failedDossier = await call(hr, "GET", `/api/hr/employees/${id}`);
      assert.equal(failedDossier.status, 500);
      assert.deepEqual(failedDossier.body, { error: "Internal server error", code: "UNEXPECTED_ERROR", requestId: failedDossier.body.requestId });
      assert.match(failedDossier.body.requestId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u);
      const failedSave = await call(hr, "POST", `${path}/rank`, payload({ ...rankData, decisionNo: "MUST-ROLL-BACK" }));
      assert.equal(failedSave.status, 500);
      const [[afterFailure]] = await pool.query("SELECT COUNT(*) AS total FROM employee_career_history_entries");
      assert.equal(afterFailure.total, count.total);
    } finally { await pool.query("DROP TRIGGER history_audit_failure"); }
    const [after] = await pool.query("SELECT employee_id, section, version, encrypted_payload FROM employee_career_records ORDER BY employee_id, section");
    assert.deepEqual(after, before, "history never overwrites civil, initial or current dossiers");
    await stop(); await start();
    const restored = await call(hr, "GET", `${path}?kind=rank`);
    assert.equal(restored.status, 200); assert.equal(restored.body.entries.length, 2);
    assert.equal(restored.body.entries.find(value => value.id === entryId).data.decisionNo, "CORRECTED");
    const restoredDossier = await call(hr, "GET", `/api/hr/employees/${id}`);
    assert.equal(restoredDossier.body.employee.careerHistory.rank.entries.find(value => value.id === entryId).data.decisionNo, "CORRECTED");
    for (let index = 0; index < 49; index++) {
      const pagedEntry = await call(hr, "POST", `${path}/rank`, payload({ ...rankData, decisionNo: `ARCHIVE-PAGE-${index}` }));
      assert.equal(pagedEntry.status, 201);
    }
    const firstPage = await call(hr, "GET", `/api/hr/employees/${id}`);
    assert.equal(firstPage.body.employee.careerHistory.rank.total, 51);
    assert.equal(firstPage.body.employee.careerHistory.rank.entries.length, 50);
    const secondPage = await call(hr, "GET", `${path}?kind=rank&page=2`);
    assert.equal(secondPage.body.entries.length, 1);
    assert.equal(secondPage.body.entries[0].data.decisionNo, "ARCHIVE-PAGE-48");
    if (process.env.CAREER_HISTORY_BROWSER === "1") {
      const { verifyHistoryBrowser } = await import("./ui/career-history.browser.mjs");
      await verifyHistoryBrowser({ base, employeeId: id });
    }
    if (process.env.PERSONNEL_DOSSIER_BROWSER === "1") {
      const { verifyPersonnelHistoryBrowser } = await import("./ui/personnel-dossier.browser.mjs");
      await verifyPersonnelHistoryBrowser(base, id);
    }
  } finally {
    await stop(); if (pool) await pool.end();
    try { await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``); } finally { await admin.end(); }
  }
});
