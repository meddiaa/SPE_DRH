import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import mysql from "mysql2/promise";
import { migrate } from "../server/db/migrate.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { createAuthFeature } from "../server/features/auth.mjs";
import { findAccount } from "../server/db/accounts.mjs";
import { saveSession, readSession } from "../server/db/sessions.mjs";
import { newToken, hashSessionToken } from "../server/lib/crypto.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD, timezone: "Z" };
const configured = config.host && config.user && config.password !== undefined;
const recorder = () => ({ status: 0, headers: {}, getHeader(key) { return this.headers[key]; },
  setHeader(key, value) { this.headers[key] = value; },
  writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); }, end(body) { this.body = body; } });

test("authentication authority cannot be reused after credentials or permissions change", {
  skip: configured ? false : "Set isolated TEST_DB_* credentials; .env is never loaded"
}, async t => {
  assert.ok(["127.0.0.1", "::1"].includes(config.host) && Number.isInteger(config.port) && config.port !== 3306,
    "Use an explicitly configured disposable loopback database port");
  const schema = `spe_auth_race_${randomBytes(10).toString("hex")}`;
  const root = await mysql.createConnection(config);
  let pool;
  try {
    await root.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...config, database: schema, connectionLimit: 5 });
    await migrate(pool); await seedDevelopment(pool);
    const original = await findAccount(pool, "employee@example.com");
    const replacement = await findAccount(pool, "rh@example.com");
    for (const scenario of ["disabled", "password changed"]) await t.test(`login fails if account is ${scenario} during password verification`, async () => {
      await pool.execute("UPDATE users SET account_status = 'ACTIVE', password_hash = ? WHERE user_id = ?", [original.encodedHash, original.userId]);
      let intercepted = false;
      const wrapped = new Proxy(pool, { get(target, key) {
        if (key === "execute") return async (...args) => {
          const result = await target.execute(...args);
          if (!intercepted && args[0].includes("u.password_hash")) {
            intercepted = true;
            if (scenario === "disabled") await pool.execute("UPDATE users SET account_status = 'DISABLED' WHERE user_id = ?", [original.userId]);
            else await pool.execute("UPDATE users SET password_hash = ? WHERE user_id = ?", [replacement.encodedHash, original.userId]);
          }
          return result;
        };
        const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
      } });
      const auth = await createAuthFeature({ db: wrapped, logger() {} });
      try {
        const csrf = newToken();
        const request = Readable.from([Buffer.from(JSON.stringify({ username: "employee@example.com", password: "employee" }))]);
        Object.assign(request, { method: "POST", url: "/api/auth/login", socket: { remoteAddress: "127.0.0.1" },
          headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
            cookie: `portal_csrf=${csrf}`, "x-csrf-token": csrf } });
        const response = recorder();
        await auth.handle(request, response, "/api/auth/login");
        assert.ok(intercepted);
        assert.equal(response.status, 401);
        assert.equal((await pool.query("SELECT COUNT(*) AS total FROM portal_sessions"))[0][0].total, 0);
        assert.doesNotMatch(JSON.stringify(response.headers), /portal_session=/u);
      } finally { auth.dispose(); }
    });
    await pool.execute("UPDATE users SET account_status = 'ACTIVE', password_hash = ? WHERE user_id = ?", [original.encodedHash, original.userId]);
    await t.test("authorization bypasses a stale repeatable-read snapshot and locks revocation through commit", async () => {
      const token = newToken(), key = hashSessionToken(token);
      await saveSession(pool, key, original.userId, newToken(), Date.now() + 60000);
      const db = await pool.getConnection();
      try {
        await db.beginTransaction();
        assert.ok(await readSession(db, key)); // Establish the older consistent-read snapshot.
        await pool.execute("UPDATE users SET account_status = 'DISABLED' WHERE user_id = ?", [original.userId]);
        assert.equal(await readSession(db, key, { lock: true }), null);
        await db.rollback();
        await pool.execute("UPDATE users SET account_status = 'ACTIVE' WHERE user_id = ?", [original.userId]);
        await db.beginTransaction();
        assert.ok(await readSession(db, key, { lock: true }));
        const revoker = await pool.getConnection();
        try {
          await revoker.query("SET SESSION innodb_lock_wait_timeout = 1");
          await assert.rejects(revoker.execute("DELETE FROM portal_sessions WHERE token_hash = ?", [key]), { code: "ER_LOCK_WAIT_TIMEOUT" });
          await assert.rejects(revoker.execute("UPDATE users SET account_status = 'DISABLED' WHERE user_id = ?", [original.userId]), { code: "ER_LOCK_WAIT_TIMEOUT" });
          await assert.rejects(revoker.execute(`DELETE rp FROM role_permissions rp JOIN roles r ON r.role_id = rp.role_id
            WHERE r.role_name = 'employee'`, []), { code: "ER_LOCK_WAIT_TIMEOUT" });
        } finally { revoker.release(); }
        await db.commit();
        await pool.execute("DELETE FROM portal_sessions WHERE token_hash = ?", [key]);
        assert.equal(await readSession(pool, key), null);
      } finally { await db.rollback(); db.release(); }
    });
  } finally { if (pool) await pool.end(); await root.query(`DROP DATABASE \`${schema}\``); await root.end(); }
});
