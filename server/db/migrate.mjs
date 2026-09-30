import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { databaseConfig, openDatabase } from "./mysql.mjs";

const migrationDir = fileURLToPath(new URL("../../database/migrations/", import.meta.url));
const digest = contents => createHash("sha256").update(contents).digest("hex");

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
      const sql = (await readFile(join(directory, file), "utf8")).replace(/^\uFEFF/u, "");
      const checksum = digest(sql);
      const prior = existing.get(file);
      if (prior) {
        if (prior.checksum !== checksum || prior.status !== "DONE") {
          throw new Error(`Migration ${file} changed or was interrupted; review the database before continuing`);
        }
        continue;
      }
      await connection.execute("INSERT INTO schema_migrations (version, checksum, status, started_at) VALUES (?, ?, 'STARTED', UTC_TIMESTAMP(3))", [file, checksum]);
      for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean)) await connection.query(statement);
      await connection.execute("UPDATE schema_migrations SET status = 'DONE', applied_at = UTC_TIMESTAMP(3) WHERE version = ?", [file]);
    }
  } finally {
    try { await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]); } finally { connection.release(); }
  }
}

export async function assertMigrated(pool) {
  const [rows] = await pool.query("SELECT version, checksum, status FROM schema_migrations ORDER BY version");
  const files = (await readdir(migrationDir)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/u.test(name)).sort();
  const checksums = await Promise.all(files.map(async file => digest((await readFile(join(migrationDir, file), "utf8")).replace(/^\uFEFF/u, ""))));
  if (rows.length !== files.length || rows.some((row, index) => row.version !== files[index] ||
      row.checksum !== checksums[index] || row.status !== "DONE")) {
    throw new Error("Database migrations are missing; run npm run db:migrate");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pool = await openDatabase(databaseConfig());
  try { await migrate(pool); console.log("Database migrations are current"); }
  finally { await pool.end(); }
}
