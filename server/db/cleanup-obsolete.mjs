import { fileURLToPath } from "node:url";
import { migrationDatabaseConfig, openDatabase } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";

// Only add tables here after removing every runtime/test reference and confirming the schema
// history entry is obsolete. The command still verifies that each table is empty and unreferenced.
// Children precede parents; never disable foreign-key checks for cleanup.
export const obsoleteTableAllowlist = Object.freeze(["account_applications", "payslips", "payroll_elements", "payroll_records", "payroll_periods"]);
const protectedTables = new Set(["schema_migrations", "audit_logs", "employee_career_record_revisions",
  "employee_career_history_revisions"]);

export function parseCleanupArgs(args) {
  const apply = args.includes("--apply");
  let allowText = "";
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--apply") continue;
    if (arg.startsWith("--allow=")) {
      if (allowText) throw new Error("Specify --allow once");
      allowText = arg.slice("--allow=".length);
    } else if (arg === "--allow") {
      if (allowText || !args[index + 1] || args[index + 1].startsWith("--")) throw new Error("--allow requires an exact table list");
      allowText = args[index + 1]; index += 1;
    } else throw new Error(`Unknown cleanup option: ${arg}`);
  }
  const tables = allowText ? [...new Set(allowText.split(","))] : [...obsoleteTableAllowlist];
  if (tables.some(table => !obsoleteTableAllowlist.includes(table) || protectedTables.has(table))) {
    throw new Error("--allow contains a table outside the obsolete table allowlist");
  }
  if (apply && (!allowText || !tables.length || tables.length !== allowText.split(",").length)) {
    throw new Error("--apply requires an exact, duplicate-free --allow table list");
  }
  return { apply, tables };
}

export async function inspectObsoleteTable(pool, table) {
  if (!obsoleteTableAllowlist.includes(table) || protectedTables.has(table)) throw new Error("Table is not eligible for cleanup");
  const [schemaRows] = await pool.query("SELECT DATABASE() AS schema_name");
  const schema = schemaRows[0]?.schema_name;
  if (!schema) throw new Error("No database selected");
  const [historyRows] = await pool.execute(`SELECT COUNT(*) AS total FROM information_schema.tables
    WHERE table_schema = ? AND table_name = 'schema_migrations'`, [schema]);
  if (Number(historyRows[0]?.total) !== 1) throw new Error("Migration history is required before cleanup");
  const [tableRows] = await pool.execute(`SELECT COUNT(*) AS total FROM information_schema.tables
    WHERE table_schema = ? AND table_name = ? AND table_type = 'BASE TABLE'`, [schema, table]);
  if (Number(tableRows[0]?.total) === 0) return { table, exists: false, rows: 0, inboundForeignKeys: [] };
  const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM \`${table}\``);
  const [foreignKeys] = await pool.execute(`SELECT table_schema AS dependency_schema, table_name AS dependency_table,
      constraint_name AS dependency_constraint FROM information_schema.key_column_usage
    WHERE referenced_table_schema = ? AND referenced_table_name = ?
      AND NOT (table_schema = ? AND table_name = ?) ORDER BY table_schema, table_name, constraint_name`, [schema, table, schema, table]);
  return { table, exists: true, rows: Number(countRows[0]?.total) || 0,
    inboundForeignKeys: foreignKeys.map(row => {
      const dependencySchema = row.dependency_schema ?? row.table_schema;
      return { table: row.dependency_table ?? row.table_name, constraint: row.dependency_constraint ?? row.constraint_name,
        ...(dependencySchema && dependencySchema !== schema ? { schema: dependencySchema } : {}) };
    }) };
}

export async function cleanupObsoleteTables(pool, { tables = [], apply = false, log = () => {} } = {}) {
  if (!Array.isArray(tables) || tables.some(table => !obsoleteTableAllowlist.includes(table) || protectedTables.has(table)) ||
      new Set(tables).size !== tables.length) throw new Error("Cleanup table list is not allowlisted");
  const before = [];
  for (const table of [...tables].sort((a, b) => obsoleteTableAllowlist.indexOf(a) - obsoleteTableAllowlist.indexOf(b))) {
    before.push(await inspectObsoleteTable(pool, table));
  }
  const blocked = before.filter(item => item.exists && (item.rows !== 0 ||
    item.inboundForeignKeys.some(key => key.schema || !tables.includes(key.table))));
  if (apply && blocked.length) return { applied: [], blocked, inspected: before };
  if (!apply) return { applied: [], blocked, inspected: before };
  const applied = [];
  const newlyBlocked = [];
  for (const item of before) {
    if (!item.exists) continue;
    // Every inbound dependency must actually have been removed, not merely
    // requested. A populated/concurrently written child keeps its parent safe.
    const current = await inspectObsoleteTable(pool, item.table);
    if (!current.exists) continue;
    if (current.rows !== 0 || current.inboundForeignKeys.length) { newlyBlocked.push(current); continue; }
    const connection = await pool.getConnection();
    let lockHeld = false;
    let startAudited = false;
    try {
      await appendAudit(connection, { action: "OTHER", entityType: "OBSOLETE_TABLE_CLEANUP", status: "SUCCESS",
        description: "Obsolete table cleanup started", newValues: { actor: "SYSTEM", table: item.table, stage: "before_ddl" } });
      startAudited = true;
      log({ event: "obsolete_table_drop_started", table: item.table, at: new Date().toISOString() });
      await connection.query(`LOCK TABLES \`${item.table}\` WRITE`);
      lockHeld = true;
      // Recount under a write lock to prevent a concurrent insert from being erased.
      const [lockedCounts] = await connection.query(`SELECT COUNT(*) AS total FROM \`${item.table}\``);
      const lockedRows = Number(lockedCounts[0]?.total) || 0;
      if (lockedRows !== 0) {
        await connection.query("UNLOCK TABLES");
        lockHeld = false;
        newlyBlocked.push({ ...item, rows: lockedRows });
        await appendAudit(connection, { action: "OTHER", entityType: "OBSOLETE_TABLE_CLEANUP", status: "FAILED",
          description: "Obsolete table cleanup blocked", newValues: { actor: "SYSTEM", table: item.table, reason: "TABLE_NOT_EMPTY" } });
        log({ event: "obsolete_table_drop_blocked", table: item.table, reason: "TABLE_NOT_EMPTY", at: new Date().toISOString() });
        continue;
      }
      await connection.query(`DROP TABLE \`${item.table}\``);
      lockHeld = false; // MySQL DDL implicitly commits and releases table locks.
      const after = await inspectObsoleteTable(pool, item.table);
      if (after.exists) throw new Error("Table remains after DROP TABLE");
      applied.push(item.table);
      await appendAudit(connection, { action: "OTHER", entityType: "OBSOLETE_TABLE_CLEANUP", status: "SUCCESS",
        description: "Obsolete table cleanup completed", newValues: { actor: "SYSTEM", table: item.table, stage: "after_ddl", exists: false } });
      log({ event: "obsolete_table_drop_completed", table: item.table, at: new Date().toISOString() });
    } catch {
      if (lockHeld) {
        try { await connection.query("UNLOCK TABLES"); } catch { /* DDL may already have released the lock. */ }
        lockHeld = false;
      }
      if (startAudited) {
        try {
          await appendAudit(connection, { action: "OTHER", entityType: "OBSOLETE_TABLE_CLEANUP", status: "FAILED",
            description: "Obsolete table cleanup failed", newValues: { actor: "SYSTEM", table: item.table, reason: "CLEANUP_FAILED" } });
        } catch { /* Preserve the sanitized failure below if the audit store is also unavailable. */ }
      }
      log({ event: "obsolete_table_drop_failed", table: item.table, reason: "CLEANUP_FAILED", at: new Date().toISOString() });
      throw new Error("Obsolete table cleanup failed (CLEANUP_FAILED)");
    } finally {
      connection.release();
    }
  }
  const allBlocked = [...blocked, ...newlyBlocked];
  return { applied, blocked: allBlocked, inspected: before };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const options = parseCleanupArgs(process.argv.slice(2));
  const pool = await openDatabase(migrationDatabaseConfig());
  try {
    const result = await cleanupObsoleteTables(pool, { ...options, log: entry => console.log(JSON.stringify(entry)) });
    console.log(JSON.stringify({ mode: options.apply ? "apply" : "dry-run", ...result }));
    if (options.apply && result.blocked.length) process.exitCode = 2;
  } finally { await pool.end(); }
}
