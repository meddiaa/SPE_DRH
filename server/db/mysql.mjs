import mysql from "mysql2/promise";

export function databaseConfig(env = process.env) {
  const database = env.DB_NAME;
  const user = env.DB_USER;
  if (!database || !/^[A-Za-z0-9_]{1,64}$/u.test(database) || !user || env.DB_PASSWORD === undefined) {
    throw new Error("Set DB_NAME, DB_USER and DB_PASSWORD before starting the portal");
  }
  const port = Number(env.DB_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("DB_PORT is invalid");
  return { host: env.DB_HOST || "127.0.0.1", port, user, password: env.DB_PASSWORD,
    database, timezone: "Z", dateStrings: false, connectionLimit: 10, waitForConnections: true };
}

export async function openDatabase(config = databaseConfig()) {
  const pool = mysql.createPool(config);
  pool.on("connection", connection => {
    connection.query("SET time_zone = '+00:00'");
  });
  try {
    await pool.query("SELECT 1");
    return pool;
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
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
