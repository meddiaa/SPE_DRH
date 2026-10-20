import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import mysql from "mysql2/promise";
import { openDatabase, inTransaction } from "../server/db/mysql.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { saveSession, readSession } from "../server/db/sessions.mjs";
import { createAuthFeature } from "../server/features/auth.mjs";
import { hashSessionToken, newToken } from "../server/lib/crypto.mjs";
import { findAccountById, findAccount } from "../server/db/accounts.mjs";
import { appendAudit } from "../server/db/audit.mjs";
import { runtimeGrants } from "../server/db/runtime-grants.mjs";
import { createPortalServer } from "../server/server.mjs";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { submitLeaveRequest } from "../server/db/leave-requests.mjs";
import { createLeaveType } from "../server/db/catalog.mjs";
import { pageDocumentRequests } from "../server/db/documents.mjs";
import { pageLeaveRequests } from "../server/db/leave-requests.mjs";
import { pageAccounts } from "../server/db/accounts.mjs";
import { verifyRequestPaginationBrowser } from "./ui/request-pagination.browser.mjs";

test("account projections load password hashes only for password verification", async () => {
  const queries = [];
  const db = { async execute(sql) { queries.push(sql); return [[]]; }, async query(sql) { queries.push(sql); return [[]]; } };
  await findAccountById(db, 1); await findAccount(db, "synthetic");
  assert.doesNotMatch(queries[0], /password_hash/u);
  assert.match(queries[1], /password_hash/u);
});

test("real MySQL deadlines, rollback, idle expiry and notification polling", {
  skip: process.env.TEST_DB_PASSWORD === undefined || !process.env.TEST_DB_USER ? "Set isolated TEST_DB credentials" : false
}, async t => {
  const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
  const name = `spe_hardening_${randomBytes(12).toString("hex")}`;
  const admin = await mysql.createConnection(config);
  let pool, bounded, auth;
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  try {
    await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = await openDatabase({ ...config, database: name, timezone: "Z" });
    await migrate(pool); await seedDevelopment(pool);
    await t.test("server and client statement budgets bound work and the pool recovers", async () => {
      bounded = await openDatabase({ ...config, database: name, timezone: "Z", connectionLimit: 1 },
        { acquireTimeoutMs: 40, queryTimeoutMs: 80, transactionTimeoutMs: 150 });
      const started = performance.now();
      try {
        // MySQL can report an interrupted SLEEP as 1 rather than an error.
        const [[row]] = await bounded.query("SELECT SLEEP(1) AS interrupted");
        assert.equal(row.interrupted, 1);
      } catch (error) {
        assert.ok(["DB_QUERY_TIMEOUT", "ER_QUERY_TIMEOUT", "ER_STATEMENT_TIMEOUT", "PROTOCOL_CONNECTION_LOST"].includes(error.code));
      }
      assert.ok(performance.now() - started < 700);
      assert.equal((await bounded.query("SELECT 1 AS ok"))[0][0].ok, 1);
    });
    await t.test("late pool acquisition does not leak a lease", async () => {
      const held = await bounded.getConnection();
      await assert.rejects(bounded.query("SELECT 1"), { code: "DB_ACQUIRE_TIMEOUT" });
      held.release(); await delay(15);
      assert.equal((await bounded.query("SELECT 1 AS ok"))[0][0].ok, 1);
      assert.equal(bounded.metrics().active, 0);
    });
    await t.test("transaction expiration rolls back an insert and blocks a later commit", async () => {
      await pool.query("CREATE TABLE timeout_fixture (id INT PRIMARY KEY) ENGINE=InnoDB");
      await assert.rejects(inTransaction(bounded, async db => {
        await db.execute("INSERT INTO timeout_fixture VALUES (1)");
        await delay(200);
      }), { code: "DB_TRANSACTION_TIMEOUT" });
      assert.equal((await pool.query("SELECT COUNT(*) AS total FROM timeout_fixture"))[0][0].total, 0);
    });
    await t.test("background polling cannot prevent inactivity expiry, including after reconnect", async () => {
      const account = await findAccount(pool, "rh@example.com");
      const token = newToken(), key = hashSessionToken(token);
      await saveSession(pool, key, account.userId, newToken(), Date.now() + 3600000);
      await pool.execute("UPDATE portal_sessions SET last_activity_at = UTC_TIMESTAMP(3) - INTERVAL 5 MINUTE WHERE token_hash = ?", [key]);
      auth = await createAuthFeature({ db: pool, logger() {} });
      const request = path => ({ method: "GET", url: path, headers: { cookie: `portal_session=${token}` } });
      const before = (await pool.execute("SELECT last_activity_at FROM portal_sessions WHERE token_hash = ?", [key]))[0][0].last_activity_at.getTime();
      assert.ok(await auth.getSession(request("/api/notifications")));
      const after = (await pool.execute("SELECT last_activity_at FROM portal_sessions WHERE token_hash = ?", [key]))[0][0].last_activity_at.getTime();
      assert.equal(before, after);
      assert.ok(await auth.getSession(request("/api/hr/employees")));
      const touched = (await pool.execute("SELECT last_activity_at FROM portal_sessions WHERE token_hash = ?", [key]))[0][0].last_activity_at.getTime();
      assert.ok(touched > before);
      await pool.execute("UPDATE portal_sessions SET last_activity_at = UTC_TIMESTAMP(3) - INTERVAL 16 MINUTE WHERE token_hash = ?", [key]);
      assert.equal(await auth.getSession(request("/api/notifications")), null);
      const fresh = await openDatabase({ ...config, database: name, timezone: "Z" });
      try { assert.equal(await readSession(fresh, key), null); } finally { await fresh.end(); }
      await pool.execute("UPDATE portal_sessions SET last_activity_at = UTC_TIMESTAMP(3), expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE token_hash = ?", [key]);
      assert.equal(await readSession(pool, key), null);
      // Also cap sessions issued before a policy change, even if their stored
      // expires_at and browser cookie were originally valid for eight hours.
      await pool.execute(`UPDATE portal_sessions SET created_at = UTC_TIMESTAMP(3) - INTERVAL 241 MINUTE,
        last_activity_at = UTC_TIMESTAMP(3), expires_at = UTC_TIMESTAMP(3) + INTERVAL 4 HOUR WHERE token_hash = ?`, [key]);
      assert.equal(await readSession(pool, key), null);
    });
    await t.test("TLS login sets a four-hour HttpOnly Strict Secure cookie and persists only the session hash", async () => {
      const csrf = newToken();
      const request = Readable.from([Buffer.from(JSON.stringify({ username: "rh@example.com", password: "rhrh" }))]);
      Object.assign(request, { method: "POST", url: "/api/auth/login", socket: { encrypted: true, remoteAddress: "192.0.2.10" },
        headers: { host: "portal.example.test", origin: "https://portal.example.test", "content-type": "application/json",
          cookie: `portal_csrf=${csrf}`, "x-csrf-token": csrf } });
      const response = { headers: {}, status: 0, getHeader(name) { return this.headers[name]; },
        setHeader(name, value) { this.headers[name] = value; },
        writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
        end(body) { this.body = body; } };
      assert.equal(await auth.handle(request, response, "/api/auth/login"), true);
      assert.equal(response.status, 200);
      const cookie = response.headers["Set-Cookie"].find(value => value.startsWith("portal_session="));
      for (const attribute of ["HttpOnly", "Secure", "SameSite=Strict", "Max-Age=14400"]) assert.ok(cookie.includes(attribute));
      const token = cookie.split(";", 1)[0].slice("portal_session=".length);
      assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
      assert.ok(!response.body.includes(token));
      const [[stored]] = await pool.execute("SELECT token_hash, TIMESTAMPDIFF(SECOND, created_at, expires_at) AS ttl FROM portal_sessions WHERE token_hash = ?", [hashSessionToken(token)]);
      assert.equal(stored.token_hash, hashSessionToken(token));
      assert.notEqual(stored.token_hash, token);
      assert.ok(stored.ttl >= 14390 && stored.ttl <= 14400);
    });
    await t.test("imported identifier prefixes reserve the high-water mark transactionally", async () => {
      const [employee] = await pool.execute(`INSERT INTO employees (employee_number, first_name, last_name, internal_code)
        VALUES ('fixture-counter', 'Synthetic', 'Counter', '032100900001')`);
      assert.equal((await pool.query("SELECT last_counter FROM employee_internal_code_sequence"))[0][0].last_counter, 32100);
      await pool.execute("UPDATE employees SET internal_code = '032200900001' WHERE employee_id = ?", [employee.insertId]);
      assert.equal((await pool.query("SELECT last_counter FROM employee_internal_code_sequence"))[0][0].last_counter, 32200);
      await assert.rejects(inTransaction(pool, async db => {
        await db.execute("UPDATE employees SET internal_code = '032300900001' WHERE employee_id = ?", [employee.insertId]);
        throw new Error("rollback fixture");
      }), /rollback fixture/u);
      assert.equal((await pool.query("SELECT last_counter FROM employee_internal_code_sequence"))[0][0].last_counter, 32200);
    });
    await t.test("audit evidence commits and rolls back atomically with its audit", async () => {
      const count = async () => (await pool.query("SELECT COUNT(*) AS n FROM audit_export_outbox"))[0][0].n;
      const before = await count();
      await assert.rejects(inTransaction(pool, async db => {
        await appendAudit(db, { action: "UPDATE", entityType: "SYNTHETIC" });
        throw new Error("rollback evidence");
      }), /rollback evidence/u);
      assert.equal(await count(), before);
      await appendAudit(pool, { action: "UPDATE", entityType: "SYNTHETIC", newValues: { sensitive: "not-for-export" } });
      assert.equal(await count(), before + 1);
      const [[row]] = await pool.query("SELECT event FROM audit_export_outbox ORDER BY audit_id DESC LIMIT 1");
      assert.doesNotMatch(JSON.stringify(row), /sensitive|not-for-export/u);
    });
    await t.test("a separate runtime principal cannot rewrite evidence, revisions or migrations", async () => {
      const user = `fixture_${randomBytes(8).toString("hex")}`, password = randomBytes(24).toString("hex");
      let runtime;
      await admin.query(`CREATE USER '${user}'@'localhost' IDENTIFIED BY ?`, [password]);
      try {
        const [tables] = await pool.query("SHOW TABLES");
        for (const sql of runtimeGrants({ database: name, user, tables: tables.map(row => Object.values(row)[0]) })) await admin.query(sql);
        runtime = await openDatabase({ ...config, user, password, database: name, timezone: "Z" });
        await appendAudit(runtime, { action: "READ", entityType: "SYNTHETIC" });
        await runtime.execute("INSERT INTO employees (employee_number, first_name, last_name) VALUES ('runtime-fixture', 'Synthetic', 'Runtime')");
        await runtime.execute("UPDATE users SET last_login = UTC_TIMESTAMP() WHERE username = 'admin'");
        await runtime.query("INSERT INTO user_roles (user_id, role_id) SELECT user_id, role_id FROM user_roles WHERE 1 = 0");
        for (const sql of ["UPDATE audit_logs SET description = NULL WHERE 1 = 0", "DELETE FROM audit_logs WHERE 1 = 0",
          "UPDATE employee_career_record_revisions SET version = version WHERE 1 = 0", "DELETE FROM schema_migrations WHERE 1 = 0",
          "DELETE FROM audit_export_outbox WHERE 1 = 0", "UPDATE users SET account_status = account_status WHERE 1 = 0",
          "UPDATE user_roles SET role_id = role_id WHERE 1 = 0", "DELETE FROM user_roles WHERE 1 = 0",
          "UPDATE users SET password_hash = password_hash WHERE 1 = 0", "UPDATE user_profiles SET display_name = display_name WHERE 1 = 0",
          "CREATE TABLE runtime_forbidden (id INT)"]) {
          await assert.rejects(runtime.query(sql), error => ["ER_TABLEACCESS_DENIED_ERROR", "ER_COLUMNACCESS_DENIED_ERROR", "ER_DBACCESS_DENIED_ERROR"].includes(error.code));
        }
      } finally {
        if (runtime) await runtime.end();
        await admin.query(`DROP USER '${user}'@'localhost'`);
      }
    });
    await t.test("non-template leave reasons are encrypted, and missing protection blocks submission", async () => {
      const employee = await findAccount(pool, "employee@example.com");
      const adminAccount = await findAccount(pool, "admin");
      const type = await createLeaveType(pool, { id: "synthetic-private-leave", names: { fr: "Test privé", en: "Private fixture", ar: "اختبار" },
        defaultDays: 10, requiresBalance: false, actorId: adminAccount.userId });
      assert.equal(type.status, 201);
      const input = { typeId: type.type.id, startDate: "2090-01-01", endDate: "2090-01-02", reason: "Synthetic private reason",
        userId: employee.userId, employeeId: employee.employeeId, viewer: { role: "employee", employeeId: employee.employeeId } };
      assert.equal((await submitLeaveRequest(pool, input, null)).status, 503);
      const created = await submitLeaveRequest(pool, input, protection);
      assert.equal(created.status, 201); assert.equal(created.request.reason, input.reason);
      const [[row]] = await pool.execute("SELECT reason, protected_details FROM leave_requests WHERE leave_request_id = ?", [created.request.id]);
      assert.equal(row.reason, null); assert.doesNotMatch(JSON.stringify(row.protected_details), /Synthetic private reason/u);
    });
    await t.test("readiness and restricted operational metrics correlate their audit without exposing configuration", async () => {
      const server = await createPortalServer({ database: pool, seedDemo: false, personnelProtection: protection, logger() {} });
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      try {
        const base = `http://127.0.0.1:${server.address().port}`;
        assert.equal((await fetch(`${base}/health/ready`)).status, 200);
        const account = await findAccount(pool, "admin"), token = newToken();
        await saveSession(pool, hashSessionToken(token), account.userId, newToken(), Date.now() + 3600000);
        const response = await fetch(`${base}/api/admin/health`, { headers: { Cookie: `portal_session=${token}`, "X-Request-Id": "untrusted-client-value" } });
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(typeof result.database.active, "number"); assert.equal(result.authentication.concurrency, 2);
        assert.doesNotMatch(JSON.stringify(result), /password|username|encrypted_payload|csrf|127\.0\.0\.1/u);
        const [[audit]] = await pool.query("SELECT request_id FROM audit_logs WHERE entity_type = 'SERVICE_HEALTH' ORDER BY audit_id DESC LIMIT 1");
        assert.equal(audit.request_id, response.headers.get("x-request-id"));
        assert.notEqual(audit.request_id, "untrusted-client-value");
      } finally { await new Promise(resolve => server.close(resolve)); }
    });
    await t.test("requests older than 500 remain searchable and paged totals cannot include another employee", async () => {
      const employee = await findAccount(pool, "employee@example.com"), hr = await findAccount(pool, "rh@example.com");
      const values = Array.from({ length: 510 }, () => [employee.employeeId, employee.userId, "workVisaAttestation"]);
      await pool.query("INSERT INTO document_requests (employee_id, requested_by_user_id, document_type) VALUES ?", [values]);
      const viewer = { role: "employee", employeeId: employee.employeeId };
      const query = { page: 1, pageSize: 25, q: "", status: "", issued: false };
      const first = await pageDocumentRequests(pool, viewer, protection, query);
      assert.equal(first.total, 510); assert.equal(first.requests.length, 25); assert.equal(first.summary.submitted, 510);
      const last = await pageDocumentRequests(pool, viewer, protection, { ...query, page: 21 });
      assert.equal(last.requests.length, 10);
      const oldest = last.requests.at(-1).id;
      const found = await pageDocumentRequests(pool, viewer, protection, { ...query, q: `DEM-${String(oldest).padStart(6, "0")}` });
      assert.equal(found.total, 1); assert.equal(found.requests[0].id, oldest);
      const other = await pageDocumentRequests(pool, { role: "employee", employeeId: hr.employeeId }, protection, query);
      assert.equal(other.total, 0); assert.deepEqual(other.summary, {});
      assert.equal((await pageDocumentRequests(pool, viewer, protection, { ...query, q: "' OR 1=1 --" })).total, 0);
      const [[type]] = await pool.query("SELECT leave_type_id FROM leave_type_catalog WHERE type_id = 'synthetic-private-leave'");
      await pool.query(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date,
        status, submitted_at, requested_by_user_id, requested_days) VALUES ?`, [Array.from({ length: 510 }, () =>
        [employee.employeeId, type.leave_type_id, "2091-01-01", "2091-01-02", "SUBMITTED", new Date(), employee.userId, 2])]);
      const leaves = await pageLeaveRequests(pool, viewer, protection, query);
      assert.equal(leaves.total, 511); assert.equal(leaves.summary.submitted, 511); assert.equal(leaves.requests.length, 25);
      assert.equal((await pageLeaveRequests(pool, viewer, protection, { ...query, page: 21 })).requests.length, 11);
      assert.equal((await pageLeaveRequests(pool, { role: "employee", employeeId: hr.employeeId }, protection, query)).total, 0);
    });
    await t.test("account pagination limits accounts rather than joined permission rows", async () => {
      const employee = await findAccount(pool, "employee@example.com");
      const [[role]] = await pool.query("SELECT role_id FROM roles WHERE role_name = 'employee'");
      for (let i = 0; i < 30; i++) {
        const [person] = await pool.execute("INSERT INTO employees (employee_number, first_name, last_name) VALUES (?, 'Synthetic', 'Paging')", [`page-fixture-${i}`]);
        const [user] = await pool.execute("INSERT INTO users (username, password_hash, employee_id) VALUES (?, ?, ?)",
          [`page-user-${i}@example.test`, employee.encodedHash, person.insertId]);
        await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [user.insertId, role.role_id]);
      }
      const users = await pageAccounts(pool, { page: 2, pageSize: 25 });
      assert.equal(users.users.length, 8); assert.equal(users.totalAccounts, 33);
      assert.equal(new Set(users.users.map(user => user.id)).size, 8);
      assert.doesNotMatch(JSON.stringify(users), /scrypt|password|encodedHash/u);
      const found = await pageAccounts(pool, { page: 1, pageSize: 25, q: "page-user-29", role: "employee" });
      assert.equal(found.total, 1); assert.equal(found.users[0].username, "page-user-29@example.test");
      assert.equal(found.totalAccounts, 33);
    });
    if (process.env.REQUEST_PAGINATION_BROWSER === "1") await t.test("real browser pages requests, returns to the same list, and purges expired sessions", async () => {
      const server = await createPortalServer({ database: pool, seedDemo: false, personnelProtection: protection, logger() {} });
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      try {
        await verifyRequestPaginationBrowser({ base: `http://127.0.0.1:${server.address().port}`,
          revokeSessions: async () => {
            const employee = await findAccount(pool, "employee@example.com");
            await pool.execute("DELETE FROM portal_sessions WHERE user_id = ?", [employee.userId]);
          } });
      } finally { await new Promise(resolve => server.close(resolve)); }
    });
  } finally {
    auth?.dispose(); if (bounded) await bounded.end(); if (pool) await pool.end();
    if (/^spe_hardening_[a-f0-9]{24}$/u.test(name)) await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await admin.end();
  }
});
