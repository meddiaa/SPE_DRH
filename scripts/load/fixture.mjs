// Synthetic identities only. This module never loads .env or accepts a schema name.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mysql from "mysql2/promise";
import { migrate } from "../../server/db/migrate.mjs";
import { openDatabase } from "../../server/db/mysql.mjs";
import { seedDevelopment } from "../../server/db/seed.mjs";
import { saveSession } from "../../server/db/sessions.mjs";
import { hashSessionToken, newToken } from "../../server/lib/crypto.mjs";
import { createPersonnelProtection } from "../../server/lib/personnel-protection.mjs";
import { createPortalServer } from "../../server/server.mjs";
import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { paperIssueFields } from "../../src/shared/ministry-papers.js";
import { safeFixtureBase } from "./config.mjs";

const schemaPattern = /^spe_drh_pdf_load_[a-f0-9]{24}$/u;
export const syntheticCivil = index => Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
  field.name === "nin" ? `0000000000${String(index + 1).padStart(4, "0")}0000` :
  field.name === "socialSecurityNumber" ? `75${String(index + 1).padStart(12, "0")}` :
  field.name === "phone" ? "0500000001" : field.name === "firstNameLatin" ? "Load" :
  field.name === "familyNameLatin" ? `Synthetic ${String.fromCharCode(65 + Math.floor(index / 26), 65 + index % 26)}` :
  field.name === "familyNameAr" ? `تجريبي ${"ابتثجحخدذرزسشصضطظعغفقكلمنهوي"[Math.floor(index / 26)]}${"ابتثجحخدذرزسشصضطظعغفقكلمنهوي"[index % 26]}` : field.options?.[0]?.value ??
  (field.name.endsWith("Ar") ? "أمين" : field.name.endsWith("Latin") ? "Synthetic" :
    field.type === "date" ? "1975-01-01" : field.type === "number" ? "0" : "Synthetic fixture")
]));
const syntheticAdministrative = section => Object.fromEntries(
  administrativeStatusForms[section === "initial" ? "careerInitialSituation" : "careerCurrentSituation"].fields
    .filter(field => !field.readonly).map(field => [field.name, field.name === "seniorPositionLevel" ? "1" :
      field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "0" : "Synthetic fixture")]));

export async function callFixture(base, actor, method, path, body) {
  safeFixtureBase(base);
  const response = await fetch(`${base}${path}`, { method, redirect: "error", signal: AbortSignal.timeout(45000),
    headers: { Cookie: actor.cookie, ...(method !== "GET" ? { Origin: base,
      "Content-Type": "application/json", "X-CSRF-Token": actor.csrfToken } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, bytes,
    body: response.headers.get("content-type")?.includes("application/json") ? JSON.parse(bytes.toString("utf8")) : null };
}

function paperData(templateKey) {
  return Object.fromEntries(paperIssueFields(templateKey).map(field => [field.key,
    field.type === "date" ? field.key === "employmentEnd" ? "2025-01-01" : "2020-01-01" :
      field.script === "arabic" ? "مهندس تجريبي" : field.script === "latin" ? "Synthetic engineer" : "LOAD-TEST-1"]));
}

export async function createLoadFixture(config, converter, { jobCount = 35, progress = () => {} } = {}) {
  const schema = `spe_drh_pdf_load_${randomBytes(12).toString("hex")}`;
  assert.match(schema, schemaPattern);
  const root = await mysql.createConnection(config);
  let pool, server, created = false, closed = false;
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  const dispose = async () => {
    if (closed) return;
    closed = true;
    try { if (server?.listening) { server.closeIdleConnections(); await new Promise(resolve => server.close(resolve)); } }
    finally {
      try { if (pool) await pool.end(); }
      finally {
        try { if (created && schemaPattern.test(schema)) await root.query(`DROP DATABASE \`${schema}\``); }
        finally { await root.end(); }
      }
    }
  };
  try {
    await root.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    created = true;
    pool = await openDatabase({ ...config, database: schema, timezone: "Z", connectionLimit: 10 });
    await migrate(pool);
    await seedDevelopment(pool);
    async function actor(userId, employeeId) {
      const token = newToken(), csrfToken = newToken();
      await saveSession(pool, hashSessionToken(token), userId, csrfToken, Date.now() + 4 * 3600000);
      return { cookie: `portal_session=${token}`, csrfToken, userId: Number(userId), employeeId: Number(employeeId) };
    }
    const [seeded] = await pool.query("SELECT user_id, employee_id, username FROM users");
    const hrRow = seeded.find(row => row.username === "rh@example.com");
    const adminRow = seeded.find(row => row.username === "admin");
    const actors = { hr: await actor(hrRow.user_id, hrRow.employee_id), admin: await actor(adminRow.user_id, adminRow.employee_id), employees: [] };
    server = await createPortalServer({ database: pool, environment: "development", seedDemo: false,
      personnelProtection: protection, paperConverter: converter, logger() {} });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const baseUrl = safeFixtureBase(`http://127.0.0.1:${server.address().port}`);
    const [[hash]] = await pool.query("SELECT password_hash FROM users WHERE username = 'employee@example.com'");
    const [[role]] = await pool.query("SELECT role_id FROM roles WHERE role_name = 'employee'");
    const employeeIds = [], careerUpdates = [], mixedCareerUpdates = [];
    for (let index = 0; index < 100; index++) {
      const saved = await callFixture(baseUrl, actors.hr, "POST", "/api/hr/career-records/civil",
        { data: syntheticCivil(index), expectedVersion: 0 });
      assert.equal(saved.status, 201, `Synthetic civil setup failed (${saved.status}); fields: ${(saved.body?.fields || []).join(",")}`);
      const employeeId = saved.body.employee.id;
      employeeIds.push(employeeId);
      for (const section of ["initial", "current"]) {
        const data = syntheticAdministrative(section);
        const result = await callFixture(baseUrl, actors.hr, "POST", `/api/hr/employees/${employeeId}/career-records/${section}`,
          { data, expectedVersion: 0, expectedCivilVersion: 1 });
        assert.equal(result.status, 201, `Synthetic ${section} setup failed (${result.status}); fields: ${(result.body?.fields || []).join(",")}`);
        if (section === "current" && index >= 50 && index < 70) careerUpdates.push({ employeeId, section, data,
          expectedVersion: 1, expectedCivilVersion: 1, reason: "Synthetic load correction" });
        if (section === "current" && index >= 70 && index < 90) mixedCareerUpdates.push({ employeeId, section, data,
          expectedVersion: 1, expectedCivilVersion: 1, reason: "Synthetic mixed-load correction" });
      }
      const [user] = await pool.execute("INSERT INTO users (username, password_hash, employee_id) VALUES (?, ?, ?)",
        [`load-${index}@example.test`, hash.password_hash, employeeId]);
      await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [user.insertId, role.role_id]);
      await pool.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
        [user.insertId, `load-${index}`, "Synthetic load employee"]);
      actors.employees.push(await actor(user.insertId, employeeId));
    }
    progress("Prepared 100 synthetic employees with linked civil/initial/current records");
    const documents = (await callFixture(baseUrl, actors.employees[0], "GET", "/api/document-types")).body.types;
    const leaves = (await callFixture(baseUrl, actors.employees[0], "GET", "/api/leave-types")).body.types;
    const definitions = documents.filter(type => type.active).map(type => ({ kind: "document", ...type,
      language: type.templateKey === "visa-attestation" ? "fr" : "ar" }));
    definitions.push(...leaves.filter(type => type.active && type.templateKey !== "exceptional-leave").map(type =>
      ({ kind: "leave", ...type, language: "ar" })));
    for (const language of ["ar", "fr", "en"]) {
      const body = language === "ar" ? "وثيقة تجريبية. الموظف: {{employeeName}}. الرقم: {{employeeNumber}}" :
        language === "fr" ? "Document de test. Employé : {{employeeName}}. Numéro : {{employeeNumber}}" :
          "Synthetic document. Employee: {{employeeName}}. Number: {{employeeNumber}}";
      const result = await callFixture(baseUrl, actors.admin, "POST", "/api/admin/document-types", {
        kind: "attestation", names: { fr: `Modèle de test ${language}`, en: `Test template ${language}`, ar: `نموذج تجريبي ${language}` },
        template: { language, title: language === "ar" ? "وثيقة تجريبية" : "Synthetic load template", body } });
      assert.equal(result.status, 201, "Synthetic text-template setup failed");
      definitions.push({ kind: "document", ...result.body.type, language });
    }
    assert.equal(definitions.length, 15);
    const pdfJobs = [];
    for (let index = 0; index < jobCount; index++) {
      const type = definitions[index % definitions.length];
      const ownerIndex = index;
      const owner = actors.employees[ownerIndex];
      const isLeave = type.kind === "leave";
      const details = Object.fromEntries((type.requestFields || []).filter(field => field.required).map(field =>
        [field.key, field.type === "date" ? "2020-01-01" : field.type === "number" ? "1" : "معلومة تجريبية"]));
      const days = type.templateKey === "maternity-leave" ? 150 : ["annual-leave", "annual-leave-abroad", "sick-leave"].includes(type.templateKey) ? 5 : 3;
      const startDate = "2090-01-01";
      const endDate = new Date(Date.UTC(2090, 0, days)).toISOString().slice(0, 10);
      const path = isLeave ? "/api/leave-requests" : "/api/document-requests";
      const result = await callFixture(baseUrl, owner, "POST", path,
        { typeId: type.id, details, ...(isLeave ? { startDate, endDate } : {}) });
      assert.equal(result.status, 201, `Synthetic ${type.templateKey || "custom"} submission failed (${result.status})`);
      const id = result.body.request.id;
      if (!isLeave) assert.equal((await callFixture(baseUrl, actors.hr, "POST", `${path}/${id}/take`, {})).status, 200);
      if (isLeave && type.requiresBalance) {
        const balance = await callFixture(baseUrl, actors.hr, "POST", "/api/hr/leave-balances", {
          employeeNumber: result.body.request.employeeNumber, typeId: type.id, year: 2090,
          allocatedDays: 365, reason: "Synthetic load entitlement only" });
        assert.equal(balance.status, 200, "Synthetic entitlement setup failed");
      }
      assert.equal((await callFixture(baseUrl, actors.hr, "POST", `${path}/${id}/approve`, {})).status, 200);
      const loadPhase = index < 15 ? "pdf-single" : index < 17 ? "pdf-burst2" : index < 22 ? "pdf-burst5" :
        index < 32 ? "pdf-burst10" : "mixed";
      pdfJobs.push({ id, kind: isLeave ? "leave" : "document", language: type.language, ownerIndex, loadPhase,
        templateKey: type.templateKey || `custom-${type.language}`, templateReviewRequired: type.templateReviewRequired === true,
        paperData: type.templateKey ? paperData(type.templateKey) : {} });
    }
    progress(`Prepared ${pdfJobs.length} distinct approved requests across 15 original/custom models`);
    return { publicFixture: { baseUrl, actors, pdfJobs, employeeIds, careerUpdates, mixedCareerUpdates }, pool, protection, dispose };
  } catch (error) { await dispose(); throw error; }
}
