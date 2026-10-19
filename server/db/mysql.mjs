import mysql from "mysql2/promise";
import { readFileSync } from "node:fs";
import { isLoopbackAddress } from "../lib/http.mjs";
import { boundPool } from "./bounded-pool.mjs";

function verifyDatabaseTransport(config) {
  const local = config.host?.toLowerCase() === "localhost" || isLoopbackAddress(config.host || "127.0.0.1");
  if (!local && (!config.ssl || config.ssl.rejectUnauthorized !== true || config.ssl.verifyIdentity !== true)) {
    throw new Error("Remote database connections require verified TLS; set DB_TLS_CA_FILE");
  }
}

export function databaseConfig(env = process.env) {
  const database = env.DB_NAME;
  const user = env.DB_USER;
  if (!database || !/^[A-Za-z0-9_]{1,64}$/u.test(database) || !user || env.DB_PASSWORD === undefined) {
    throw new Error("Set DB_NAME, DB_USER and DB_PASSWORD before starting the portal");
  }
  const port = Number(env.DB_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("DB_PORT is invalid");
  const config = { host: env.DB_HOST || "127.0.0.1", port, user, password: env.DB_PASSWORD,
    database, timezone: "Z", dateStrings: false, connectionLimit: 10, waitForConnections: true,
    queueLimit: 100, connectTimeout: 10_000,
    enableCleartextPlugin: false, compress: false,
    ...(env.DB_TLS_CA_FILE ? { ssl: { ca: readFileSync(env.DB_TLS_CA_FILE, "utf8"), rejectUnauthorized: true, verifyIdentity: true } } : {}) };
  verifyDatabaseTransport(config);
  return config;
}

export function migrationDatabaseConfig(env = process.env) {
  if (!env.DB_MIGRATION_USER) return databaseConfig(env);
  if (env.DB_MIGRATION_PASSWORD === undefined || env.DB_MIGRATION_USER === env.DB_USER) {
    throw new Error("Use separate migration credentials: DB_MIGRATION_USER and DB_MIGRATION_PASSWORD");
  }
  return databaseConfig({ ...env, DB_USER: env.DB_MIGRATION_USER, DB_PASSWORD: env.DB_MIGRATION_PASSWORD });
}

export async function openDatabase(config = databaseConfig(), deadlines = {}) {
  verifyDatabaseTransport(config);
  const pool = mysql.createPool({ connectionLimit: 10, ...config,
    waitForConnections: true, queueLimit: 100, connectTimeout: 10000,
    enableCleartextPlugin: false, compress: false });
  let statementLimitSql;
  pool.on("connection", connection => {
    const initialize = sql => connection.query(sql, error => { if (error) connection.destroy(); });
    initialize("SET time_zone = '+00:00', innodb_lock_wait_timeout = 5");
    if (statementLimitSql) initialize(statementLimitSql);
  });
  try {
    const bounded = boundPool(pool, deadlines);
    const [[version]] = await bounded.query("SELECT VERSION() AS version");
    const budget = Math.max(1, Math.floor((deadlines.queryTimeoutMs ?? 10000) * 0.8));
    statementLimitSql = String(version.version).includes("MariaDB") ?
      `SET SESSION max_statement_time = ${budget / 1000}` : `SET SESSION max_execution_time = ${budget}`;
    await bounded.query(statementLimitSql);
    return bounded;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

export async function inTransaction(pool, work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try { await connection.rollback(); }
    catch { connection.destroy?.(); }
    throw error;
  } finally {
    connection.release();
  }
}
