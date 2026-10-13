import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { test } from "node:test";
import { migrate } from "../server/db/migrate.mjs";
import { seedDevelopment } from "../server/db/seed.mjs";
import { createAuthFeature } from "../server/features/auth.mjs";
import { createNotificationFeature } from "../server/features/notifications.mjs";
import { notifyPaperReady } from "../server/db/paper-notifications.mjs";
import { inTransaction } from "../server/db/mysql.mjs";
import { sendJson } from "../server/lib/http.mjs";

const config = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
const missing = ["host", "user", "password"].filter(key => config[key] === undefined);

function cookiesFrom(response, cookies) {
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(";", 1)[0];
    const separator = pair.indexOf("=");
    if (separator > 0) cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
}

const cookieHeader = cookies => [...cookies].map(([key, value]) => `${key}=${value}`).join("; ");

async function login(base, username, password) {
  const cookies = new Map();
  const session = await fetch(`${base}/api/auth/session`);
  cookiesFrom(session, cookies);
  const anonymous = await session.json();
  const response = await fetch(`${base}/api/auth/login`, { method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, Cookie: cookieHeader(cookies),
      "X-CSRF-Token": anonymous.csrfToken }, body: JSON.stringify({ username, password }) });
  cookiesFrom(response, cookies);
  assert.equal(response.status, 200);
  return { cookies, csrfToken: (await response.json()).csrfToken };
}

async function request(base, actor, method, path, { csrf = true } = {}) {
  const headers = { Cookie: cookieHeader(actor.cookies) };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers.Origin = base;
    if (csrf) headers["X-CSRF-Token"] = actor.csrfToken;
  }
  const response = await fetch(`${base}${path}`, { method, headers, ...(method === "GET" ? {} : { body: "{}" }) });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}

async function start(pool) {
  const auth = await createAuthFeature({ logger: () => {}, db: pool });
  const feature = createNotificationFeature(auth, pool);
  const server = createServer((req, res) => {
    let pathname;
    try { pathname = new URL(req.url, `http://${req.headers.host}`).pathname; }
    catch { sendJson(res, 400, { error: "Bad request" }); return; }
    Promise.resolve().then(async () => {
      if (await auth.handle(req, res, pathname)) return;
      if (await feature.handle(req, res, pathname)) return;
      sendJson(res, 404, { error: "Not found" });
    }).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { error: "Internal server error" });
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { auth, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stop(app) {
  if (!app) return;
  app.auth.dispose();
  if (app.server.listening) await new Promise((resolve, reject) => app.server.close(error => error ? reject(error) : resolve()));
}

test("paper-ready notifications are private, idempotent, audited, and persistent", {
  skip: missing.length ? `set TEST_DB_${missing.map(key => key.toUpperCase()).join(", TEST_DB_")} to a disposable MySQL server; credentials need CREATE/DROP DATABASE; DB_NAME/DB_USER/DB_PASSWORD are never read` : false
}, async () => {
  const schemaName = `spe_test_paper_notifications_${randomUUID().replaceAll("-", "")}`;
  assert.match(schemaName, /^spe_test_paper_notifications_[a-f0-9]{32}$/u);
  const admin = await mysql.createConnection(config);
  let pool;
  let app;
  try {
    await admin.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    pool = mysql.createPool({ ...config, database: schemaName, timezone: "Z", connectionLimit: 6 });
    await migrate(pool);
    await seedDevelopment(pool);
    const [[employee]] = await pool.execute("SELECT employee_id FROM employees WHERE employee_number = 'EMP-00128'");
    const [[otherEmployee]] = await pool.execute("SELECT employee_id FROM employees WHERE employee_number = 'EMP-00888'");
    const [[account]] = await pool.execute(`SELECT u.password_hash FROM users u JOIN employees e ON e.employee_id = u.employee_id
      WHERE e.employee_number = 'EMP-00128'`);
    const [[role]] = await pool.execute("SELECT role_id FROM roles WHERE role_name = 'employee'");
    const [[hr]] = await pool.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
    const [[adminActor]] = await pool.execute("SELECT user_id FROM users WHERE username = 'admin'");
    const username = `notification-owner-${randomUUID()}@example.test`;
    const [otherUser] = await pool.execute("INSERT INTO users (username, password_hash, employee_id) VALUES (?, ?, ?)",
      [username, account.password_hash, otherEmployee.employee_id]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [otherUser.insertId, role.role_id]);
    await pool.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
      [otherUser.insertId, `notification-${randomUUID()}`, "Notification Owner"]);

    app = await start(pool);
    const owner = await login(app.base, "employee@example.com", "employee");
    const other = await login(app.base, username, "employee");
    const hrActor = await login(app.base, "rh@example.com", "rhrh");
    const adminUser = await login(app.base, "admin", "admin");

    const created = await inTransaction(pool, db => notifyPaperReady(db, { employeeId: employee.employee_id,
      entityType: "DOCUMENT_REQUEST", entityId: 7001, userId: hr.user_id, ip: "127.0.0.1" }));
    assert.equal(created.created, true);
    assert.ok(created.id > 0);
    const duplicate = await inTransaction(pool, db => notifyPaperReady(db, { employeeId: employee.employee_id,
      entityType: "DOCUMENT_REQUEST", entityId: 7001, userId: hr.user_id, ip: "127.0.0.1" }));
    assert.equal(duplicate.created, false, "duplicate paper-ready events are idempotent");
    const [[auditCount]] = await pool.execute(`SELECT COUNT(*) AS total FROM audit_logs
      WHERE entity_type = 'PAPER_NOTIFICATION' AND entity_id = ?`, [created.id]);
    assert.equal(Number(auditCount.total), 1, "notification creation is audited once");
    const [[storedNotification]] = await pool.execute("SELECT * FROM paper_notifications WHERE notification_id = ?", [created.id]);
    assert.deepEqual(Object.keys(storedNotification).sort(),
      ["created_at", "employee_id", "entity_id", "entity_type", "kind", "notification_id", "read_at"].sort(),
    "notifications contain no name, medical text, or paper content fields");

    const extraValues = Array.from({ length: 104 }, (_, index) =>
      [employee.employee_id, "PAPER_READY", "LEAVE_REQUEST", index + 1, new Date(Date.now() - 86_400_000)]);
    const values = extraValues.map(() => "(?, ?, ?, ?, ?)").join(", ");
    await pool.execute(`INSERT INTO paper_notifications (employee_id, kind, entity_type, entity_id, created_at) VALUES ${values}`,
      extraValues.flat());
    const inbox = await request(app.base, owner, "GET", "/api/notifications");
    assert.equal(inbox.status, 200);
    assert.equal(inbox.body.notifications.length, 100, "inbox listing is capped at 100 newest rows");
    assert.equal(inbox.body.unreadCount, 105, "unread count covers the full inbox, not just the page");
    assert.ok(inbox.body.notifications.every(item => !("details" in item) && !("employeeName" in item) && !("reason" in item)));

    assert.equal((await request(app.base, hrActor, "GET", "/api/notifications")).status, 403);
    assert.equal((await request(app.base, adminUser, "GET", "/api/notifications")).status, 403);
    const crossOwner = await request(app.base, other, "POST", `/api/notifications/${created.id}/read`);
    assert.equal(crossOwner.status, 404, "other employee cannot mark an owner's notification read");
    const missingCsrf = await request(app.base, owner, "POST", `/api/notifications/${created.id}/read`, { csrf: false });
    assert.equal(missingCsrf.status, 403, "mark-read mutations require CSRF");

    await pool.query(`CREATE TRIGGER fail_paper_notification_read_audit BEFORE INSERT ON audit_logs FOR EACH ROW
      BEGIN IF NEW.entity_type = 'PAPER_NOTIFICATION' AND NEW.action_type = 'UPDATE' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'integration test audit failure';
      END IF; END`);
    try {
      const failedRead = await request(app.base, owner, "POST", `/api/notifications/${created.id}/read`);
      assert.equal(failedRead.status, 500);
      const [[unchanged]] = await pool.execute("SELECT read_at FROM paper_notifications WHERE notification_id = ?", [created.id]);
      assert.equal(unchanged.read_at, null, "failed read audit rolls back the read timestamp");
    } finally {
      await pool.query("DROP TRIGGER fail_paper_notification_read_audit");
    }

    const marked = await request(app.base, owner, "POST", `/api/notifications/${created.id}/read`);
    assert.equal(marked.status, 200);
    assert.ok(marked.body.notification.readAt);
    const secondMark = await request(app.base, owner, "POST", `/api/notifications/${created.id}/read`);
    assert.equal(secondMark.status, 200);
    assert.equal(secondMark.body.notification.readAt, marked.body.notification.readAt, "mark read is idempotent");
    await stop(app);
    app = await start(pool);
    const restored = await request(app.base, owner, "GET", "/api/notifications");
    assert.equal(restored.status, 200, "session and inbox survive service restart");
    assert.equal(restored.body.unreadCount, 104);
    assert.equal(restored.body.notifications.find(item => item.id === created.id).readAt, marked.body.notification.readAt);

    const [[signedColumn]] = await pool.execute(`SELECT COUNT(*) AS total FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'documents'
        AND COLUMN_NAME IN ('manual_signed_at', 'manual_signed_by_user_id')`, [schemaName]);
    assert.equal(Number(signedColumn.total), 2, "migration adds manual signature attribution columns");
    assert.ok(adminActor.user_id);
  } finally {
    try {
      await stop(app);
      if (pool) await pool.end();
    } finally {
      try { await admin.query(`DROP DATABASE IF EXISTS \`${schemaName}\``); }
      finally { await admin.end(); }
    }
  }
});
