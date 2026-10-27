import assert from "node:assert/strict";
import test from "node:test";
import { runtimeGrants } from "../server/db/runtime-grants.mjs";
import { migrationDatabaseConfig } from "../server/db/mysql.mjs";

test("runtime grant plan omits DDL and protects audits, revisions and migration history", () => {
  const sql = runtimeGrants({ database: "fixture", user: "runtime_fixture", tables: ["employees", "audit_logs",
    "employee_career_record_revisions", "portal_sessions", "security_rate_limits", "schema_migrations", "audit_export_outbox"] });
  assert.match(sql[0], /SELECT, INSERT, UPDATE/u);
  for (const line of [sql[1], sql[2]]) { assert.match(line, /SELECT, INSERT ON/u); assert.doesNotMatch(line, /UPDATE|DELETE/u); }
  assert.match(sql[3], /DELETE/u); assert.match(sql[4], /DELETE/u);
  assert.match(sql[5], /^GRANT SELECT ON/u);
  assert.doesNotMatch(sql.join("\n"), /ALL|CREATE|DROP|ALTER|TRIGGER|GRANT OPTION|audit_export_outbox/u);
  assert.throws(() => runtimeGrants({ database: "fixture", user: "root", tables: [] }));
  assert.throws(() => runtimeGrants({ database: "fixture", user: "a'; DROP USER x", tables: [] }));
  const policy = runtimeGrants({ database: "fixture", user: "runtime_fixture", tables: ["users", "user_roles", "career_reference_snapshots", "document_files", "payroll_records"] });
  assert.match(policy[0], /SELECT, INSERT, UPDATE \(last_login\)/u);
  assert.match(policy[1], /^GRANT SELECT, INSERT ON/u);
  assert.doesNotMatch(policy[1], /UPDATE|DELETE/u);
  assert.doesNotMatch(policy[2], /UPDATE|DELETE/u); assert.doesNotMatch(policy[3], /UPDATE|DELETE/u);
  assert.equal(policy.length, 4, "Retired payroll receives no runtime grants");
  const supplements = runtimeGrants({ database: "fixture", user: "runtime_fixture", tables: ["career_supplement_reference_snapshots",
    "active_career_supplement_reference_snapshot", "employee_career_supplement_entries", "employee_career_supplement_revisions"] });
  assert.match(supplements[0], /^GRANT SELECT ON/u);
  assert.match(supplements[1], /^GRANT SELECT ON/u);
  assert.match(supplements[2], /^GRANT SELECT, INSERT, UPDATE ON/u);
  assert.match(supplements[3], /^GRANT SELECT, INSERT ON/u);
  const paperQueue = runtimeGrants({ database: "fixture", user: "runtime_fixture", tables: ["paper_jobs", "paper_job_queue_control"] });
  assert.match(paperQueue[0], /^GRANT SELECT, INSERT, UPDATE ON/u);
  assert.doesNotMatch(paperQueue[0], /DELETE/u);
  assert.match(paperQueue[1], /^GRANT SELECT, UPDATE \(converter_owner_token, converter_safe_after\) ON/u);
  assert.doesNotMatch(paperQueue[1], /INSERT|DELETE/u);
  const letterhead = runtimeGrants({ database: "fixture", user: "runtime_fixture", tables: ["ministry_letterhead_revisions", "ministry_letterhead_state"] });
  assert.match(letterhead[0], /^GRANT SELECT, INSERT ON/u);
  assert.doesNotMatch(letterhead[0], /UPDATE|DELETE/u);
  assert.match(letterhead[1], /^GRANT SELECT, UPDATE \(active_revision_id\) ON/u);
  assert.doesNotMatch(letterhead[1], /INSERT|DELETE/u);
  const reservations = runtimeGrants({ database: "fixture", user: "runtime_fixture", tables: ["leave_request_reservations"] });
  assert.match(reservations[0], /^GRANT SELECT, INSERT, UPDATE \(status\) ON/u);
});

test("migration credentials are explicit and never replace runtime configuration", () => {
  const env = { DB_NAME: "fixture", DB_USER: "runtime", DB_PASSWORD: "fixture", DB_MIGRATION_USER: "migrator", DB_MIGRATION_PASSWORD: "migration-fixture" };
  assert.equal(migrationDatabaseConfig(env).user, "migrator");
  assert.equal(env.DB_USER, "runtime");
  assert.throws(() => migrationDatabaseConfig({ ...env, DB_MIGRATION_USER: "runtime" }), /separate/u);
});
