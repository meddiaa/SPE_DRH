import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { migrationDatabaseConfig, openDatabase } from "./mysql.mjs";
import { ensureInitialCareerReferenceSnapshot } from "./career-references.mjs";
import { ensureInitialFormReferenceCatalog } from "./form-references.mjs";
import { ensureInitialCareerSupplementReferences } from "./career-supplements.mjs";
import { splitSqlStatements } from "./sql-statements.mjs";

const migrationDir = fileURLToPath(new URL("../../database/migrations/", import.meta.url));
const digest = contents => createHash("sha256").update(contents).digest("hex");

async function readMigration(directory, file) {
  const sql = (await readFile(join(directory, file), "utf8")).replace(/^\uFEFF/u, "");
  const normalized = sql.replace(/\r\n/gu, "\n");
  const checksum = digest(normalized);
  // Older releases hashed checkout bytes. Accept only equivalent newline variants;
  // preserve their recorded checksums and never replay a completed migration.
  const acceptedChecksums = new Set([checksum, digest(sql), digest(normalized.replace(/\n/gu, "\r\n"))]);
  return { sql, checksum, acceptedChecksums, statements: splitSqlStatements(sql) };
}

export async function migrate(pool, directory = migrationDir) {
  const connection = await pool.getConnection();
  const [dbRows] = await connection.query("SELECT DATABASE() AS name");
  const lockName = `spe_drh_${digest(dbRows[0].name).slice(0, 24)}`;
  try {
    const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 15) AS acquired", [lockName]);
    if (lockRows[0].acquired !== 1) throw new Error("Could not acquire migration lock");
    const [tables] = await connection.query("SHOW TABLES");
    const tableNames = tables.map(row => Object.values(row)[0]);
    if (tableNames.length && !tableNames.includes("schema_migrations")) {
      throw new Error("Database already has tables but no migration history; review it before migration");
    }
    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) PRIMARY KEY, checksum CHAR(64) NOT NULL,
      status ENUM('STARTED', 'DONE') NOT NULL, started_at DATETIME(3) NOT NULL,
      applied_at DATETIME(3)
    )`);
    const [applied] = await connection.query("SELECT version, checksum, status FROM schema_migrations");
    const existing = new Map(applied.map(row => [row.version, row]));
    const files = (await readdir(directory)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/u.test(name)).sort();
    for (const file of files) {
      const { statements, checksum, acceptedChecksums } = await readMigration(directory, file);
      const prior = existing.get(file);
      if (prior) {
        if (!acceptedChecksums.has(prior.checksum) || prior.status !== "DONE") {
          throw new Error(`Migration ${file} changed or was interrupted; review the database before continuing`);
        }
        continue;
      }
      await connection.execute("INSERT INTO schema_migrations (version, checksum, status, started_at) VALUES (?, ?, 'STARTED', UTC_TIMESTAMP(3))", [file, checksum]);
      for (const statement of statements) await connection.query(statement);
      await connection.execute("UPDATE schema_migrations SET status = 'DONE', applied_at = UTC_TIMESTAMP(3) WHERE version = ?", [file]);
    }
  } finally {
    try { await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]); } finally { connection.release(); }
  }
  if (directory === migrationDir) {
    await ensureInitialCareerReferenceSnapshot(pool);
    await ensureInitialFormReferenceCatalog(pool);
    await ensureInitialCareerSupplementReferences(pool);
  }
}

export async function assertMigrated(pool, directory = migrationDir) {
  const [rows] = await pool.query("SELECT version, checksum, status FROM schema_migrations ORDER BY version");
  const files = (await readdir(directory)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/u.test(name)).sort();
  const migrations = await Promise.all(files.map(file => readMigration(directory, file)));
  if (rows.length !== files.length || rows.some((row, index) => row.version !== files[index] ||
      !migrations[index].acceptedChecksums.has(row.checksum) || row.status !== "DONE")) {
    throw new Error("Database migrations are missing; run npm run db:migrate");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pool = await openDatabase(migrationDatabaseConfig(), { queryTimeoutMs: 60000 });
  try { await migrate(pool); console.log("Database migrations and reference catalogs are current"); }
  finally { await pool.end(); }
}
