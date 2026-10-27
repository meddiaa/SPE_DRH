import { fileURLToPath } from "node:url";
import { databaseConfig, openDatabase } from "./mysql.mjs";

export function runtimeGrants({ database, user, host = "localhost", tables }) {
  if (!/^[A-Za-z0-9_]{1,64}$/u.test(database) || !/^[A-Za-z0-9_-]{1,32}$/u.test(user) || user.toLowerCase() === "root" ||
      !["localhost", "127.0.0.1"].includes(host) || !Array.isArray(tables)) throw new Error("Invalid runtime principal");
  const principal = `'${user}'@'${host}'`;
  const readOnly = new Set(["schema_migrations", "roles", "permissions", "role_permissions",
    "positions", "grades", "directions",
    "active_form_reference_version", "account_applications", "career_supplement_reference_snapshots", "active_career_supplement_reference_snapshot",
    ]);
  const appendOnly = new Set(["audit_logs", "document_files", "career_events", "personnel_import_batches", "leave_request_charges", "user_roles", "user_profiles"]);
  return tables.map(table => {
    if (!/^[A-Za-z0-9_]{1,64}$/u.test(table)) throw new Error("Invalid table identifier");
    if (["audit_export_outbox", "payroll_periods", "payroll_records", "payroll_elements", "payslips"].includes(table)) return null;
    const privileges = table === "paper_job_queue_control" ? "SELECT, UPDATE (converter_owner_token, converter_safe_after)" :
      table === "ministry_letterhead_state" ? "SELECT, UPDATE (active_revision_id)" :
      readOnly.has(table) || table.startsWith("form_reference_") ? "SELECT" :
      table === "users" ? "SELECT, INSERT, UPDATE (last_login)" :
      table === "leave_request_reservations" ? "SELECT, INSERT, UPDATE (status)" :
      appendOnly.has(table) || table.endsWith("_revisions") || table.startsWith("career_reference_") ? "SELECT, INSERT" :
      ["portal_sessions", "security_rate_limits"].includes(table) ? "SELECT, INSERT, UPDATE, DELETE" : "SELECT, INSERT, UPDATE";
    return `GRANT ${privileges} ON \`${database}\`.\`${table}\` TO ${principal};`;
  }).filter(Boolean);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [user, host = "localhost"] = process.argv.slice(2);
  if (process.argv.length > 4) throw new Error("Usage: db:runtime-grants -- runtime_user [localhost|127.0.0.1]");
  const config = databaseConfig();
  const pool = await openDatabase(config);
  try {
    const [rows] = await pool.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
    const tables = rows.map(row => Object.values(row)[0]);
    console.log("-- For a NEW, separately created runtime account. Review with the DBA.");
    console.log("-- Existing/global/inherited privileges are not revoked by these statements.");
    console.log(runtimeGrants({ database: config.database, user, host, tables }).join("\n"));
  } finally { await pool.end(); }
}
