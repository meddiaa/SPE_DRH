import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash, randomBytes } from "node:crypto";
import mysql from "mysql2/promise";
import { createPortalServer } from "../server/server.mjs";
import { openDatabase } from "../server/db/mysql.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { civilStatusFields } from "../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../src/features/hr/administrative-status-fields.js";

let pool, server, baseUrl, schemaName, adminConnection;
let hr, admin, employee;
const apiRoot = "/api/hr/career-records";
const key = randomBytes(32).toString("base64");

function assertUnexpectedFailure(body) {
  assert.deepEqual(body, { error: "Internal server error", code: "UNEXPECTED_ERROR", requestId: body.requestId });
  assert.match(body.requestId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u);
}

function civilData(sequence = 1) {
  return Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
    field.name === "nin" ? `0000000000${String(sequence).padStart(4, "0")}0000` :
    field.name === "socialSecurityNumber" ? `75${String(sequence).padStart(12, "0")}` :
    field.name === "phone" ? "0500000001" : field.name === "address" ? "Confidential residence not for list display" :
    field.options?.[0].value ?? (field.name.endsWith("Ar") ? "أمين" :
      field.name.endsWith("Latin") ? "Amine" : field.type === "date" ? "1975-01-01" :
        field.type === "number" ? "0" : "Synthetic confidential example")
  ]));
}

function administrativeData(section) {
  const page = section === "initial" ? "careerInitialSituation" : "careerCurrentSituation";
  return Object.fromEntries(administrativeStatusForms[page].fields.filter(field => !field.readonly).map(field =>
    [field.name, field.name === "seniorPositionLevel" ? "1" : field.options?.[0].value ?? (field.type === "date" ? "2020-01-01" :
      field.type === "number" ? "0" : "Synthetic administrative data")]));
}

const cookieHeader = response => response.headers.getSetCookie().map(cookie => cookie.split(";", 1)[0]).join("; ");
async function login(username, password) {
  const anonymous = await fetch(`${baseUrl}/api/auth/session`);
  const { csrfToken } = await anonymous.json();
  const response = await fetch(`${baseUrl}/api/auth/login`, { method: "POST",
    headers: { Origin: baseUrl, "Content-Type": "application/json", "X-CSRF-Token": csrfToken,
      Cookie: cookieHeader(anonymous) }, body: JSON.stringify({ username, password }) });
  assert.equal(response.status, 200);
  return { cookie: cookieHeader(response), csrfToken: (await response.json()).csrfToken };
}

async function request(path, { session = hr, data, token, origin = baseUrl, method = data ? "POST" : "GET" } = {}) {
  const response = await fetch(`${baseUrl}${path}`, { method,
    headers: { ...(session ? { Cookie: session.cookie } : {}), ...(data ? {
      Origin: origin, "Content-Type": "application/json", "X-CSRF-Token": token ?? session?.csrfToken } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}) });
  return { status: response.status, body: await response.json() };
}

async function startPortal() {
  const { createPersonnelProtection } = await import("../server/lib/personnel-protection.mjs");
  server = await createPortalServer({ database: pool, seedDemo: false, logger() {},
    personnelProtection: createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: key }) });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  hr = await login("rh@example.com", "rhrh");
  admin = await login("admin", "admin");
  employee = await login("employee@example.com", "employee");
}

before(async () => {
  assert.ok(process.env.TEST_DB_USER && process.env.TEST_DB_PASSWORD !== undefined,
    "Set dedicated TEST_DB_USER/TEST_DB_PASSWORD; tests create a separate temporary schema");
  const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
  schemaName = `spe_drh_career_test_${randomBytes(8).toString("hex")}`;
  adminConnection = await mysql.createConnection(config);
  await adminConnection.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  pool = await openDatabase({ ...config, database: schemaName, timezone: "Z", connectionLimit: 8 });
  await migrate(pool);
  const { seedDevelopment } = await import("../server/db/seed.mjs");
  await seedDevelopment(pool);
  await startPortal();
});

after(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (pool) await pool.end();
  if (adminConnection) {
    if (/^spe_drh_career_test_[a-f0-9]{16}$/u.test(schemaName))
      await adminConnection.query(`DROP DATABASE \`${schemaName}\``);
    await adminConnection.end();
  }
});

test("three records share one employee, calculations are trusted, authorized civil lists show full identifiers, data survives restart", async () => {
  const created = await request(`${apiRoot}/civil`, { data: { data: civilData(1), expectedVersion: 0 } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.employee.id;
  const code = created.body.employee.internalCode;
  assert.equal(code, "000001750001");
  assert.equal(created.body.employee.employeeNumber, code);
  const initial = await request(`/api/hr/employees/${id}/career-records/initial`, {
    data: { data: { ...administrativeData("initial"), firstName: "Forged", familyName: "Identity", internalCode: "FORGED",
      seniorFunction: "وظيفة عليا جديدة", category: "هـ/1", seniorFunctionSeniority: "(2) سنتان", seniorFunctionIndex: 999999 },
      expectedVersion: 0, expectedCivilVersion: 1 } });
  assert.equal(initial.status, 201, JSON.stringify(initial.body));
  assert.equal(initial.body.record.data.firstName, created.body.record.data.firstNameLatin);
  assert.equal(initial.body.record.data.internalCode, code);
  const current = await request(`/api/hr/employees/${id}/career-records/current`, {
    data: { data: { ...administrativeData("current"), gradeCategory: "999", gradeIndex: "999999",
      seniorFunction: "Freely entered senior function", seniorFunctionCategory: "هـ/1", seniorFunctionSeniority: "(2) سنتان", seniorFunctionIndex: 999999 },
      expectedVersion: 0, expectedCivilVersion: 1 } });
  assert.equal(current.status, 201, JSON.stringify(current.body));
  assert.notEqual(String(current.body.record.data.gradeCategory), "999");
  assert.notEqual(String(current.body.record.data.gradeIndex), "999999");
  const personnel = await request(`/api/hr/employees/${id}`);
  assert.equal(personnel.status, 200);
  assert.equal(personnel.body.employee.career?.links.employeeId, id,
    "Employees must read the same employee's encrypted career dossier");
  for (const [section, saved] of [["civil", created], ["initial", initial], ["current", current]]) {
    assert.equal(personnel.body.employee.career.records[section].version, 1);
    assert.deepEqual(personnel.body.employee.career.records[section].data, saved.body.record.data);
  }
  const directory = await request(`/api/hr/employees?q=${code}`);
  assert.equal(directory.status, 200);
  assert.equal(directory.body.employees.find(item => item.id === id)?.career, undefined);
  assert.ok(!JSON.stringify(directory.body).includes(civilData(1).nin));
  for (const section of ["civil", "initial", "current"]) {
    const list = await request(`${apiRoot}?section=${section}&internalCode=${code}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.employees.length, 1);
    assert.equal(list.body.employees[0].id, id);
    assert.equal(list.body.employees[0].recordId, id);
    assert.equal(list.body.employees[0].sequence, 1);
    assert.equal(list.body.employees[0].firstNameAr, civilData(1).firstNameAr);
    assert.equal(list.body.employees[0].familyNameAr, civilData(1).familyNameAr);
    if (section === "civil") {
      assert.equal(list.body.employees[0].dateOfBirth, civilData(1).birthDate);
      assert.equal(list.body.employees[0].fatherFirstNameAr, civilData(1).fatherFirstNameAr);
      assert.equal(list.body.employees[0].nin, civilData(1).nin);
      assert.equal(list.body.employees[0].socialSecurityNumber, civilData(1).socialSecurityNumber);
      assert.equal(Object.hasOwn(list.body.employees[0], "phone"), false);
      assert.equal(Object.hasOwn(list.body.employees[0], "birthActNumber"), false);
    }
    if (section !== "civil") {
      assert.ok(!JSON.stringify(list.body).includes(civilData(1).nin));
      assert.ok(!JSON.stringify(list.body).includes(civilData(1).socialSecurityNumber));
    }
    assert.ok(!JSON.stringify(list.body).includes(civilData(1).address));
  }
  const [rows] = await pool.execute("SELECT * FROM employee_career_records WHERE employee_id = ?", [id]);
  assert.equal(rows.length, 3);
  const [revisions] = await pool.execute("SELECT * FROM employee_career_record_revisions WHERE employee_id = ?", [id]);
  assert.equal(revisions.length, 3);
  for (const row of [...rows, ...revisions]) {
    assert.ok(!JSON.stringify(row).includes(civilData(1).nin));
    assert.ok(!JSON.stringify(row).includes(civilData(1).address));
  }
  if (process.env.PERSONNEL_DOSSIER_BROWSER === "1") {
    const { verifyPersonnelDossierBrowser } = await import("./ui/personnel-dossier.browser.mjs");
    await verifyPersonnelDossierBrowser(baseUrl, { id, code, civil: created.body.record.data,
      initial: initial.body.record.data, current: current.body.record.data });
  }
  await new Promise(resolve => server.close(resolve));
  await pool.end();
  const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD, database: schemaName, timezone: "Z", connectionLimit: 8 };
  pool = await openDatabase(config);
  await startPortal();
  const loaded = await request(`/api/hr/employees/${id}/career-records`);
  assert.equal(loaded.status, 200);
  assert.equal(loaded.body.records.civil.data.nin, civilData(1).nin);
  assert.equal(loaded.body.records.initial.version, 1);
  assert.equal(loaded.body.records.current.version, 1);
  assert.equal(loaded.body.records.initial.data.seniorFunction, "وظيفة عليا جديدة");
  assert.equal(loaded.body.records.current.data.seniorFunction, "Freely entered senior function");
  assert.equal(loaded.body.records.initial.data.category, "ه/1");
  assert.equal(loaded.body.records.current.data.seniorFunctionCategory, "ه/1");
  for (const section of ["initial", "current"]) assert.equal(loaded.body.records[section].data.seniorFunctionIndex, 5272);
  assert.equal(loaded.body.links.employeeId, id);
  const reopened = await request(`/api/hr/employees/${id}`);
  assert.equal(reopened.body.employee.career.records.civil.data.nin, civilData(1).nin);
  const [[readAudit]] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
    WHERE action_type = 'READ' AND entity_type = 'EMPLOYEE' AND entity_id = ?`, [id]);
  assert.equal(Number(readAudit.total), process.env.PERSONNEL_DOSSIER_BROWSER === "1" ? 3 : 2);
  const history = await request(`/api/hr/employees/${id}/career-records/history`);
  assert.equal(history.status, 200);
});

test("anonymous, admin and employee callers cannot read or mutate any HR record; writes require CSRF/origin", async () => {
  for (const session of [null, admin, employee]) {
    const status = session ? 403 : 401;
    for (const path of [`${apiRoot}?section=civil`, "/api/hr/employees/1/career-records",
      "/api/hr/employees/2/career-records/history"])
      assert.equal((await request(path, { session })).status, status);
    assert.equal((await request(`${apiRoot}/civil`, { session, data: { data: civilData(2), expectedVersion: 0 } })).status, status);
  }
  assert.equal((await request(`${apiRoot}/civil`, { token: "invalid", data: { data: civilData(2), expectedVersion: 0 } })).status, 403);
  assert.equal((await request(`${apiRoot}/civil`, { origin: "https://foreign.invalid", data: { data: civilData(2), expectedVersion: 0 } })).status, 403);
  assert.equal((await request("/api/hr/employees/1/career-records/civil", { method: "DELETE" })).status, 405);
});

test("duplicate civil identifiers are rejected atomically and concurrent matricule counters stay unique", async () => {
  const result = await request(`${apiRoot}/civil`, { data: { data: civilData(3), expectedVersion: 0 } });
  assert.equal(result.status, 201);
  const [before] = await pool.query("SELECT COUNT(*) AS count FROM employees");
  const duplicate = await request(`${apiRoot}/civil`, { data: { data: civilData(3), expectedVersion: 0 } });
  assert.equal(duplicate.status, 409);
  const [after] = await pool.query("SELECT COUNT(*) AS count FROM employees");
  assert.equal(after[0].count, before[0].count);
  const outcomes = await Promise.all([4, 5, 6].map(sequence => request(`${apiRoot}/civil`, {
    data: { data: civilData(sequence), expectedVersion: 0 } })));
  assert.ok(outcomes.every(result => result.status === 201), JSON.stringify(outcomes));
  assert.equal(new Set(outcomes.map(result => result.body.employee.internalCode.slice(0, 6))).size, 3);
});

test("version conflicts, wrong civil identity and missing update reason cannot overwrite another dossier", async () => {
  const first = await request(`${apiRoot}/civil`, { data: { data: civilData(7), expectedVersion: 0 } });
  const id = first.body.employee.id;
  const path = `/api/hr/employees/${id}/career-records/civil`;
  assert.equal((await request(path, { data: { data: civilData(8), expectedVersion: 1 } })).status, 400);
  const changed = await request(path, { data: { data: { ...civilData(7), address: "Corrected confidential address" },
    expectedVersion: 1, reason: "Verified correction" } });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.record.version, 2);
  assert.equal((await request(path, { data: { data: civilData(7), expectedVersion: 1, reason: "Stale edit" } })).status, 409);
  const adminPath = `/api/hr/employees/${id}/career-records/current`;
  assert.equal((await request(adminPath, { data: { data: administrativeData("current"), expectedVersion: 0, expectedCivilVersion: 1 } })).status, 409);
  assert.equal((await request("/api/hr/employees/3/career-records/civil", { data: { data: civilData(9), expectedVersion: 0 } })).status, 409);
  const detail = await request(`/api/hr/employees/${id}/career-records`);
  assert.equal(detail.body.records.civil.data.nin, civilData(7).nin);
  assert.equal(detail.body.records.civil.data.address, "Corrected confidential address");
  const [audit] = await pool.query("SELECT old_values, new_values, description FROM audit_logs WHERE entity_type LIKE '%CAREER%' ");
  assert.ok(!JSON.stringify(audit).includes("Corrected confidential address"));
  assert.ok(!JSON.stringify(audit).includes(civilData(7).nin));
});

test("audit insert failure rolls back employee, encrypted record, revision and counter allocation", async () => {
  const [users] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
  const { saveCareerRecord } = await import("../server/db/career-records.mjs");
  const { createPersonnelProtection } = await import("../server/lib/personnel-protection.mjs");
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: key });
  const [before] = await pool.query("SELECT COUNT(*) AS count FROM employees");
  const [sequenceBefore] = await pool.query("SELECT last_counter FROM employee_internal_code_sequence WHERE sequence_id = 1");
  const failingPool = { async getConnection() {
    const connection = await pool.getConnection();
    return { beginTransaction: () => connection.beginTransaction(), commit: () => connection.commit(),
      rollback: () => connection.rollback(), release: () => connection.release(),
      query: (...args) => connection.query(...args), execute: (sql, values) => {
        if (/INSERT INTO audit_logs/u.test(sql)) throw new Error("Synthetic audit failure");
        return connection.execute(sql, values);
      } };
  } };
  await assert.rejects(saveCareerRecord(failingPool, { section: "civil", employeeId: null,
    data: civilData(10), expectedVersion: 0, userId: users[0].user_id, ip: "127.0.0.1" }, protection));
  const [after] = await pool.query("SELECT COUNT(*) AS count FROM employees");
  const [sequenceAfter] = await pool.query("SELECT last_counter FROM employee_internal_code_sequence WHERE sequence_id = 1");
  assert.equal(after[0].count, before[0].count);
  assert.equal(sequenceAfter[0].last_counter, sequenceBefore[0].last_counter);
});

test("civil corrections preserve employee linkage and counter, refresh administrative identity, and keep encrypted history", async () => {
  const created = await request(`${apiRoot}/civil`, { data: { data: civilData(11), expectedVersion: 0 } });
  assert.equal(created.status, 201);
  const id = created.body.employee.id;
  const originalCode = created.body.employee.internalCode;
  const initial = await request(`/api/hr/employees/${id}/career-records/initial`, {
    data: { data: administrativeData("initial"), expectedVersion: 0, expectedCivilVersion: 1 } });
  assert.equal(initial.status, 201);
  const updatedData = { ...civilData(11), firstNameLatin: "Nadia", birthDate: "2004-02-29",
    socialSecurityNumber: "04000000000011" };
  const changed = await request(`/api/hr/employees/${id}/career-records/civil`, {
    data: { data: updatedData, expectedVersion: 1, reason: "Verified confidential date correction" } });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.employee.internalCode, `${originalCode.slice(0, 6)}040011`);
  assert.equal(changed.body.employee.employeeNumber, changed.body.employee.internalCode);
  const personnel = await request(`/api/hr/employees/${id}`);
  assert.equal(personnel.body.employee.career.records.civil.data.firstNameLatin, "Nadia");
  assert.equal(personnel.body.employee.career.records.civil.data.birthDate, "2004-02-29");
  assert.equal(personnel.body.employee.career.records.initial.data.firstName, "Nadia");
  assert.equal(personnel.body.employee.career.records.initial.data.internalCode, changed.body.employee.internalCode);
  assert.equal(personnel.body.employee.career.records.current, null);
  const detail = await request(`/api/hr/employees/${id}/career-records`);
  assert.equal(detail.body.records.initial.version, 1);
  assert.equal(detail.body.records.initial.data.firstName, "Nadia");
  assert.equal(detail.body.records.initial.data.internalCode, changed.body.employee.internalCode);
  const list = await request(`${apiRoot}?section=initial&internalCode=${changed.body.employee.internalCode}`);
  assert.equal(list.body.employees[0].firstName, "Nadia");
  assert.equal(list.body.employees[0].internalCode, changed.body.employee.internalCode);
  const history = await request(`/api/hr/employees/${id}/career-records/history`);
  assert.equal(history.body.history.filter(row => row.section === "civil").length, 2);
  assert.ok(history.body.history.some(row => row.section === "civil" && row.version === 1 && row.data.firstNameLatin === "Amine"));
  assert.ok(history.body.history.some(row => row.reason === "Verified confidential date correction"));
  const [core] = await pool.execute("SELECT date_of_birth, place_of_birth, phone FROM employees WHERE employee_id = ?", [id]);
  assert.equal(core[0].date_of_birth, null);
  assert.equal(core[0].place_of_birth, null);
  assert.equal(core[0].phone, null);
});

test("explicit imported-employee attachment preserves matricule and reserves above later imported numeric prefixes", async () => {
  const [inserted] = await pool.execute(`INSERT INTO employees
    (employee_number, internal_code, first_name, last_name, date_of_birth)
    VALUES ('900000750099', '900000750099', 'Amine', 'Amine', '1975-01-01')`);
  const id = inserted.insertId;
  const attached = await request(`/api/hr/employees/${id}/career-records/civil`, {
    data: { data: civilData(12), expectedVersion: 0 } });
  assert.equal(attached.status, 201, JSON.stringify(attached.body));
  assert.equal(attached.body.employee.employeeNumber, "900000750099");
  assert.equal(attached.body.employee.internalCode, "900001750012");
  assert.equal(attached.body.employee.id, id);
  const changed = await request(`/api/hr/employees/${id}/career-records/civil`, {
    data: { data: { ...civilData(12), address: "Updated residence" }, expectedVersion: 1, reason: "Verified address correction" } });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.employee.employeeNumber, "900000750099");
});

test("moving encrypted payloads between employees is rejected without a successful read audit", async () => {
  const first = await request(`${apiRoot}/civil`, { data: { data: civilData(13), expectedVersion: 0 } });
  const second = await request(`${apiRoot}/civil`, { data: { data: civilData(14), expectedVersion: 0 } });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const firstId = first.body.employee.id;
  const secondId = second.body.employee.id;
  const [rows] = await pool.execute("SELECT employee_id, encrypted_payload FROM employee_career_records WHERE employee_id IN (?, ?) AND section = 'civil'", [firstId, secondId]);
  const firstPayload = rows.find(row => row.employee_id === firstId).encrypted_payload;
  const secondPayload = rows.find(row => row.employee_id === secondId).encrypted_payload;
  const [before] = await pool.execute("SELECT COUNT(*) AS count FROM audit_logs WHERE action_type = 'READ' AND entity_type = 'CAREER_RECORDS' AND entity_id = ?", [secondId]);
  try {
    await pool.execute("UPDATE employee_career_records SET encrypted_payload = ? WHERE employee_id = ? AND section = 'civil'", [firstPayload, secondId]);
    const rejected = await request(`/api/hr/employees/${secondId}/career-records`);
    assert.equal(rejected.status, 500);
    assertUnexpectedFailure(rejected.body);
      const personnel = await request(`/api/hr/employees/${secondId}`);
      assert.equal(personnel.status, 500);
      assertUnexpectedFailure(personnel.body);
      const [[invalidRead]] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
        WHERE entity_type = 'EMPLOYEE' AND action_type = 'READ' AND entity_id = ?`, [secondId]);
      assert.equal(Number(invalidRead.total), 0);
    const [after] = await pool.execute("SELECT COUNT(*) AS count FROM audit_logs WHERE action_type = 'READ' AND entity_type = 'CAREER_RECORDS' AND entity_id = ?", [secondId]);
    assert.equal(after[0].count, before[0].count);
  } finally {
    await pool.execute("UPDATE employee_career_records SET encrypted_payload = ? WHERE employee_id = ? AND section = 'civil'", [secondPayload, secondId]);
  }
});

test("Employees detail reads are employee-bound, audited and blocked by audit failure", async () => {
  const first = await request(`${apiRoot}/civil`, { data: { data: civilData(81), expectedVersion: 0 } });
  const second = await request(`${apiRoot}/civil`, { data: { data: civilData(82), expectedVersion: 0 } });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const firstId = first.body.employee.id, secondId = second.body.employee.id;
  for (const [id, index] of [[firstId, 81], [secondId, 82]]) {
    for (const session of [null, admin, employee])
      assert.equal((await request(`/api/hr/employees/${id}`, { session })).status, session ? 403 : 401);
    const read = await request(`/api/hr/employees/${id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.employee.career.links.employeeId, id);
    assert.equal(read.body.employee.career.records.civil.data.nin, civilData(index).nin);
    assert.equal(read.body.employee.career.records.initial, null);
    assert.equal(read.body.employee.career.records.current, null);
  }
  const [before] = await pool.execute("SELECT * FROM audit_logs WHERE entity_type = 'EMPLOYEE' AND entity_id = ?", [firstId]);
  assert.ok(!JSON.stringify(before).includes(civilData(81).nin));
  assert.ok(!JSON.stringify(before).includes(civilData(81).address));
  await pool.query(`CREATE TRIGGER block_linked_personnel_audit BEFORE INSERT ON audit_logs FOR EACH ROW
    BEGIN IF NEW.entity_type = 'EMPLOYEE' AND NEW.action_type = 'READ' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic audit outage'; END IF; END`);
  try {
    const rejected = await request(`/api/hr/employees/${firstId}`);
    assert.equal(rejected.status, 500);
    assertUnexpectedFailure(rejected.body);
    const [after] = await pool.execute("SELECT * FROM audit_logs WHERE entity_type = 'EMPLOYEE' AND entity_id = ?", [firstId]);
    assert.equal(after.length, before.length);
  } finally { await pool.query("DROP TRIGGER block_linked_personnel_audit"); }
});

test("birth hierarchy and single children are enforced before writes and persist through audited corrections", async () => {
  const payload = civilData(15);
  const [before] = await pool.query("SELECT COUNT(*) AS count FROM employees");
  for (const change of [{ birthDaira: "وهران" }, { birthCommune: "وهران" }, { childrenCount: "2" }]) {
    const rejected = await request(`${apiRoot}/civil`, { data: { data: { ...payload, ...change }, expectedVersion: 0 } });
    assert.equal(rejected.status, 400);
    assert.ok(!JSON.stringify(rejected.body).includes(payload.nin), "Validation errors must not echo identifiers");
  }
  const [after] = await pool.query("SELECT COUNT(*) AS count FROM employees");
  assert.equal(after[0].count, before[0].count, "Invalid locations or children must create no employee");
  delete payload.childrenCount;
  const created = await request(`${apiRoot}/civil`, { data: { data: payload, expectedVersion: 0 } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.record.data.childrenCount, "0");
  const id = created.body.employee.id;
  const corrected = await request(`/api/hr/employees/${id}/career-records/civil`, { data: {
    data: { ...payload, maritalStatus: "متزوج", childrenCount: "2", birthWilaya: "الجزائر", birthDaira: "الرويبة", birthCommune: "عين طاية" },
    expectedVersion: 1, reason: "Verified family and birth-location correction"
  } });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
  const loaded = await request(`/api/hr/employees/${id}/career-records`);
  assert.equal(loaded.body.records.civil.data.childrenCount, "2");
  assert.equal(loaded.body.records.civil.data.birthCommune, "عين طاية");
  const [revisions] = await pool.execute("SELECT version, encrypted_payload FROM employee_career_record_revisions WHERE employee_id = ? ORDER BY version", [id]);
  assert.deepEqual(revisions.map(row => row.version), [1, 2]);
  assert.ok(!JSON.stringify(revisions).includes(payload.nin));
  const [audit] = await pool.execute("SELECT COUNT(*) AS count FROM audit_logs WHERE entity_id = ? AND entity_type = 'CAREER_RECORD' AND action_type IN ('CREATE', 'UPDATE')", [id]);
  assert.equal(audit[0].count, 2);
});

test("career outputs require RH and CSRF, preserve saved data and commit auditable checksums before delivery", async () => {
  const created = await request(`${apiRoot}/civil`, { data: { data: civilData(901), expectedVersion: 0 } });
  assert.equal(created.status, 201);
  const id = created.body.employee.id;
  const code = created.body.employee.internalCode;
  const excelPath = "/api/hr/career-records/export";
  const printPath = `/api/hr/employees/${id}/career-records/print`;
  const post = (path, data, session = hr, token = session?.csrfToken) => fetch(`${baseUrl}${path}`, {
    method: "POST", headers: { Origin: baseUrl, "Content-Type": "application/json", "X-CSRF-Token": token || "",
      ...(session ? { Cookie: session.cookie } : {}) }, body: JSON.stringify(data) });
  const filters = { section: "civil", lang: "ar", internalCode: code };
  for (const [path, data] of [[excelPath, filters], [printPath, { lang: "ar" }]]) {
    for (const [session, expected] of [[null, 401], [employee, 403], [admin, 403]]) assert.equal((await post(path, data, session)).status, expected);
    assert.equal((await post(path, data, hr, "incorrect")).status, 403);
  }
  const file = await post(excelPath, filters);
  assert.equal(file.status, 200);
  assert.match(file.headers.get("content-type"), /spreadsheetml/u);
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.readUInt32LE(), 0x04034b50);
  const printed = await post(printPath, { lang: "ar" });
  assert.equal(printed.status, 200);
  const html = await printed.text();
  assert.ok(html.includes(civilData(901).nin)); assert.ok(html.includes(code));
  assert.match(html, /dir="rtl"/u); assert.doesNotMatch(html, /<script|encrypted_payload/u);
  const [audits] = await pool.execute("SELECT entity_type, new_values FROM audit_logs WHERE entity_type IN ('CAREER_REGISTER_EXPORT', 'CAREER_DOSSIER_PRINT') ORDER BY audit_id");
  assert.equal(audits.length, 2);
  const auditData = value => typeof value === "string" ? JSON.parse(value) : value;
  assert.equal(auditData(audits[0].new_values).sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(auditData(audits[1].new_values).sha256, createHash("sha256").update(html).digest("hex"));
  assert.ok(!JSON.stringify(audits).includes(civilData(901).nin));
  for (const section of ["initial", "current"]) {
    const saved = await request(`/api/hr/employees/${id}/career-records/${section}`, {
      data: { data: administrativeData(section), expectedVersion: 0, expectedCivilVersion: 1 } });
    assert.equal(saved.status, 201);
    const exported = await post(excelPath, { ...filters, section, lang: "fr" });
    assert.equal(exported.status, 200, `The ${section} register exports its saved columns and option labels`);
    assert.equal(Buffer.from(await exported.arrayBuffer()).readUInt32LE(), 0x04034b50);
  }
  const [latestAudit] = await pool.query("SELECT new_values FROM audit_logs WHERE entity_type = 'CAREER_REGISTER_EXPORT' ORDER BY audit_id DESC LIMIT 1");
  const exportedRecord = auditData(latestAudit[0].new_values).records[0];
  assert.equal(exportedRecord.employeeId, id);
  assert.equal(exportedRecord.civilVersion, 1);
  assert.ok(exportedRecord.referenceVersionId > 0 && exportedRecord.formReferenceVersionId > 0);
  await pool.query(`CREATE TRIGGER block_career_output_audit BEFORE INSERT ON audit_logs FOR EACH ROW
    BEGIN IF NEW.entity_type IN ('CAREER_REGISTER_EXPORT', 'CAREER_DOSSIER_PRINT') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Output audit unavailable'; END IF; END`);
  try {
    for (const [path, data] of [[excelPath, filters], [printPath, { lang: "ar" }]]) {
      const failed = await post(path, data); assert.equal(failed.status, 500);
      assertUnexpectedFailure(await failed.json());
    }
  } finally { await pool.query("DROP TRIGGER block_career_output_audit"); }
});

test("registry mode audits synthetic lookups and requires verified identity before saving", async () => {
  const raw = civilData(5555);
  const identity = {
    nin: raw.nin, firstNameAr: raw.firstNameAr, familyNameAr: raw.familyNameAr,
    firstNameLatin: raw.firstNameLatin, familyNameLatin: raw.familyNameLatin, birthDate: raw.birthDate,
    birthPlace: "Synthetic birthplace", birthRegistryCommuneCode: "00321"
  };
  let lookups = 0;
  const registry = { async lookup(nin) { lookups++; assert.equal(nin, identity.nin); return identity; } };
  const { createPersonnelProtection } = await import("../server/lib/personnel-protection.mjs");
  const options = { database: pool, seedDemo: false, logger() {}, civilRegistry: registry,
    personnelProtection: createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: key }) };
  await assert.rejects(createPortalServer(options), /Disable demo staff accounts/u);
  await new Promise(resolve => server.close(resolve));
  await pool.execute("UPDATE users SET account_status='DISABLED' WHERE username=?", ["admin"]);
  await pool.execute(`UPDATE users u JOIN user_profiles p ON p.user_id=u.user_id
    SET u.username=?, p.public_id=? WHERE u.username=?`, ["registry-tester@example.invalid", "registry-test-staff", "rh@example.com"]);
  server = await createPortalServer(options);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  hr = await login("registry-tester@example.invalid", "rhrh");
  employee = await login("employee@example.com", "employee");
  const path = "/api/hr/civil-registry/lookup";
  assert.equal((await request(path, { session: employee, data: { nin: identity.nin } })).status, 403);
  assert.equal((await request(path, { token: "bad", data: { nin: identity.nin } })).status, 403);
  assert.equal(lookups, 0);
  assert.equal((await request("/api/hr/form-references")).body.civilRegistryRequired, true);
  const lookup = await request(path, { data: { nin: identity.nin } });
  assert.equal(lookup.status, 200);
  assert.deepEqual(lookup.body.identity, identity);
  assert.equal(lookups, 1);
  const data = { ...raw, ...identity };
  for (const field of ["birthWilaya", "birthDaira", "birthCommune"]) delete data[field];
  const first = `${apiRoot}/civil`;
  assert.equal((await request(first, { data: { data, expectedVersion: 0 } })).status, 422);
  const proof = lookup.body.proof;
  const forged = { ...data, birthPlace: "Edited registry birthplace" };
  assert.equal((await request(first, { data: { data: forged, expectedVersion: 0, lookupProof: proof } })).status, 422);
  const saved = await request(first, { data: { data, expectedVersion: 0, lookupProof: proof } });
  assert.equal(saved.status, 201);
  assert.equal(saved.body.record.data.birthRegistryCommuneCode, "00321");
  assert.equal(saved.body.record.data.civilRegistryVerified, true);
  assert.equal(Object.hasOwn(saved.body.record.data, "birthWilaya"), false);
  const read = await request(`/api/hr/employees/${saved.body.employee.id}/career-records`);
  assert.equal(read.body.civilRegistryRequired, true);
  assert.equal(read.body.records.civil.data.birthPlace, identity.birthPlace);
  const [audit] = await pool.execute("SELECT action_type, new_values, description FROM audit_logs WHERE entity_type = ?", ["CIVIL_REGISTRY_LOOKUP"]);
  assert.deepEqual(audit.map(item => item.action_type).sort(), ["OTHER", "READ"]);
  assert.ok(!JSON.stringify(audit).includes(identity.nin));
  assert.ok(!JSON.stringify(audit).includes(identity.birthPlace));
  assert.ok(!JSON.stringify(audit).includes(proof));
});
