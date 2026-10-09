import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import mysql from "mysql2/promise";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { migrate } from "../server/db/migrate.mjs";
import { ensureInitialCareerReferenceSnapshot, getActiveCareerReferences,
  getCareerReferenceSnapshot, getCareerReferenceVersions, publishCareerReferenceSnapshot } from "../server/db/career-references.mjs";
import { inTransaction } from "../server/db/mysql.mjs";

const testConfig = {
  host: process.env.CAREER_REFERENCE_TEST_DB_HOST,
  port: Number(process.env.CAREER_REFERENCE_TEST_DB_PORT || 3306),
  user: process.env.CAREER_REFERENCE_TEST_DB_USER,
  password: process.env.CAREER_REFERENCE_TEST_DB_PASSWORD
};
const missing = ["host", "user", "password"].filter(key => testConfig[key] === undefined);

test("MySQL career reference snapshots seed, backfill, publish, rollback, pin, and survive restart", {
  skip: missing.length ? `set CAREER_REFERENCE_TEST_DB_${missing.map(key => key.toUpperCase()).join(", CAREER_REFERENCE_TEST_DB_")} to a disposable MySQL test server (credentials need CREATE/DROP DATABASE and CREATE TRIGGER); DB_NAME/DB_USER/DB_PASSWORD are never used` : false
}, async () => {
  const schemaName = `spe_test_career_reference_${randomUUID().replaceAll("-", "")}`;
  assert.match(schemaName, /^spe_test_career_reference_[a-f0-9]{32}$/u);
  const admin = await mysql.createConnection(testConfig);
  let pool;
  let legacyMigrationDir;
  try {
    await admin.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...testConfig, database: schemaName, timezone: "Z", connectionLimit: 3 });
    const allMigrationDir = fileURLToPath(new URL("../database/migrations/", import.meta.url));
    legacyMigrationDir = await mkdtemp(join(tmpdir(), "career-reference-legacy-migrations-"));
    const legacyMigrations = (await readdir(allMigrationDir)).filter(file => /^00[1-8]_[a-z0-9_]+\.sql$/u.test(file));
    assert.ok(legacyMigrations.length > 0, "legacy migration fixtures must include migrations 001 through 008");
    for (const migration of legacyMigrations) await copyFile(join(allMigrationDir, migration), join(legacyMigrationDir, migration));
    await migrate(pool, legacyMigrationDir);

    const [actorResult] = await pool.execute(`INSERT INTO users (username, password_hash) VALUES (?, ?)` ,
      [`reference-test-${randomUUID()}`, "not-a-login-test-hash"]);
    const actorUserId = Number(actorResult.insertId);
    const [employeeResult] = await pool.execute(`INSERT INTO employees (employee_number, first_name, last_name)
      VALUES (?, ?, ?)`, [`CAREER-REF-${randomUUID()}`, "Test", "Reference"]);
    const employeeId = Number(employeeResult.insertId);
    await pool.execute(`INSERT INTO employee_career_records
      (employee_id, section, version, encrypted_payload, updated_by_user_id, created_at, updated_at)
      VALUES (?, 'current', 1, 'preserve-this-payload', ?, UTC_TIMESTAMP(3), '2001-02-03 04:05:06.789')`, [employeeId, actorUserId]);
    await pool.execute(`INSERT INTO employee_career_record_revisions
      (employee_id, section, version, encrypted_payload, actor_user_id, created_at)
      VALUES (?, 'current', 1, 'preserve-this-payload', ?, UTC_TIMESTAMP(3))`, [employeeId, actorUserId]);

    const [legacyUpdatedAt] = await pool.execute(`SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS updated_at
      FROM employee_career_records WHERE employee_id = ?`, [employeeId]);
    await migrate(pool);
    const seed = await ensureInitialCareerReferenceSnapshot(pool);
    assert.equal(seed.version, 1);
    assert.equal(seed.source, "supplied-workbook");
    assert.equal(seed.status, "PROVISIONAL");
    assert.equal((await ensureInitialCareerReferenceSnapshot(pool)).id, seed.id);
    const [pinned] = await pool.execute(`SELECT reference_version_id, encrypted_payload,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS updated_at
      FROM employee_career_records WHERE employee_id = ?`, [employeeId]);
    const [pinnedRevision] = await pool.execute(`SELECT reference_version_id, encrypted_payload FROM employee_career_record_revisions WHERE employee_id = ?`, [employeeId]);
    assert.equal(Number(pinned[0].reference_version_id), seed.id);
    assert.equal(pinned[0].encrypted_payload, "preserve-this-payload");
    assert.equal(pinned[0].updated_at, legacyUpdatedAt[0].updated_at, "reference pinning must preserve legacy updated_at metadata");
    assert.equal(Number(pinnedRevision[0].reference_version_id), seed.id);
    assert.equal(pinnedRevision[0].encrypted_payload, "preserve-this-payload");

    const data = structuredClone(seed.data);
    data.gradeIndexTable[0].minimumIndex++;
    const published = await publishCareerReferenceSnapshot(pool, { data, source: "hr-correction", reason: "Test reference correction",
      expectedVersion: 1, effectiveFrom: seed.effectiveFrom, actorUserId, ip: "127.0.0.1" });
    assert.equal(published.status, 201);
    assert.equal(published.snapshot.version, 2);
    assert.equal(published.snapshot.status, "PROVISIONAL");

    await pool.query(`CREATE TRIGGER career_reference_test_audit_failure BEFORE INSERT ON audit_logs
      FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test-only rollback probe'`);
    const failedData = structuredClone(published.snapshot.data);
    failedData.gradeIndexTable[0].minimumIndex++;
    await assert.rejects(() => publishCareerReferenceSnapshot(pool, { data: failedData, source: "hr-correction",
      reason: "Force audit failure to test transaction rollback", expectedVersion: 2,
      effectiveFrom: seed.effectiveFrom, actorUserId, ip: "127.0.0.1" }));
    assert.equal((await getActiveCareerReferences(pool)).version, 2);
    assert.equal((await getCareerReferenceVersions(pool)).length, 2);

    await assert.rejects(() => pool.execute(`UPDATE employee_career_records SET reference_version_id = 999999999 WHERE employee_id = ?`, [employeeId]),
      error => error.code === "ER_NO_REFERENCED_ROW_2");
    const [afterFailedPin] = await pool.execute(`SELECT reference_version_id FROM employee_career_records WHERE employee_id = ?`, [employeeId]);
    assert.equal(Number(afterFailedPin[0].reference_version_id), seed.id);

    await pool.end();
    pool = mysql.createPool({ ...testConfig, database: schemaName, timezone: "Z", connectionLimit: 3 });
    await inTransaction(pool, async db => {
      const reopened = await getActiveCareerReferences(db);
      assert.equal(reopened.version, 2);
      assert.equal((await getCareerReferenceSnapshot(db, seed.id)).fingerprint, seed.fingerprint);
    });
  } finally {
    try {
      if (pool) await pool.end();
    } finally {
      try {
        await admin.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
      } finally {
        try {
          await admin.end();
        } finally {
          if (legacyMigrationDir) await rm(legacyMigrationDir, { recursive: true, force: true });
        }
      }
    }
  }
});
