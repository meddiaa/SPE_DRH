import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mysql from "mysql2/promise";
import { openDatabase } from "../server/db/mysql.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { consumeRateLimit, clearRateLimit } from "../server/db/rate-limits.mjs";

test("database throttles survive reconnection, serialize concurrent attempts, expire and isolate scopes", {
  skip: process.env.TEST_DB_PASSWORD === undefined || !process.env.TEST_DB_USER ? "Set isolated TEST_DB credentials" : false
}, async () => {
  const config = { host: process.env.TEST_DB_HOST || "localhost", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
  const name = `spe_limits_${randomUUID().replaceAll("-", "")}`;
  assert.match(name, /^spe_limits_[a-f0-9]{32}$/u);
  const admin = await mysql.createConnection(config);
  let pool;
  try {
    await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const connect = () => openDatabase({ ...config, database: name, timezone: "Z", connectionLimit: 10 });
    pool = await connect();
    await migrate(pool);
    assert.equal((await consumeRateLimit(pool, "LOGIN", "test-address", 900000, 8)).allowed, true);
    await pool.end();
    pool = await connect();
    const results = await Promise.all(Array.from({ length: 10 }, () => consumeRateLimit(pool, "LOGIN", "test-address", 900000, 8)));
    assert.equal(results.filter(result => result.allowed).length, 7);
    assert.ok(results.filter(result => !result.allowed).every(result => result.retryAfter > 0));
    assert.equal((await consumeRateLimit(pool, "REGISTRATION", "test-address", 900000, 8)).allowed, true);
    const [[row]] = await pool.query("SELECT attempts, HEX(key_hash) AS key_hash FROM security_rate_limits WHERE scope = 'LOGIN'");
    assert.equal(row.attempts, 8);
    assert.match(row.key_hash, /^[A-F0-9]{64}$/u);
    await pool.query("UPDATE security_rate_limits SET expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE scope = 'LOGIN'");
    assert.equal((await consumeRateLimit(pool, "LOGIN", "test-address", 900000, 8)).allowed, true);
    await clearRateLimit(pool, "LOGIN", "test-address");
    const [[count]] = await pool.query("SELECT COUNT(*) AS n FROM security_rate_limits WHERE scope = 'LOGIN'");
    assert.equal(count.n, 0);
    await assert.rejects(consumeRateLimit(pool, "OTHER", "test-address", 900000, 8));
  } finally {
    if (pool) await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await admin.end();
  }
});
