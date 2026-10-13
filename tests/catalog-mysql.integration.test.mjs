import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import mysql from "mysql2/promise";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { listDocumentTypes, listLeaveTypes } from "../server/db/catalog.mjs";
import { migrate } from "../server/db/migrate.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = ["host", "user", "password"].filter(key => config[key] === undefined);

test("MySQL ministry catalog migration preserves history and resolves annual balances by stable source key", {
  skip: missing.length ? `set TEST_DB_${missing.map(key => key.toUpperCase()).join(", TEST_DB_")} to a disposable MySQL server; credentials need CREATE/DROP DATABASE; DB_NAME/DB_USER/DB_PASSWORD are never read` : false
}, async () => {
  const schemaName = `spe_test_ministry_catalog_${randomUUID().replaceAll("-", "")}`;
  assert.match(schemaName, /^spe_test_ministry_catalog_[a-f0-9]{32}$/u);
  const admin = await mysql.createConnection(config);
  let pool;
  let legacyMigrationDir;
  try {
    await admin.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...config, database: schemaName, timezone: "Z", connectionLimit: 4 });
    const migrationsDir = fileURLToPath(new URL("../database/migrations/", import.meta.url));
    legacyMigrationDir = await mkdtemp(join(tmpdir(), "ministry-catalog-legacy-migrations-"));
    const legacy = (await readdir(migrationsDir)).filter(file => /^\d{3}_[a-z0-9_]+\.sql$/u.test(file) && Number(file.slice(0, 3)) <= 13);
    assert.ok(legacy.includes("013_security_rate_limits.sql"), "legacy fixtures must end at migration 013");
    for (const file of legacy) await copyFile(join(migrationsDir, file), join(legacyMigrationDir, file));
    await migrate(pool, legacyMigrationDir);

    const [employeeInsert] = await pool.execute(`INSERT INTO employees
      (employee_number, first_name, last_name) VALUES (?, ?, ?)`, [`MINISTRY-${randomUUID()}`, "Catalog", "Test"]);
    const employeeId = Number(employeeInsert.insertId);
    const [userInsert] = await pool.execute(`INSERT INTO users (username, password_hash, employee_id)
      VALUES (?, ?, ?)`, [`catalog-${randomUUID()}`, "test-only-placeholder", employeeId]);
    const userId = Number(userInsert.insertId);
    const [legacyCatalogBefore] = await pool.execute(`SELECT type_id, kind, name_fr, name_en, name_ar
      FROM document_catalog_types WHERE type_id IN ('workCertificate', 'salaryCertificate', 'employmentCertificate')
      ORDER BY type_id`);

    const customDocumentKey = `custom-doc-${randomUUID()}`;
    await pool.execute(`INSERT INTO document_catalog_types
      (type_id, kind, name_fr, name_en, name_ar) VALUES (?, 'autre', ?, ?, ?)`,
    [customDocumentKey, "Certificat de travail (ancien employé)", "Custom document", "وثيقة مخصصة"]);
    const [customLeaveType] = await pool.execute(`INSERT INTO leave_types (name, default_days, description)
      VALUES (?, NULL, ?)`, ["Congé annuel ministère", "custom-owned-description"]);
    const customLeaveId = Number(customLeaveType.insertId);
    const customLeaveTypeKey = `leave-custom-${randomUUID()}`;
    await pool.execute(`INSERT INTO leave_type_catalog
      (type_id, leave_type_id, name_en, name_ar, requires_balance)
      VALUES (?, ?, ?, ?, FALSE)`, [customLeaveTypeKey, customLeaveId, "Custom annual label", "تسمية مخصصة"]);

    const [docRequest] = await pool.execute(`INSERT INTO document_requests
      (employee_id, requested_by_user_id, document_type) VALUES (?, ?, 'salaryCertificate')`, [employeeId, userId]);
    const [leaveRequest] = await pool.execute(`INSERT INTO leave_requests
      (employee_id, leave_type_id, start_date, end_date, status, submitted_at, requested_by_user_id, requested_days)
      VALUES (?, ?, '2098-01-02', '2098-01-02', 'SUBMITTED', UTC_TIMESTAMP(), ?, 1)`,
    [employeeId, customLeaveId, userId]);

    await copyFile(join(migrationsDir, "014_ministry_document_catalog.sql"),
      join(legacyMigrationDir, "014_ministry_document_catalog.sql"));
    await migrate(pool, legacyMigrationDir);
    await migrate(pool, legacyMigrationDir);

    const [history] = await pool.execute(`SELECT r.document_request_id, r.document_type, d.active
      FROM document_requests r JOIN document_catalog_types d ON d.type_id = r.document_type
      WHERE r.document_request_id = ?`, [docRequest.insertId]);
    assert.equal(history.length, 1);
    assert.equal(history[0].document_type, "salaryCertificate");
    assert.equal(Number(history[0].active), 0, "retired type remains joined to its historic request");
    const [legacyCatalogAfter] = await pool.execute(`SELECT type_id, kind, name_fr, name_en, name_ar
      FROM document_catalog_types WHERE type_id IN ('workCertificate', 'salaryCertificate', 'employmentCertificate')
      ORDER BY type_id`);
    assert.deepEqual(legacyCatalogAfter, legacyCatalogBefore, "legacy row labels and kinds remain unchanged");
    const [legacyActive] = await pool.execute(`SELECT type_id, active FROM document_catalog_types
      WHERE type_id IN ('workCertificate', 'salaryCertificate', 'employmentCertificate') ORDER BY type_id`);
    assert.ok(legacyActive.every(row => Number(row.active) === 0));
    const [leaveHistory] = await pool.execute(`SELECT leave_request_id, leave_type_id FROM leave_requests
      WHERE leave_request_id = ?`, [leaveRequest.insertId]);
    assert.equal(leaveHistory.length, 1);
    assert.equal(Number(leaveHistory[0].leave_type_id), customLeaveId);

    const [customDocRows] = await pool.execute(`SELECT name_fr, active FROM document_catalog_types WHERE type_id = ?`, [customDocumentKey]);
    assert.equal(customDocRows[0].name_fr, "Certificat de travail (ancien employé)");
    assert.equal(Number(customDocRows[0].active), 1);
    const [customLeaveRows] = await pool.execute(`SELECT l.name, l.description FROM leave_types l
      JOIN leave_type_catalog c ON c.leave_type_id = l.leave_type_id WHERE c.type_id = ?`, [customLeaveTypeKey]);
    const [customLeaveById] = await pool.execute(`SELECT name, description FROM leave_types WHERE leave_type_id = ?`, [customLeaveId]);
    assert.equal(customLeaveRows.length, 1);
    assert.equal(customLeaveRows[0].name, "Congé annuel ministère");
    assert.equal(customLeaveRows[0].description, "custom-owned-description");
    assert.equal(customLeaveById[0].name, "Congé annuel ministère");
    assert.equal(customLeaveById[0].description, "custom-owned-description");

    const docs = await listDocumentTypes(pool);
    assert.deepEqual(docs.filter(item => ["formerWorkCertificate", "workVisaAttestation", "employmentDeclaration", "installationMinutes"].includes(item.id))
      .map(item => item.id).sort(), ["employmentDeclaration", "formerWorkCertificate", "installationMinutes", "workVisaAttestation"].sort());
    const leaves = await listLeaveTypes(pool);
    const ministry = leaves.filter(item => item.id.startsWith("ministry"));
    assert.deepEqual(ministry.map(item => item.id).sort(), ["ministryAnnual", "ministryAnnualAbroad", "ministryBirth",
      "ministryCircumcision", "ministryDeath", "ministryExceptional", "ministryMarriage", "ministryMaternity", "ministrySick"].sort());
    assert.equal(ministry.find(item => item.id === "ministryAnnual").balanceGroup, "ministryAnnual");
    assert.equal(ministry.find(item => item.id === "ministryAnnualAbroad").balanceGroup, "ministryAnnual");
    assert.equal(ministry.find(item => item.id === "ministryMaternity").defaultDays, null);
    assert.equal(ministry.find(item => item.id === "ministryBirth").defaultDays, 3);
    assert.equal(ministry.find(item => item.id === "ministryMaternity").templateReviewRequired, true);
    const [audits] = await pool.execute(`SELECT audit_id FROM audit_logs WHERE entity_type = 'MINISTRY_CATALOG_MIGRATION'`);
    assert.equal(audits.length, 1, "the migration audit is appended once across reruns");
  } finally {
    try {
      if (pool) await pool.end();
    } finally {
      try {
        await admin.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
      } finally {
        await admin.end();
        if (legacyMigrationDir) await rm(legacyMigrationDir, { recursive: true, force: true });
      }
    }
  }
});
