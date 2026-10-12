import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { createPortalServer } from "../server/server.mjs";
import { openDatabase } from "../server/db/mysql.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { ensureInitialCareerReferenceSnapshot } from "../server/db/career-references.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { algeriaToday } from "../src/shared/career-dates.js";
import { civilStatusFields } from "../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../src/features/hr/administrative-status-fields.js";

const requiredTestEnv = ["TEST_DB_USER", "TEST_DB_PASSWORD"];
const missing = requiredTestEnv.filter(key => process.env[key] === undefined);
const schemaPattern = /^spe_career_ref_link_[a-f0-9]{32}$/u;
const apiRoot = "/api/hr/career-records";
const referencesPath = "/api/admin/career-references";
const encryptionKey = randomBytes(32).toString("base64");
let pool;
let server;
let adminConnection;
let schemaName;
let baseUrl;
let hr;
let admin;
let employee;

function civilData(sequence) {
  return Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
    field.name === "nin" ? `0000000000${String(sequence).padStart(4, "0")}0000` :
    field.name === "socialSecurityNumber" ? `75${String(sequence).padStart(12, "0")}` :
    field.name === "phone" ? "0500000001" : field.name === "address" ? "Synthetic private address" :
    field.options?.[0].value ?? (field.name.endsWith("Ar") ? "\u0623\u0645\u064a\u0646" :
      field.name.endsWith("Latin") ? "Amine" : field.type === "date" ? "1975-01-01" :
        field.type === "number" ? "0" : "Synthetic confidential example")
  ]));
}

function administrativeData(section, { rank, seniorFunction, seniorityHeader, gradeStep = "0" } = {}) {
  const page = section === "initial" ? "careerInitialSituation" : "careerCurrentSituation";
  const fields = administrativeStatusForms[page].fields;
  const data = Object.fromEntries(fields.filter(field => !field.readonly && !field.calculated).map(field =>
    [field.name, field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" :
      field.type === "number" ? "1" : "Synthetic administrative data")]));
  if (rank) {
    if (section === "initial") data.recruitmentGrade = rank;
    else data.currentGrade = rank;
  }
  data.seniorFunction = seniorFunction ?? data.seniorFunction;
  data.seniorFunctionSeniority = seniorityHeader ?? data.seniorFunctionSeniority;
  if (section === "current") data.gradeStep = gradeStep;
  if (section === "initial") {
    Object.assign(data, {
      recruitmentStartDate: "2020-02-03",
      recruitmentDecisionNumber: "INITIAL-DECISION-2020",
      recruitmentDecisionDate: "2020-02-04",
      recruitmentFinancialVisaNumber: "INITIAL-VISA-2020",
      recruitmentFinancialVisaDate: "2020-02-05"
    });
  }
  return data;
}

async function request(path, { session = path.startsWith(referencesPath) ? admin : hr, data, origin = baseUrl, token, method = data ? "POST" : "GET" } = {}) {
  const response = await fetch(`${baseUrl}${path}`, { method,
    headers: { ...(session ? { Cookie: session.cookie } : {}), ...(data ? {
      Origin: origin, "Content-Type": "application/json", "X-CSRF-Token": token ?? session?.csrfToken
    } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}) });
  return { status: response.status, body: await response.json() };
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

async function startPortal() {
  server = await createPortalServer({ database: pool, seedDemo: false, logger() {},
    personnelProtection: createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: encryptionKey }) });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  hr = await login("rh@example.com", "rhrh");
  admin = await login("admin", "admin");
  employee = await login("employee@example.com", "employee");
}

test("career records pin calculations to reference versions and expose the seven initial-register aliases", {
  skip: missing.length ? `set TEST_DB_USER and TEST_DB_PASSWORD (and optional TEST_DB_HOST/TEST_DB_PORT) for a disposable MySQL test server; credentials need CREATE/DROP DATABASE and CREATE TRIGGER; no DB_NAME or production DB credentials are read` : false
}, async () => {
  const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
  schemaName = `spe_career_ref_link_${randomUUID().replaceAll("-", "")}`;
  assert.match(schemaName, schemaPattern);
  adminConnection = await mysql.createConnection(config);
  try {
    await adminConnection.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = await openDatabase({ ...config, database: schemaName, timezone: "Z", connectionLimit: 8 });
    await migrate(pool);
    const originalReferences = await ensureInitialCareerReferenceSnapshot(pool);
    await seedDevelopment(pool);
    await startPortal();

    const referenceList = await request(referencesPath);
    assert.equal(referenceList.status, 200);
    assert.equal(referenceList.body.active.version, 1);
    assert.equal(referenceList.body.active.status, "PROVISIONAL");
    assert.equal(referenceList.body.active.source, "supplied-workbook");

    assert.equal((await request("/api/hr/career-references")).status, 404, "the old HR management route is removed");
    const [referencePermissions] = await pool.execute(`SELECT r.role_name FROM role_permissions rp
      JOIN roles r ON r.role_id = rp.role_id JOIN permissions p ON p.permission_id = rp.permission_id
      WHERE p.permission_code = 'career_references.manage'`);
    assert.deepEqual(referencePermissions.map(row => row.role_name), ["admin"]);
    for (const session of [hr, employee]) {
      assert.equal((await request(referencesPath, { session })).status, 403);
      assert.equal((await request(`${referencesPath}/${originalReferences.id}`, { session })).status, 403);
      assert.equal((await request(referencesPath, { session, data: {
        data: originalReferences.data, source: "hr-correction", reason: "Unauthorized publication",
        expectedVersion: 1, effectiveFrom: originalReferences.effectiveFrom
      } })).status, 403);
    }
    assert.equal((await request(referencesPath, { data: {
      data: originalReferences.data, source: "hr-correction", reason: "Cross origin publication",
      expectedVersion: 1, effectiveFrom: originalReferences.effectiveFrom
    }, origin: "https://untrusted.invalid" })).status, 403);
    assert.equal((await request(referencesPath, { data: {
      data: originalReferences.data, source: "hr-correction", reason: "Invalid csrf publication",
      expectedVersion: 1, effectiveFrom: originalReferences.effectiveFrom
    }, token: "invalid" })).status, 403);

    const tomorrow = new Date(`${algeriaToday()}T12:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const futureDate = tomorrow.toISOString().slice(0, 10);
    const [civilBeforeFutureDate] = await pool.execute("SELECT COUNT(*) AS count FROM employee_career_records WHERE section = 'civil'");
    const futureBirth = await request(`${apiRoot}/civil`, { data: {
      data: { ...civilData(100), birthDate: futureDate }, expectedVersion: 0
    } });
    assert.equal(futureBirth.status, 400, "future birth dates must be rejected by the career-record API");
    const [civilAfterFutureDate] = await pool.execute("SELECT COUNT(*) AS count FROM employee_career_records WHERE section = 'civil'");
    assert.equal(Number(civilAfterFutureDate[0].count), Number(civilBeforeFutureDate[0].count));
    const futurePublication = await request(referencesPath, { data: {
      data: originalReferences.data, source: "hr-correction", reason: "Future effective date",
      expectedVersion: 1, effectiveFrom: futureDate
    } });
    assert.equal(futurePublication.status, 400);
    assert.equal((await request(referencesPath)).body.active.version, 1);

    const gradeOneRank = originalReferences.data.rankCategoryTable.find(row => row.category === 1).rank;
    const initialFunction = originalReferences.data.seniorFunctionCategoryTable[0].function;
    const initialHeader = originalReferences.data.seniorityHeaders[0];
    const firstCivil = await request(`${apiRoot}/civil`, { data: { data: civilData(101), expectedVersion: 0 } });
    assert.equal(firstCivil.status, 201, JSON.stringify(firstCivil.body));
    const employeeId = firstCivil.body.employee.id;

    const initialInput = administrativeData("initial", { rank: gradeOneRank, seniorFunction: initialFunction,
      seniorityHeader: initialHeader });
    const initialSaved = await request(`/api/hr/employees/${employeeId}/career-records/initial`, { data: {
      data: initialInput, expectedVersion: 0, expectedCivilVersion: 1
    } });
    assert.equal(initialSaved.status, 201, JSON.stringify(initialSaved.body));
    assert.equal(initialSaved.body.record.referenceVersionId, originalReferences.id);
    const sevenAliases = {
      recruitmentGrade: initialInput.recruitmentGrade,
      administrativeStatus: initialInput.administrativeStatus,
      recruitmentStartDate: initialInput.recruitmentStartDate,
      recruitmentDecisionNumber: initialInput.recruitmentDecisionNumber,
      recruitmentDecisionDate: initialInput.recruitmentDecisionDate,
      recruitmentFinancialVisaNumber: initialInput.recruitmentFinancialVisaNumber,
      recruitmentFinancialVisaDate: initialInput.recruitmentFinancialVisaDate
    };
    assert.ok(Object.values(sevenAliases).every(Boolean));

    const initialRegister = await request(`${apiRoot}?section=initial&internalCode=${firstCivil.body.employee.internalCode}`);
    assert.equal(initialRegister.status, 200);
    assert.equal(initialRegister.body.employees.length, 1);
    for (const [property, value] of Object.entries(sevenAliases)) {
      assert.equal(initialRegister.body.employees[0][property], String(value).trim(), `${property} should be saved and shown, not a dash`);
    }

    const currentInput = administrativeData("current", { rank: gradeOneRank, seniorFunction: initialFunction,
      seniorityHeader: initialHeader, gradeStep: "0" });
    const firstCurrent = await request(`/api/hr/employees/${employeeId}/career-records/current`, { data: {
      data: currentInput, expectedVersion: 0, expectedCivilVersion: 1
    } });
    assert.equal(firstCurrent.status, 201, JSON.stringify(firstCurrent.body));
    assert.equal(firstCurrent.body.record.referenceVersionId, originalReferences.id);
    const v1GradeIndex = originalReferences.data.gradeIndexTable.find(row => row.category === 1).minimumIndex;
    assert.equal(Number(firstCurrent.body.record.data.gradeIndex), v1GradeIndex);

    const changedReferences = structuredClone(originalReferences.data);
    const categoryOne = changedReferences.gradeIndexTable.find(row => row.category === 1);
    categoryOne.minimumIndex += 500;
    await pool.query(`CREATE TRIGGER career_reference_record_link_audit_failure BEFORE INSERT ON audit_logs
      FOR EACH ROW BEGIN IF NEW.entity_type = 'CAREER_REFERENCE_SNAPSHOT' AND NEW.action_type = 'CREATE'
      THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test-only rollback probe'; END IF; END`);
    const [beforeFailedPublish] = await pool.execute(`SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'CAREER_REFERENCE_SNAPSHOT'`);
    const failedPublish = await request(referencesPath, { data: { data: changedReferences, source: "hr-correction",
      reason: "Force rollback of snapshot and audit", expectedVersion: 1, effectiveFrom: originalReferences.effectiveFrom } });
    assert.equal(failedPublish.status, 500);
    await pool.query("DROP TRIGGER career_reference_record_link_audit_failure");
    assert.equal((await request(referencesPath)).body.active.version, 1);
    const [afterFailedPublish] = await pool.execute(`SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'CAREER_REFERENCE_SNAPSHOT'`);
    assert.equal(Number(afterFailedPublish[0].count), Number(beforeFailedPublish[0].count));
    const [versionsAfterRollback] = await pool.execute("SELECT COUNT(*) AS count FROM career_reference_snapshots");
    assert.equal(Number(versionsAfterRollback[0].count), 1);

    const successfulPublish = await request(referencesPath, { data: { data: changedReferences, source: "hr-correction",
      reason: "Verified provisional reference correction", expectedVersion: 1, effectiveFrom: originalReferences.effectiveFrom } });
    assert.equal(successfulPublish.status, 201, JSON.stringify(successfulPublish.body));
    const v2 = successfulPublish.body.snapshot;
    assert.equal(v2.version, 2);
    assert.equal(v2.status, "PROVISIONAL");

    const detailAfterPublish = await request(`/api/hr/employees/${employeeId}/career-records`);
    assert.equal(detailAfterPublish.status, 200);
    assert.equal(detailAfterPublish.body.records.current.referenceVersionId, originalReferences.id);
    assert.equal(Number(detailAfterPublish.body.records.current.data.gradeIndex), Number(v1GradeIndex));
    assert.deepEqual(new Set(detailAfterPublish.body.references.snapshots.map(snapshot => snapshot.id)),
      new Set([originalReferences.id, v2.id]));

    const correctionInput = { ...currentInput, gradeStep: "1" };
    const corrected = await request(`/api/hr/employees/${employeeId}/career-records/current`, { data: {
      data: correctionInput, expectedVersion: 1, expectedCivilVersion: 1, reason: "Verified career record correction"
    } });
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
    assert.equal(corrected.body.record.referenceVersionId, originalReferences.id);
    assert.equal(Number(corrected.body.record.data.gradeIndex),
      originalReferences.data.gradeIndexTable.find(row => row.category === 1).minimumIndex +
      originalReferences.data.gradeIndexTable.find(row => row.category === 1).steps[1]);

    const secondCivil = await request(`${apiRoot}/civil`, { data: { data: civilData(102), expectedVersion: 0 } });
    assert.equal(secondCivil.status, 201, JSON.stringify(secondCivil.body));
    const secondCurrent = await request(`/api/hr/employees/${secondCivil.body.employee.id}/career-records/current`, { data: {
      data: currentInput, expectedVersion: 0, expectedCivilVersion: 1
    } });
    assert.equal(secondCurrent.status, 201, JSON.stringify(secondCurrent.body));
    assert.equal(secondCurrent.body.record.referenceVersionId, v2.id);
    assert.equal(Number(secondCurrent.body.record.data.gradeIndex), Number(categoryOne.minimumIndex));

    const history = await request(`/api/hr/employees/${employeeId}/career-records/history`);
    assert.equal(history.status, 200);
    assert.equal(Number(history.body.history.find(row => row.section === "current" && row.version === 1).data.gradeIndex), v1GradeIndex);
    assert.equal(Number(history.body.history.find(row => row.section === "current" && row.version === 2).data.gradeIndex),
      v1GradeIndex + originalReferences.data.gradeIndexTable.find(row => row.category === 1).steps[1]);
    const [revisionPins] = await pool.execute(`SELECT version, reference_version_id FROM employee_career_record_revisions
      WHERE employee_id = ? AND section = 'current' ORDER BY version`, [employeeId]);
    assert.deepEqual(revisionPins.map(row => Number(row.reference_version_id)), [originalReferences.id, originalReferences.id]);
  } finally {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
    } finally {
      try {
        if (pool) await pool.end();
      } finally {
        if (adminConnection) {
          try {
            if (schemaPattern.test(schemaName || "")) await adminConnection.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
          } finally {
            await adminConnection.end();
          }
        }
      }
    }
  }
});
