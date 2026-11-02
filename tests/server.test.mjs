import assert from "node:assert/strict";
import { waitForPaperJob } from "./support/paper-jobs.mjs";
import { request as httpRequest } from "node:http";
import { afterEach, beforeEach, test } from "node:test";
import { createPortalServer } from "../server/server.mjs";
import { requestId } from "../server/lib/request-context.mjs";
import mysql from "mysql2/promise";
import { randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { readMinistryTemplate } from "../server/lib/ministry-docx.mjs";
import { migrate } from "../server/db/migrate.mjs";
import { openDatabase } from "../server/db/mysql.mjs";
import { importPersonnel } from "../server/db/personnel-import.mjs";
import { listPersonnel } from "../server/db/personnel.mjs";
import { assertConvertedSource, createTestMinistryConverter } from "./support/ministry-converter.mjs";

let server;
let baseUrl;
let database;
let schemaName;
const authEvents = [];
const personnelProtection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
const paperConverter = createTestMinistryConverter();

beforeEach(async () => {
  const host = process.env.TEST_DB_HOST || "127.0.0.1";
  const port = Number(process.env.TEST_DB_PORT || 3306);
  const user = process.env.TEST_DB_USER;
  const password = process.env.TEST_DB_PASSWORD;
  if (!user || password === undefined) throw new Error("Set TEST_DB_USER and TEST_DB_PASSWORD for database integration tests");
  schemaName = `spe_drh_test_${randomBytes(8).toString("hex")}`;
  const admin = await mysql.createConnection({ host, port, user, password });
  try { await admin.query(`CREATE DATABASE \`${schemaName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`); }
  finally { await admin.end(); }
  database = await openDatabase({ host, port, user, password, database: schemaName, timezone: "Z", connectionLimit: 5 });
  await migrate(database);
  server = await createPortalServer({ environment: "development", database, seedDemo: true,
    personnelProtection, paperConverter, logger: value => authEvents.push(JSON.parse(value)) });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (database) await database.end();
  if (schemaName) {
    const admin = await mysql.createConnection({ host: process.env.TEST_DB_HOST || "127.0.0.1",
      port: Number(process.env.TEST_DB_PORT || 3306), user: process.env.TEST_DB_USER,
      password: process.env.TEST_DB_PASSWORD });
    try { await admin.query(`DROP DATABASE \`${schemaName}\``); }
    finally { await admin.end(); }
  }
  database = null;
  schemaName = null;
});

const origin = () => baseUrl;
const pairsFrom = response => response.headers.getSetCookie().map(value => value.split(";", 1)[0]);
const cookieValue = (response, name) => pairsFrom(response).find(pair => pair.startsWith(`${name}=`))?.slice(name.length + 1);
const cookieHeader = (...pairs) => pairs.filter(Boolean).join("; ");
const postJson = (path, actor, body, idempotencyKey = null) => {
  const headers = { Origin: origin(), Cookie: actor.cookie, "X-CSRF-Token": actor.csrf, "Content-Type": "application/json" };
  if (path === "/api/leave-requests") headers["Idempotency-Key"] = idempotencyKey ?? randomBytes(18).toString("hex");
  return fetch(`${baseUrl}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
};
const requestWithHost = host => {
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname, port, method: "GET", path: "/", headers: { Host: host } }, response => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
    });
    request.on("error", reject);
    request.end();
  });
};

async function persistCivilIdentity(employeeNumber, names) {
  const [[employee]] = await database.execute("SELECT employee_id FROM employees WHERE employee_number = ?", [employeeNumber]);
  const [[actor]] = await database.execute("SELECT user_id FROM users WHERE username = 'admin'");
  const employeeId = Number(employee.employee_id);
  const version = 1;
  const encrypted = personnelProtection.encrypt(names, { employeeId, section: "civil", version });
  await database.execute(`INSERT INTO employee_career_records
    (employee_id, section, version, encrypted_payload, updated_by_user_id)
    VALUES (?, 'civil', ?, ?, ?)
    ON DUPLICATE KEY UPDATE version = VALUES(version), encrypted_payload = VALUES(encrypted_payload),
      updated_by_user_id = VALUES(updated_by_user_id)`, [employeeId, version, encrypted, actor.user_id]);
}

async function anonymousCsrf() {
  const response = await fetch(`${baseUrl}/api/auth/session`);
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.equal(typeof body.csrfToken, "string");
  return { csrfToken: body.csrfToken, csrfCookie: cookieValue(response, "portal_csrf") };
}

async function login(username, password) {
  const csrf = await anonymousCsrf();
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin(),
      "X-CSRF-Token": csrf.csrfToken,
      Cookie: cookieHeader(`${"portal_csrf"}=${csrf.csrfCookie}`)
    },
      body: JSON.stringify({ username, password, ...(username === "employee@example.com" ? { role: "admin" } : {}) })
  });
  return { response, body: response.status === 200 ? await response.json() : null };
}

async function adminSession() {
  const { response, body } = await login("admin", "admin");
  assert.equal(response.status, 200);
  return {
    cookie: cookieHeader(`portal_session=${cookieValue(response, "portal_session")}`, `portal_csrf=${cookieValue(response, "portal_csrf")}`),
    csrfToken: body.csrfToken
  };
}

async function createFixtureEmployeeAccount(employeeNumber, username) {
  const [[source]] = await database.execute("SELECT password_hash FROM users WHERE username = 'employee@example.com'");
  const [[role]] = await database.execute("SELECT role_id FROM roles WHERE role_name = 'employee'");
  const [employee] = await database.execute(`INSERT INTO employees
    (employee_number, first_name, last_name, date_of_birth, email)
    VALUES (?, 'Imported', 'Fixture', '1991-02-03', ?)`, [employeeNumber, username]);
  const [user] = await database.execute(`INSERT INTO users (username, password_hash, employee_id)
    VALUES (?, ?, ?)`, [username, source.password_hash, employee.insertId]);
  await database.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [user.insertId, role.role_id]);
  await database.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
    [user.insertId, `fixture-${employeeNumber}`, "Imported Fixture"]);
  return login(username, "employee");
}

test("account listing stays protected and role-creation endpoints are absent", async () => {
  const admin = await adminSession();
  const session = await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: admin.cookie } });
  assert.equal(session.status, 200);
  assert.ok(!(await session.json()).user.permissions.includes("roles.manage"));
  const usersResponse = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: admin.cookie } });
  assert.equal(usersResponse.status, 200);
  const users = await usersResponse.json();
  assert.ok(users.users.some(item => item.username === "admin"));
  assert.doesNotMatch(JSON.stringify(users), /salt|hash|password/i);
  const { response: employeeLogin } = await login("employee@example.com", "employee");
  const employeeCookie = `portal_session=${cookieValue(employeeLogin, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: employeeCookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/access`, { headers: { Cookie: admin.cookie } })).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/admin/roles`, {
    method: "POST", headers: { Origin: origin(), Cookie: admin.cookie, "X-CSRF-Token": admin.csrfToken, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Unwanted", workspace: "hr", permissions: ["requests.view"] })
  })).status, 404);
});

test("only administrators can add requestable document types", async () => {
  const admin = await adminSession();
  const { response: employeeLogin, body: employeeSession } = await login("employee@example.com", "employee");
  const employeeCookie = `portal_session=${cookieValue(employeeLogin, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/document-types`)).status, 401);
  const initial = await fetch(`${baseUrl}/api/document-types`, { headers: { Cookie: employeeCookie } });
  assert.equal(initial.status, 200);
  assert.ok((await initial.json()).types.some(type => type.id === "workVisaAttestation"));

  const entry = { kind: "certificat", names: { fr: "Certificat de stage", en: "Internship certificate", ar: "شهادة تربص" } };
  const post = (cookie, token, value = entry, requestOrigin = origin()) => fetch(`${baseUrl}/api/admin/document-types`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: requestOrigin, "X-CSRF-Token": token, Cookie: cookie },
    body: JSON.stringify(value)
  });
  assert.equal((await post("", admin.csrfToken)).status, 401);
  assert.equal((await post(employeeCookie, employeeSession.csrfToken)).status, 403);
  assert.equal((await post(admin.cookie, "invalid")).status, 403);
  assert.equal((await post(admin.cookie, admin.csrfToken, entry, "http://attacker.invalid")).status, 403);
  assert.equal((await post(admin.cookie, admin.csrfToken, { ...entry, names: { fr: "Certificat de stage" } })).status, 400);
  assert.equal((await post(admin.cookie, admin.csrfToken, { ...entry, names: { ...entry.names, fr: "<script>" } })).status, 400);
  assert.equal((await post(admin.cookie, admin.csrfToken, { ...entry, names: { ...entry.names, fr: "Certificat\u202Estage" } })).status, 400);
  const created = await post(admin.cookie, admin.csrfToken);
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.type.names.fr, entry.names.fr);
  assert.equal(body.type.kind, entry.kind);
  assert.equal((await post(admin.cookie, admin.csrfToken)).status, 409);
  const visible = await fetch(`${baseUrl}/api/document-types`, { headers: { Cookie: employeeCookie } });
  assert.equal(visible.status, 200);
  assert.ok((await visible.json()).types.some(type => type.id === body.type.id));
  assert.ok(authEvents.some(event => event.event === "document_type_created" && event.typeId === body.type.id));
  assert.ok(!authEvents.some(event => JSON.stringify(event).includes(entry.names.fr)));
});

test("retiring a document type requires admin verification and retains its label", async () => {
  const admin = await adminSession();
  const { response: employeeLogin, body: employeeSession } = await login("employee@example.com", "employee");
  const employeeCookie = `portal_session=${cookieValue(employeeLogin, "portal_session")}`;
  const create = await fetch(`${baseUrl}/api/admin/document-types`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin(), "X-CSRF-Token": admin.csrfToken, Cookie: admin.cookie },
    body: JSON.stringify({ kind: "attestation", names: { fr: "Attestation de mission", en: "Mission certificate", ar: "شهادة مهمة" } })
  });
  assert.equal(create.status, 201);
  const { type } = await create.json();
  const remove = (cookie, token, requestOrigin = origin()) => fetch(`${baseUrl}/api/admin/document-types/${type.id}`, {
    method: "DELETE", headers: { Origin: requestOrigin, "X-CSRF-Token": token, Cookie: cookie }
  });
  assert.equal((await remove("", admin.csrfToken)).status, 401);
  assert.equal((await remove(employeeCookie, employeeSession.csrfToken)).status, 403);
  assert.equal((await remove(admin.cookie, "invalid")).status, 403);
  assert.equal((await remove(admin.cookie, admin.csrfToken, "http://attacker.invalid")).status, 403);
  const retired = await remove(admin.cookie, admin.csrfToken);
  assert.equal(retired.status, 200);
  assert.equal((await retired.json()).type.active, false);
  const list = await fetch(`${baseUrl}/api/document-types`, { headers: { Cookie: employeeCookie } });
  assert.deepEqual((await list.json()).types.find(item => item.id === type.id), { ...type, active: false });
  assert.equal((await remove(admin.cookie, admin.csrfToken)).status, 409);
  assert.ok(authEvents.some(event => event.event === "document_type_retired" && event.typeId === type.id));
  assert.ok(!authEvents.some(event => JSON.stringify(event).includes(type.names.fr)));
});

test("leave types can be created and retired only by an administrator", async () => {
  const admin = await adminSession();
  const { response: employeeLogin, body: employeeSession } = await login("employee@example.com", "employee");
  const employeeCookie = `portal_session=${cookieValue(employeeLogin, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/leave-types`)).status, 401);
  const initial = await fetch(`${baseUrl}/api/leave-types`, { headers: { Cookie: employeeCookie } });
  assert.equal((await initial.json()).types.filter(type => type.templateKey).length, 9);

  const entry = { names: { fr: "Congé annuel", en: "Annual leave", ar: "عطلة سنوية" }, defaultDays: 30 };
  const create = (cookie, token, value = entry, requestOrigin = origin()) => fetch(`${baseUrl}/api/admin/leave-types`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: requestOrigin, "X-CSRF-Token": token, Cookie: cookie },
    body: JSON.stringify(value)
  });
  assert.equal((await create("", admin.csrfToken)).status, 401);
  assert.equal((await create(employeeCookie, employeeSession.csrfToken)).status, 403);
  assert.equal((await create(admin.cookie, "wrong")).status, 403);
  assert.equal((await create(admin.cookie, admin.csrfToken, entry, "http://attacker.invalid")).status, 403);
  assert.equal((await create(admin.cookie, admin.csrfToken, { ...entry, defaultDays: 0 })).status, 400);
  assert.equal((await create(admin.cookie, admin.csrfToken, { ...entry, defaultDays: 1.5 })).status, 400);
  assert.equal((await create(admin.cookie, admin.csrfToken, { ...entry, defaultDays: "30" })).status, 400);
  assert.equal((await create(admin.cookie, admin.csrfToken, { ...entry, names: { ...entry.names, fr: "<script>" } })).status, 400);
  const added = await create(admin.cookie, admin.csrfToken);
  assert.equal(added.status, 201);
  const { type } = await added.json();
  assert.deepEqual(type, { id: type.id, ...entry, active: true, requiresBalance: true,
    templateKey: null, templateReviewRequired: false, requestFields: [], balanceGroup: type.id,
    maxDays: 30, fixedDays: null, rulesVersion: 1, requestable: true, unavailableReason: null });
  assert.equal((await create(admin.cookie, admin.csrfToken)).status, 409);
  assert.ok(authEvents.some(event => event.event === "leave_type_created" && event.typeId === type.id));

  const remove = (cookie, token, requestOrigin = origin()) => fetch(`${baseUrl}/api/admin/leave-types/${type.id}`, {
    method: "DELETE", headers: { Origin: requestOrigin, "X-CSRF-Token": token, Cookie: cookie }
  });
  assert.equal((await remove(employeeCookie, employeeSession.csrfToken)).status, 403);
  assert.equal((await remove(admin.cookie, "wrong")).status, 403);
  assert.equal((await remove(admin.cookie, admin.csrfToken, "http://attacker.invalid")).status, 403);
  const removed = await remove(admin.cookie, admin.csrfToken);
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).type.active, false);
  assert.equal((await remove(admin.cookie, admin.csrfToken)).status, 409);
  const retained = await fetch(`${baseUrl}/api/leave-types`, { headers: { Cookie: employeeCookie } });
  const retainedTypes = (await retained.json()).types;
  assert.deepEqual(retainedTypes.find(item => item.id === type.id), { ...type, active: false,
    requestable: false, unavailableReason: "LEAVE_TYPE_UNAVAILABLE" });
  assert.equal(retainedTypes.filter(item => item.templateKey).length, 9);
  assert.ok(authEvents.some(event => event.event === "leave_type_retired" && event.typeId === type.id));
  assert.ok(!authEvents.some(event => JSON.stringify(event).includes(entry.names.fr)));
});

test("retired account registration and admin review endpoints are absent", async () => {
  const admin = await adminSession();
  const csrf = await anonymousCsrf();
  const retired = [
    ["GET", "/api/registration-requests", null, { Cookie: `portal_csrf=${csrf.csrfCookie}` }],
    ["POST", "/api/registration-requests", { employeeNumber: "EMP-00128" }, {
      Origin: origin(), "X-CSRF-Token": csrf.csrfToken, Cookie: `portal_csrf=${csrf.csrfCookie}`, "Content-Type": "application/json"
    }],
    ["GET", "/api/admin/registration-requests", null, { Cookie: admin.cookie }],
    ["POST", "/api/admin/registration-requests/1/approve", {}, {
      Origin: origin(), "X-CSRF-Token": admin.csrfToken, Cookie: admin.cookie, "Content-Type": "application/json"
    }]
  ];
  for (const [method, path, body, headers] of retired) {
    const response = await fetch(`${baseUrl}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal(response.status, 404, `${method} ${path} is retired`);
  }
  for (const credentials of [["rh@example.com", "rhrh"], ["employee@example.com", "employee"]]) {
    const { response: loginResponse, body } = await login(...credentials);
    const cookie = cookieHeader(`portal_session=${cookieValue(loginResponse, "portal_session")}`,
      `portal_csrf=${cookieValue(loginResponse, "portal_csrf")}`);
    assert.ok(!body.user.permissions.includes("accounts.review"));
    const get = await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: cookie } });
    assert.equal(get.status, 404);
    const post = await fetch(`${baseUrl}/api/admin/registration-requests/1/approve`, { method: "POST",
      headers: { Origin: origin(), Cookie: cookie, "X-CSRF-Token": body.csrfToken, "Content-Type": "application/json" },
      body: JSON.stringify({ roleId: "admin" }) });
    assert.equal(post.status, 404);
  }
  const session = await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: admin.cookie } });
  assert.ok(!(await session.json()).user.permissions.includes("accounts.review"));
});

test("demo accounts authenticate into server assigned roles and role routes enforce access", async () => {
  const credentials = [
    ["admin", "admin", "admin", "/admin", "/hr"],
    ["rh@example.com", "rhrh", "hr", "/hr", "/employee"],
    ["employee@example.com", "employee", "employee", "/employee", "/admin"]
  ];

  for (const [username, password, role, allowedPath, deniedPath] of credentials) {
    const { response, body } = await login(username, password);
    assert.equal(response.status, 200);
    assert.equal(body.user.id, role);
    assert.equal(body.user.username, username);
    assert.equal(body.user.role, role);
    assert.equal(body.user.roleId, role);
    assert.ok(body.user.permissions.length > 0);
    assert.equal(body.user.permissions.includes("payroll.view"), false);
    assert.equal(body.user.displayName, role === "admin" ? "Administrator" : role === "hr" ? "Agent RH" : "Samira Benali");
    assert.equal(typeof body.csrfToken, "string");

    const sessionCookie = cookieValue(response, "portal_session");
    const csrfCookie = cookieValue(response, "portal_csrf");
    assert.ok(sessionCookie);
    assert.ok(csrfCookie);
    assert.ok(response.headers.getSetCookie().some(value => value.includes("HttpOnly") && value.startsWith("portal_session=")));
    assert.ok(response.headers.getSetCookie().some(value => value.includes("SameSite=Strict") && value.startsWith("portal_session=")));
    assert.ok(response.headers.getSetCookie().some(value => value.includes("Max-Age=28800") && value.startsWith("portal_session=")));
    assert.equal(Object.hasOwn(body, "sessionToken"), false, "The authentication token is never returned as browser-readable JSON");

    const sessionResponse = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Cookie: cookieHeader(`portal_session=${sessionCookie}`, `portal_csrf=${csrfCookie}`) }
    });
    assert.equal(sessionResponse.status, 200);
    assert.deepEqual((await sessionResponse.json()).user, body.user);

    const allowed = await fetch(`${baseUrl}${allowedPath}`, { headers: { Cookie: `portal_session=${sessionCookie}` } });
    const denied = await fetch(`${baseUrl}${deniedPath}`, { headers: { Cookie: `portal_session=${sessionCookie}` } });
    assert.equal(allowed.status, 200);
    assert.equal(denied.status, 403);

    const logout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Origin: origin(),
        "X-CSRF-Token": body.csrfToken,
        Cookie: cookieHeader(`portal_session=${sessionCookie}`, `portal_csrf=${csrfCookie}`)
      }
    });
    const rejectedLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Origin: origin(),
        "X-CSRF-Token": "invalid",
        Cookie: cookieHeader(`portal_session=${sessionCookie}`, `portal_csrf=${csrfCookie}`)
      }
    });
    assert.equal(rejectedLogout.status, 403);
    assert.equal(logout.status, 204);
    const afterLogout = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Cookie: `portal_session=${sessionCookie}` }
    });
    assert.equal(afterLogout.status, 401);
  }
});

test("login rejects invalid credentials and CSRF or cross-origin requests", async () => {
  const csrf = await anonymousCsrf();
  const invalidCsrf = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin(), "X-CSRF-Token": "wrong", Cookie: `portal_csrf=${csrf.csrfCookie}` },
    body: JSON.stringify({ username: "admin", password: "admin" })
  });
  assert.equal(invalidCsrf.status, 403);

  const crossOrigin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://attacker.example", "X-CSRF-Token": csrf.csrfToken, Cookie: `portal_csrf=${csrf.csrfCookie}` },
    body: JSON.stringify({ username: "admin", password: "admin" })
  });
  assert.equal(crossOrigin.status, 403);

  const badCredentials = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin(), "X-CSRF-Token": csrf.csrfToken, Cookie: `portal_csrf=${csrf.csrfCookie}` },
    body: JSON.stringify({ username: "admin", password: "wrong" })
  });
  assert.equal(badCredentials.status, 401);
  assert.deepEqual(await badCredentials.json(), { error: "Invalid username or password" });
});

test("document journey is authorized, audited, durable, and private across employees", async () => {
  await persistCivilIdentity("EMP-00128", {
    firstNameAr: "سميرة", familyNameAr: "بن علي", firstNameLatin: "Samira", familyNameLatin: "Benali"
  });
  const employeeLogin = await login("employee@example.com", "employee");
  assert.equal(employeeLogin.response.status, 200);
  const employee = { cookie: cookieHeader(`portal_session=${cookieValue(employeeLogin.response, "portal_session")}`,
    `portal_csrf=${cookieValue(employeeLogin.response, "portal_csrf")}`), csrf: employeeLogin.body.csrfToken };
  const hrLogin = await login("rh@example.com", "rhrh");
  assert.equal(hrLogin.response.status, 200);
  const hr = { cookie: cookieHeader(`portal_session=${cookieValue(hrLogin.response, "portal_session")}`,
    `portal_csrf=${cookieValue(hrLogin.response, "portal_csrf")}`), csrf: hrLogin.body.csrfToken };
  const mutate = (path, actor, body = {}) => fetch(`${baseUrl}${path}`, { method: "POST",
    headers: { Origin: origin(), Cookie: actor.cookie, "X-CSRF-Token": actor.csrf,
      "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const submitted = await mutate("/api/document-requests", employee, { typeId: "workVisaAttestation" });
  assert.equal(submitted.status, 201, JSON.stringify(await submitted.clone().json()));
  const created = (await submitted.json()).request;
  assert.equal(created.status, "submitted");
  assert.equal(created.employee, "self");
  assert.equal((await mutate(`/api/document-requests/${created.id}/take`, employee)).status, 403);
  assert.equal((await mutate(`/api/document-requests/${created.id}/issue`, hr)).status, 409);
  assert.equal((await mutate(`/api/document-requests/${created.id}/take`, hr)).status, 200);
  assert.equal((await mutate(`/api/document-requests/${created.id}/approve`, hr)).status, 200);
  const converterCallsBeforeIssue = paperConverter.calls.length;
  const issued = await mutate(`/api/document-requests/${created.id}/issue`, hr,
    { paperData: { rank: "Grade fictif A", employmentStart: "2020-01-01" } });
  assert.equal(issued.status, 202);
  const queued = await issued.json();
  const job = await waitForPaperJob(async () => {
    const response = await fetch(`${baseUrl}/api/paper-jobs/${queued.job.id}`, { headers: { Cookie: hr.cookie } });
    return { status: response.status, body: await response.json() };
  });
  assert.equal(job.status, "succeeded");
  const issuedDetail = await fetch(`${baseUrl}/api/document-requests/${created.id}`, { headers: { Cookie: hr.cookie } });
  assert.equal((await issuedDetail.json()).request.status, "issued");
  const source = await assertConvertedSource(paperConverter, "visa-attestation",
    ["Grade fictif A", "Samira", "Benali", "01/01/2020"], converterCallsBeforeIssue);
  assert.equal(source.metadata.templateVersion, 3);
  const cleanVisaTemplate = await readMinistryTemplate("visa-attestation");
  assert.equal(source.metadata.sourceSha256,
    cleanVisaTemplate.specification.sourceSha256 || cleanVisaTemplate.specification.sha256);
  assert.equal(source.metadata.renderedTemplateSha256, cleanVisaTemplate.specification.sha256);
  assert.equal((await mutate(`/api/document-requests/${created.id}/issue`, hr)).status, 409);
  const [issuedRows] = await database.execute("SELECT COUNT(*) AS total FROM documents WHERE reference_number = ?", [`DEM-${String(created.id).padStart(6, "0")}`]);
  assert.equal(issuedRows[0].total, 1);
  const file = await fetch(`${baseUrl}/api/document-requests/${created.id}/download`, { headers: { Cookie: employee.cookie } });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0, 4).toString(), "%PDF");

  const admin = await adminSession();
  const addedType = await fetch(`${baseUrl}/api/admin/document-types`, { method: "POST",
    headers: { Origin: origin(), Cookie: admin.cookie, "X-CSRF-Token": admin.csrfToken, "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "attestation", names: { fr: "Attestation de stage", en: "Internship attestation", ar: "شهادة تربص" } }) });
  assert.equal(addedType.status, 201);
  const persistedTypeId = (await addedType.json()).type.id;
  const addedLeave = await fetch(`${baseUrl}/api/admin/leave-types`, { method: "POST",
    headers: { Origin: origin(), Cookie: admin.cookie, "X-CSRF-Token": admin.csrfToken, "Content-Type": "application/json" },
    body: JSON.stringify({ names: { fr: "Congé test", en: "Test leave", ar: "عطلة تجريبية" }, defaultDays: 2 }) });
  assert.equal(addedLeave.status, 201);
  const persistedLeaveId = (await addedLeave.json()).type.id;
  const otherLogin = await createFixtureEmployeeAccount("TEST-OTHER-001", "other-fixture@example.test");
  assert.equal(otherLogin.response.status, 200);
  const otherCookie = `portal_session=${cookieValue(otherLogin.response, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/document-requests/${created.id}`, { headers: { Cookie: otherCookie } })).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/document-requests/${created.id}/download`, { headers: { Cookie: otherCookie } })).status, 404);
  const otherList = await fetch(`${baseUrl}/api/document-requests`, { headers: { Cookie: otherCookie } });
  assert.deepEqual((await otherList.json()).requests, []);

  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  server = await createPortalServer({ environment: "development", database, seedDemo: false, personnelProtection, paperConverter, logger: () => {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: employee.cookie } })).status, 200);
  const restored = await fetch(`${baseUrl}/api/document-requests/${created.id}`, { headers: { Cookie: employee.cookie } });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).request.status, "issued");
  assert.equal((await fetch(`${baseUrl}/api/document-requests/${created.id}/download`, { headers: { Cookie: employee.cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: admin.cookie } })).status, 404);
  const restoredTypes = await fetch(`${baseUrl}/api/document-types`, { headers: { Cookie: employee.cookie } });
  assert.ok((await restoredTypes.json()).types.some(type => type.id === persistedTypeId));
  const restoredLeaves = await fetch(`${baseUrl}/api/leave-types`, { headers: { Cookie: employee.cookie } });
  assert.ok((await restoredLeaves.json()).types.some(type => type.id === persistedLeaveId));
  assert.equal((await login("other-fixture@example.test", "employee")).response.status, 200);
  const [workflow] = await database.execute("SELECT action FROM workflow_actions WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ? ORDER BY workflow_action_id", [created.id]);
  assert.deepEqual(workflow.map(row => row.action), ["SUBMITTED", "IN_REVIEW", "APPROVED", "ISSUED"]);
  const [audits] = await database.execute("SELECT action_type FROM audit_logs WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?", [created.id]);
  assert.deepEqual(audits.filter(row => row.action_type !== "READ").map(row => row.action_type), ["CREATE", "UPDATE", "APPROVE", "GENERATE_DOCUMENT"]);
  assert.ok(audits.some(row => row.action_type === "READ"));
  const [downloadAudit] = await database.execute("SELECT COUNT(*) AS total FROM audit_logs WHERE entity_type = 'DOCUMENT'");
  assert.ok(downloadAudit[0].total >= 2);
});

test("Word conversion failure exhausts bounded retries and leaves issuance rows and workflow unchanged", async () => {
  await persistCivilIdentity("EMP-00128", {
    firstNameAr: "سميرة", familyNameAr: "بن علي", firstNameLatin: "Samira", familyNameLatin: "Benali"
  });
  const employeeLogin = await login("employee@example.com", "employee");
  const hrLogin = await login("rh@example.com", "rhrh");
  const actor = result => ({ cookie: cookieHeader(`portal_session=${cookieValue(result.response, "portal_session")}`,
    `portal_csrf=${cookieValue(result.response, "portal_csrf")}`), csrf: result.body.csrfToken });
  const employee = actor(employeeLogin);
  const hr = actor(hrLogin);
  const mutate = (path, who, body = {}) => fetch(`${baseUrl}${path}`, { method: "POST",
    headers: { Origin: origin(), Cookie: who.cookie, "X-CSRF-Token": who.csrf, "Content-Type": "application/json" },
    body: JSON.stringify(body) });
  const created = await mutate("/api/document-requests", employee, { typeId: "workVisaAttestation" });
  assert.equal(created.status, 201);
  const id = (await created.json()).request.id;
  assert.equal((await mutate(`/api/document-requests/${id}/take`, hr)).status, 200);
  assert.equal((await mutate(`/api/document-requests/${id}/approve`, hr)).status, 200);

  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  const failingConverter = async docx => {
    assert.ok(Buffer.isBuffer(docx), "conversion receives the filled DOCX source");
    const error = new Error("synthetic Word conversion failure");
    error.code = "WORD_PDF_CONVERSION_FAILED";
    throw error;
  };
  server = await createPortalServer({ environment: "development", database, seedDemo: false,
    personnelProtection, paperConverter: failingConverter, logger: () => {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const freshEmployeeLogin = await login("employee@example.com", "employee");
  const freshHrLogin = await login("rh@example.com", "rhrh");
  const freshHr = actor(freshHrLogin);
  const docsBefore = Number((await database.query("SELECT COUNT(*) AS total FROM documents"))[0][0].total);
  const issued = await mutate(`/api/document-requests/${id}/issue`, freshHr,
    { paperData: { rank: "Grade fictif A", employmentStart: "2020-01-01" } });
  assert.equal(issued.status, 202);
  const queued = await issued.json();
  const job = await waitForPaperJob(async () => {
    const response = await fetch(`${baseUrl}/api/paper-jobs/${queued.job.id}`, { headers: { Cookie: freshHr.cookie } });
    return { status: response.status, body: await response.json() };
  });
  assert.equal(job.status, "failed");
  assert.equal(job.attempts, 3);
  assert.equal(Number((await database.query("SELECT COUNT(*) AS total FROM documents"))[0][0].total), docsBefore);
  const [[requestRow]] = await database.execute("SELECT status, issued_document_id FROM document_requests WHERE document_request_id = ?", [id]);
  assert.equal(requestRow.status, "APPROVED");
  assert.equal(requestRow.issued_document_id, null);
  const [issuedActions] = await database.execute(`SELECT action FROM workflow_actions
    WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?`, [id]);
  assert.deepEqual(issuedActions.map(row => row.action), ["SUBMITTED", "IN_REVIEW", "APPROVED"]);
  const [generationAudits] = await database.execute(`SELECT audit_id FROM audit_logs
    WHERE action_type = 'GENERATE_DOCUMENT' AND entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?`, [id]);
  assert.equal(generationAudits.length, 0);
  assert.equal(freshEmployeeLogin.response.status, 200);
});

test("an employee record can be linked to only one account", async () => {
  const [[employee]] = await database.execute(`SELECT e.employee_id FROM employees e
    JOIN users u ON u.employee_id = e.employee_id WHERE u.username = 'employee@example.com'`);
  const [[source]] = await database.execute("SELECT password_hash FROM users WHERE username = 'employee@example.com'");
  await assert.rejects(database.execute(`INSERT INTO users (username, password_hash, employee_id)
    VALUES ('duplicate-link@example.test', ?, ?)`, [source.password_hash, employee.employee_id]), error => error.code === "ER_DUP_ENTRY");
  const [duplicates] = await database.execute("SELECT user_id FROM users WHERE employee_id = ?", [employee.employee_id]);
  assert.equal(duplicates.length, 1);
});
test("RH rejection after taking a request requires a reason and remains auditable", async () => {
  const employeeLogin = await login("employee@example.com", "employee");
  const hrLogin = await login("rh@example.com", "rhrh");
  const actor = response => ({ cookie: `portal_session=${cookieValue(response, "portal_session")}`,
    csrf: cookieValue(response, "portal_csrf") });
  const employee = actor(employeeLogin.response);
  const hr = actor(hrLogin.response);
  const post = (path, who, body) => fetch(`${baseUrl}${path}`, { method: "POST",
    headers: { Origin: origin(), Cookie: who.cookie, "X-CSRF-Token": who.csrf,
      "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const created = await post("/api/document-requests", employee, { typeId: "employmentDeclaration" });
  assert.equal(created.status, 201);
  const id = (await created.json()).request.id;
  assert.equal((await post(`/api/document-requests/${id}/take`, hr, {})).status, 200);
  assert.equal((await post(`/api/document-requests/${id}/reject`, hr, {})).status, 400);
  const rejected = await post(`/api/document-requests/${id}/reject`, hr, { reason: "Pièces manquantes" });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).request.status, "rejected");
  assert.equal((await post(`/api/document-requests/${id}/issue`, hr, {})).status, 409);
  const [actions] = await database.execute("SELECT action, comments FROM workflow_actions WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ? ORDER BY workflow_action_id", [id]);
  assert.deepEqual(actions.map(row => row.action), ["SUBMITTED", "IN_REVIEW", "REJECTED"]);
  assert.equal(actions[2].comments, "Pièces manquantes");
});

test("leave submission, RH approval, balances, history and ownership survive restart", async () => {
  const employeeLogin = await login("employee@example.com", "employee");
  const hrLogin = await login("rh@example.com", "rhrh");
  const admin = await adminSession();
  const actor = response => ({ cookie: cookieHeader(`portal_session=${cookieValue(response, "portal_session")}`,
    `portal_csrf=${cookieValue(response, "portal_csrf")}`), csrf: response === employeeLogin.response ? employeeLogin.body.csrfToken : hrLogin.body.csrfToken });
  const employee = actor(employeeLogin.response);
  const hr = actor(hrLogin.response);
  const post = postJson;
  const typeCreated = await post("/api/admin/leave-types", { cookie: admin.cookie, csrf: admin.csrfToken }, {
    names: { fr: "Congé annuel test", en: "Annual leave test", ar: "عطلة سنوية تجريبية" },
    defaultDays: 30, requiresBalance: true
  });
  assert.equal(typeCreated.status, 201);
  const typeId = (await typeCreated.json()).type.id;
  const allocated = await post("/api/hr/leave-balances", hr, { employeeNumber: "EMP-00128",
    typeId, year: 2027, allocatedDays: 8, reason: "Solde RH validé" });
  assert.equal(allocated.status, 200);
  const submissionBody = { typeId, startDate: "2027-01-02", endDate: "2027-01-06", reason: "Congé planifié" };
  const submissionKey = randomBytes(18).toString("hex");
  const submitted = await post("/api/leave-requests", employee, submissionBody, submissionKey);
  assert.equal(submitted.status, 201);
  const created = (await submitted.json()).request;
  assert.equal(created.days, 5);
  assert.equal(created.status, "submitted");
  assert.deepEqual(created.charges.map(item => [item.reservationStatus, item.reservedDays, item.availableDays]),
    [["ACTIVE", 5, 3]]);
  const replayed = await post("/api/leave-requests", employee, submissionBody, submissionKey);
  assert.equal(replayed.status, 200);
  assert.equal((await replayed.json()).request.id, created.id, "a replay with the same key returns the held request");
  const heldBalance = await fetch(`${baseUrl}/api/leave-balances`, { headers: { Cookie: employee.cookie } });
  assert.equal(heldBalance.status, 200);
  assert.deepEqual((await heldBalance.json()).balances.find(item => item.typeId === typeId && item.year === 2027),
    { typeId, year: 2027, allocatedDays: 8, usedDays: 0, reservedDays: 5, availableDays: 3 });
  assert.equal((await post("/api/hr/leave-balances", hr, { employeeNumber: "EMP-00128",
    typeId, year: 2027, allocatedDays: 4, reason: "Solde revu à la baisse" })).status, 409,
  "RH cannot reduce allocation below active reservations");
  assert.equal((await post(`/api/leave-requests/${created.id}/approve`, employee, {})).status, 403);
  const approvedResponse = await post(`/api/leave-requests/${created.id}/approve`, hr, {});
  assert.equal(approvedResponse.status, 200);
  const own = await fetch(`${baseUrl}/api/leave-requests/${created.id}`, { headers: { Cookie: employee.cookie } });
  assert.equal(own.status, 200);
  const leave = (await own.json()).request;
  assert.equal(leave.status, "approved");
  assert.deepEqual(leave.history.map(item => item.action), ["SUBMITTED", "APPROVED"]);
  assert.deepEqual(leave.charges.map(item => [item.reservationStatus, item.reservedDays, item.usedDays, item.availableDays]),
    [["CONSUMED", 0, 5, 3]]);
  const balance = await fetch(`${baseUrl}/api/leave-balances`, { headers: { Cookie: employee.cookie } });
  assert.equal(balance.status, 200);
  assert.deepEqual((await balance.json()).balances.find(item => item.typeId === typeId && item.year === 2027),
    { typeId, year: 2027, allocatedDays: 8, usedDays: 5, reservedDays: 0, availableDays: 3 });

  const rejectedResponse = await post("/api/leave-requests", employee, { typeId,
    startDate: "2027-01-10", endDate: "2027-01-11", reason: "Congé à replanifier" });
  assert.equal(rejectedResponse.status, 201);
  const rejected = (await rejectedResponse.json()).request;
  assert.equal(rejected.charges[0].reservationStatus, "ACTIVE");
  assert.equal((await post(`/api/leave-requests/${rejected.id}/reject`, hr, { reason: "Dates incompatibles" })).status, 200);
  const rejectedBalance = await fetch(`${baseUrl}/api/leave-balances`, { headers: { Cookie: employee.cookie } });
  assert.deepEqual((await rejectedBalance.json()).balances.find(item => item.typeId === typeId && item.year === 2027),
    { typeId, year: 2027, allocatedDays: 8, usedDays: 5, reservedDays: 0, availableDays: 3 });

  const otherLogin = await createFixtureEmployeeAccount("TEST-OTHER-002", "other-leave@example.test");
  const otherCookie = `portal_session=${cookieValue(otherLogin.response, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/leave-requests/${created.id}`, { headers: { Cookie: otherCookie } })).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/leave-requests/${created.id}/download`, { headers: { Cookie: otherCookie } })).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/leave-balances?employeeNumber=EMP-00128`, { headers: { Cookie: otherCookie } })).status, 400);
  const otherBalances = await fetch(`${baseUrl}/api/leave-balances`, { headers: { Cookie: otherCookie } });
  assert.equal(otherBalances.status, 200);
  assert.deepEqual((await otherBalances.json()).balances, []);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/leave-requests`, { headers: { Cookie: otherCookie } })).json()).requests, []);

  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  server = await createPortalServer({ environment: "development", database, seedDemo: false, personnelProtection, paperConverter, logger: () => {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${baseUrl}/api/leave-requests/${created.id}`, { headers: { Cookie: employee.cookie } })).status, 200);
  const [audits] = await database.execute("SELECT action_type FROM audit_logs WHERE entity_type = 'LEAVE_REQUEST' AND entity_id = ? ORDER BY audit_id", [created.id]);
  assert.deepEqual(audits.filter(row => row.action_type !== "READ").map(row => row.action_type), ["CREATE", "APPROVE"]);
  assert.ok(audits.some(row => row.action_type === "READ"));
});

test("cross-year calendar charges and an RH balance exception are recorded", async () => {
  const employeeLogin = await login("employee@example.com", "employee");
  const hrLogin = await login("rh@example.com", "rhrh");
  const admin = await adminSession();
  const actor = (loginResult, response) => ({ cookie: `portal_session=${cookieValue(response, "portal_session")}`,
    csrf: loginResult.body.csrfToken });
  const employee = actor(employeeLogin, employeeLogin.response);
  const hr = actor(hrLogin, hrLogin.response);
  const post = postJson;
  const catalog = await post("/api/admin/leave-types", { cookie: admin.cookie, csrf: admin.csrfToken }, {
    names: { fr: "Congé annuel test", en: "Annual leave test", ar: "عطلة سنوية تجريبية" }, defaultDays: 30
  });
  assert.equal(catalog.status, 201);
  const typeId = (await catalog.json()).type.id;
  const requestBody = { typeId, startDate: "2027-12-30", endDate: "2028-01-02", reason: "Fin d'année" };
  const insufficient = await post("/api/leave-requests", employee, requestBody);
  assert.equal(insufficient.status, 409, "a balance-requiring request cannot be submitted without allocation");
  assert.deepEqual((await insufficient.json()).shortages.map(item => [item.year, item.missingDays]), [[2027, 2], [2028, 2]]);
  const [[employeeRow]] = await database.execute("SELECT employee_id FROM employees WHERE employee_number = ?", ["EMP-00128"]);
  const [[typeRow]] = await database.execute("SELECT leave_type_id FROM leave_type_catalog WHERE type_id = ?", [typeId]);
  const [[unsubmitted]] = await database.execute(`SELECT COUNT(*) AS total FROM leave_requests
    WHERE employee_id = ? AND leave_type_id = ? AND start_date = ? AND end_date = ?`,
  [employeeRow.employee_id, typeRow.leave_type_id, requestBody.startDate, requestBody.endDate]);
  assert.equal(unsubmitted.total, 0, "the insufficient submission leaves no request row");
  for (const year of [2027, 2028]) {
    const allocation = await post("/api/hr/leave-balances", hr, { employeeNumber: "EMP-00128",
      typeId, year, allocatedDays: 2, reason: "Solde RH validé" });
    assert.equal(allocation.status, 200);
  }
  const submitted = await post("/api/leave-requests", employee, requestBody);
  assert.equal(submitted.status, 201);
  const request = (await submitted.json()).request;
  assert.equal(request.days, 4);
  assert.deepEqual(request.charges.map(item => [item.year, item.days]), [[2027, 2], [2028, 2]]);
  assert.deepEqual(request.charges.map(item => [item.reservationStatus, item.reservedDays, item.availableDays]),
    [["ACTIVE", 2, 0], ["ACTIVE", 2, 0]]);
  await database.execute(`UPDATE leave_balances SET allocated_days = 0
    WHERE employee_id = ? AND leave_type_id = ? AND year IN (2027, 2028)`, [employeeRow.employee_id, typeRow.leave_type_id]);
  const blocked = await post(`/api/leave-requests/${request.id}/approve`, hr, {});
  assert.equal(blocked.status, 409);
  assert.deepEqual((await blocked.json()).shortages.map(item => [item.year, item.missingDays]), [[2027, 2], [2028, 2]]);
  assert.equal((await post(`/api/leave-requests/${request.id}/approve`, hr,
    { overrideBalance: true, reason: "x" })).status, 400);
  const exception = await post(`/api/leave-requests/${request.id}/approve`, hr,
    { overrideBalance: true, reason: "Dérogation RH validée" });
  assert.equal(exception.status, 200);
  const approved = (await exception.json()).request;
  assert.equal(approved.balanceOverride, true);
  assert.deepEqual(approved.charges.map(item => item.availableDays), [-2, -2]);
  assert.deepEqual(approved.charges.map(item => [item.reservationStatus, item.reservedDays, item.usedDays]),
    [["CONSUMED", 0, 2], ["CONSUMED", 0, 2]]);
  const [audits] = await database.execute(`SELECT new_values FROM audit_logs
    WHERE entity_type = 'LEAVE_REQUEST' AND entity_id = ? AND action_type = 'APPROVE'`, [request.id]);
  const values = typeof audits[0].new_values === "string" ? JSON.parse(audits[0].new_values) : audits[0].new_values;
  assert.equal(values.reason, "Dérogation RH validée");
  assert.equal(values.balanceOverride, true);
  assert.equal((await post(`/api/leave-requests/${request.id}/approve`, hr, {})).status, 409);
});

test("RH rejection is visible to its owner; nonbalance leave needs no allocation and approved dates cannot overlap", async () => {
  const employeeLogin = await login("employee@example.com", "employee");
  const hrLogin = await login("rh@example.com", "rhrh");
  const admin = await adminSession();
  const employee = { cookie: `portal_session=${cookieValue(employeeLogin.response, "portal_session")}`,
    csrf: employeeLogin.body.csrfToken };
  const hr = { cookie: `portal_session=${cookieValue(hrLogin.response, "portal_session")}`,
    csrf: hrLogin.body.csrfToken };
  const post = postJson;
  const typeResponse = await post("/api/admin/leave-types", { cookie: admin.cookie, csrf: admin.csrfToken }, {
    names: { fr: "Absence test", en: "Test absence", ar: "غياب تجريبي" },
    defaultDays: 5, requiresBalance: false
  });
  assert.equal(typeResponse.status, 201);
  const typeId = (await typeResponse.json()).type.id;
  const submit = (startDate, endDate) => post("/api/leave-requests", employee, { typeId, startDate, endDate });

  const rejected = (await (await submit("2028-03-01", "2028-03-02")).json()).request;
  assert.equal((await post(`/api/leave-requests/${rejected.id}/reject`, hr, { reason: "Dates incompatibles" })).status, 200);
  const rejectedOwn = (await (await fetch(`${baseUrl}/api/leave-requests/${rejected.id}`,
    { headers: { Cookie: employee.cookie } })).json()).request;
  assert.equal(rejectedOwn.status, "rejected");
  assert.equal(rejectedOwn.decisionReason, "Dates incompatibles");
  assert.equal(rejectedOwn.history.at(-1).reason, "Dates incompatibles");
  const [rejectionAudits] = await database.execute(`SELECT action_type FROM audit_logs
    WHERE entity_type = 'LEAVE_REQUEST' AND entity_id = ? ORDER BY audit_id`, [rejected.id]);
  assert.deepEqual(rejectionAudits.filter(row => row.action_type !== "READ").map(row => row.action_type), ["CREATE", "REJECT"]);
  assert.ok(rejectionAudits.some(row => row.action_type === "READ"));

  const first = (await (await submit("2028-03-10", "2028-03-12")).json()).request;
  const overlappingPendingResponse = await submit("2028-03-12", "2028-03-13");
  assert.equal(overlappingPendingResponse.status, 201, "pending requests may overlap while neither is approved");
  const overlapping = (await overlappingPendingResponse.json()).request;
  assert.equal(overlapping.status, "submitted");
  assert.equal((await post(`/api/leave-requests/${first.id}/approve`, hr, {})).status, 200);
  assert.equal((await (await fetch(`${baseUrl}/api/leave-balances`,
    { headers: { Cookie: employee.cookie } })).json()).balances.length, 0);
  const afterApproval = await submit("2028-03-12", "2028-03-14");
  assert.equal(afterApproval.status, 409, "a new submission cannot overlap already approved leave");
  assert.match((await afterApproval.json()).error, /overlap/u);
  assert.equal((await post(`/api/leave-requests/${overlapping.id}/approve`, hr, {})).status, 409,
    "an already pending overlap is still blocked when RH approves it after the first decision");
  const pending = (await (await fetch(`${baseUrl}/api/leave-requests/${overlapping.id}`,
    { headers: { Cookie: employee.cookie } })).json()).request;
  assert.equal(pending.status, "submitted");
});

test("approved personnel import is atomic and RH dossier reads are private and audited", async () => {
  const directionsCsv = `code,name,direction_type,parent_code,description
DG,Direction générale,DIRECTION_GENERALE,,
DRH,Direction des ressources humaines,DIRECTION_NORMALE,DG,
SDP,Sous-direction du personnel,SOUS_DIRECTION,DRH,
`;
  const employeesCsv = `employee_number,first_name,last_name,date_of_birth,place_of_birth,email,phone,recruitment_date,direction_code,employment_status
EMP-10000,Amine,Benali,1990-01-02,Alger,amine@example.com,,2020-03-04,SDP,ACTIVE
`;
  const input = { directionsCsv, employeesCsv, sourceLabel: "Approved fictional test export" };
  const dryRun = await importPersonnel(database, input);
  assert.deepEqual(dryRun.directions, { inserted: 3, unchanged: 0 });
  assert.deepEqual(dryRun.employees, { inserted: 1, unchanged: 0 });
  assert.equal((await database.query("SELECT COUNT(*) AS total FROM personnel_import_batches"))[0][0].total, 0);
  const imported = await importPersonnel(database, { ...input, apply: true });
  assert.equal(imported.employees.inserted, 1);
  const [importedAccounts] = await database.execute(`SELECT u.user_id FROM users u
    JOIN employees e ON e.employee_id = u.employee_id WHERE e.employee_number = 'EMP-10000'`);
  assert.equal(importedAccounts.length, 0, "personnel import creates employee records without creating logins");
  const [batches] = await database.execute("SELECT source_label, database_principal FROM personnel_import_batches WHERE import_batch_id = ?", [imported.batchId]);
  assert.equal(batches[0].source_label, input.sourceLabel);
  assert.match(batches[0].database_principal, /@/u);
  assert.deepEqual((await importPersonnel(database, input)).employees, { inserted: 0, unchanged: 1 });
  const [rows] = await database.query("SELECT employee_id FROM employees WHERE employee_number = 'EMP-10000'");
  const employeeId = rows[0].employee_id;
  assert.equal((await listPersonnel(database, { query: "Amine", page: 1 })).total, 1);
  await database.execute(`INSERT INTO career_events
    (employee_id, event_type, effective_date, decision_number, decision_date, description)
    VALUES (?, 'RECRUITMENT', '2020-03-04', 'TEST-01', '2020-03-01', 'Fictional appointment')`, [employeeId]);

  const employeeLogin = await login("employee@example.com", "employee");
  const hrLogin = await login("rh@example.com", "rhrh");
  const admin = await adminSession();
  const employeeCookie = `portal_session=${cookieValue(employeeLogin.response, "portal_session")}`;
  const hrCookie = `portal_session=${cookieValue(hrLogin.response, "portal_session")}`;
  const listUrl = `${baseUrl}/api/hr/employees?q=Amine&page=1`;
  assert.equal((await fetch(listUrl)).status, 401);
  assert.equal((await fetch(listUrl, { headers: { Cookie: employeeCookie } })).status, 403);
  assert.equal((await fetch(listUrl, { headers: { Cookie: admin.cookie } })).status, 403);
  const listed = await fetch(listUrl, { headers: { Cookie: hrCookie } });
  assert.equal(listed.status, 200);
  const list = await listed.json();
  assert.equal(list.total, 1);
  assert.equal(list.pageSize, 25);
  assert.equal(list.employees[0].employeeNumber, "EMP-10000");
  assert.equal(list.employees[0].direction.name, "Sous-direction du personnel");
  assert.equal(list.employees[0].dateOfBirth, undefined);
  assert.equal(list.employees[0].email, undefined);
  const detailUrl = `${baseUrl}/api/hr/employees/${employeeId}`;
  assert.equal((await fetch(detailUrl, { headers: { Cookie: employeeCookie } })).status, 403);
  const detail = await fetch(detailUrl, { headers: { Cookie: hrCookie } });
  assert.equal(detail.status, 200);
  const dossier = (await detail.json()).employee;
  assert.equal(dossier.email, "amine@example.com");
  assert.equal(dossier.dateOfBirth, "1990-01-02");
  assert.equal(dossier.careerEvents[0].decisionNumber, "TEST-01");
  assert.equal((await fetch(`${baseUrl}/api/hr/employees/999999`, { headers: { Cookie: hrCookie } })).status, 404);
  const [reads] = await database.execute(`SELECT entity_type FROM audit_logs WHERE action_type = 'READ'
    AND entity_type IN ('EMPLOYEE_LIST', 'EMPLOYEE') ORDER BY audit_id`);
  assert.deepEqual(reads.map(row => row.entity_type), ["EMPLOYEE_LIST", "EMPLOYEE"]);

  const conflicting = { ...input, directionsCsv: directionsCsv + "NEW,New direction,DIRECTION_NORMALE,DG,\n",
    employeesCsv: employeesCsv.replace("Amine,Benali", "Different,Benali"), apply: true };
  await assert.rejects(importPersonnel(database, conflicting), /conflicts with input row/i);
  assert.equal((await database.query("SELECT COUNT(*) AS total FROM directions WHERE source_code = 'NEW'"))[0][0].total, 0);
  assert.equal((await database.query("SELECT first_name FROM employees WHERE employee_id = ?", [employeeId]))[0][0].first_name, "Amine");
});

test("RH career decisions update the dossier atomically with authorization, version checks, and audit", async () => {
  const [demoPositions] = await database.execute("SELECT title FROM positions WHERE title = 'Poste fictif A'");
  const [demoGrades] = await database.execute("SELECT grade_name FROM grades WHERE grade_name = 'Grade fictif A'");
  assert.equal(demoPositions.length, 1);
  assert.equal(demoGrades.length, 1);
  const [direction] = await database.execute("INSERT INTO directions (name, direction_type) VALUES ('Direction RH test', 'DIRECTION_NORMALE')");
  const [position] = await database.execute("INSERT INTO positions (title) VALUES ('Poste test A')");
  const [grade] = await database.execute("INSERT INTO grades (grade_name, grade_level) VALUES ('Grade test A', 1)");
  const [laterGrade] = await database.execute("INSERT INTO grades (grade_name, grade_level) VALUES ('Grade test B', 2)");
  const [people] = await database.execute("SELECT employee_id FROM employees WHERE employee_number = 'EMP-00128'");
  const employeeId = people[0].employee_id;
  await database.execute("UPDATE employees SET recruitment_date = '2024-01-01' WHERE employee_id = ?", [employeeId]);
  const hrLogin = await login("rh@example.com", "rhrh");
  const employeeLogin = await login("employee@example.com", "employee");
  const admin = await adminSession();
  const hr = { cookie: `portal_session=${cookieValue(hrLogin.response, "portal_session")}`,
    csrfToken: hrLogin.body.csrfToken };
  const employeeCookie = `portal_session=${cookieValue(employeeLogin.response, "portal_session")}`;
  const optionsUrl = `${baseUrl}/api/hr/careers/options`;
  assert.equal((await fetch(optionsUrl)).status, 401);
  assert.equal((await fetch(optionsUrl, { headers: { Cookie: employeeCookie } })).status, 403);
  assert.equal((await fetch(optionsUrl, { headers: { Cookie: admin.cookie } })).status, 403);
  const optionsResponse = await fetch(optionsUrl, { headers: { Cookie: hr.cookie } });
  assert.equal(optionsResponse.status, 200);
  const options = await optionsResponse.json();
  assert.ok(options.directions.some(item => item.id === direction.insertId));
  assert.ok(options.positions.some(item => item.id === position.insertId));
  assert.ok(options.grades.some(item => item.id === grade.insertId));

  const url = `${baseUrl}/api/hr/employees/${employeeId}/career-events`;
  const appointment = { type: "APPOINTMENT", effectiveDate: "2025-01-10", decisionNumber: "DEC-TEST-100",
    decisionDate: "2025-01-09", description: "Décision fictive test\nVisa RH", directionId: direction.insertId,
    positionId: position.insertId, gradeId: grade.insertId, expectedVersion: 0 };
  const post = (details, cookie = hr.cookie, token = hr.csrfToken, requestOrigin = origin()) => fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: requestOrigin,
      "X-CSRF-Token": token, Cookie: cookie }, body: JSON.stringify(details)
  });
  assert.equal((await post(appointment, employeeCookie)).status, 403);
  assert.equal((await post(appointment, admin.cookie, admin.csrfToken)).status, 403);
  assert.equal((await post(appointment, hr.cookie, "wrong-token")).status, 403);
  assert.equal((await post(appointment, hr.cookie, hr.csrfToken, "http://evil.invalid")).status, 403);
  assert.equal((await post({ ...appointment, effectiveDate: "2023-01-10" })).status, 400);
  assert.equal((await post({ ...appointment, positionId: 999999 })).status, 400);
  assert.equal((await post({ ...appointment, decisionNumber: "" })).status, 400);
  assert.equal((await database.execute("SELECT COUNT(*) AS total FROM career_events WHERE employee_id = ?", [employeeId]))[0][0].total, 0);

  const created = await post(appointment);
  assert.equal(created.status, 201);
  const first = (await created.json()).employee;
  assert.equal(first.position.id, position.insertId);
  assert.equal(first.grade.id, grade.insertId);
  assert.equal(first.direction.id, direction.insertId);
  assert.equal(first.careerEvents.length, 1);
  assert.equal(first.careerEvents[0].decisionNumber, "DEC-TEST-100");
  assert.equal(first.careerEvents[0].description, "Décision fictive test\nVisa RH");
  assert.equal(first.careerEvents[0].recordedBy, "Agent RH");
  assert.equal(first.careerVersion, first.careerEvents[0].id);
  assert.equal((await post({ ...appointment, type: "PROMOTION", gradeId: laterGrade.insertId,
    decisionNumber: "DEC-TEST-101", effectiveDate: "2025-02-01" })).status, 409);
  const promotion = { ...appointment, type: "PROMOTION", decisionNumber: "DEC-TEST-101",
    decisionDate: "2025-01-31", effectiveDate: "2025-02-01", gradeId: laterGrade.insertId,
    expectedVersion: first.careerVersion };
  assert.equal((await post({ ...promotion, effectiveDate: "2099-01-01" })).status, 400);
  assert.equal((await post({ ...promotion, positionId: null })).status, 400);
  assert.equal((await post({ ...promotion, effectiveDate: "2024-01-01" })).status, 409);
  const secondResponse = await post(promotion);
  assert.equal(secondResponse.status, 201);
  const second = (await secondResponse.json()).employee;
  assert.equal(second.grade.id, laterGrade.insertId);
  assert.equal(second.careerEvents.length, 2);
  assert.equal(second.careerEvents[1].previousGrade, "Grade test A");
  assert.equal(second.careerEvents[1].newGrade, "Grade test B");
  assert.equal((await post({ ...promotion, expectedVersion: second.careerVersion })).status, 409);
  const [audit] = await database.execute(`SELECT action_type, entity_type, user_id FROM audit_logs
    WHERE entity_type IN ('CAREER_EVENT', 'EMPLOYEE_CAREER') ORDER BY audit_id`);
  assert.deepEqual(audit.map(row => [row.action_type, row.entity_type]),
    [["CREATE", "CAREER_EVENT"], ["UPDATE", "EMPLOYEE_CAREER"], ["CREATE", "CAREER_EVENT"], ["UPDATE", "EMPLOYEE_CAREER"]]);
  const [hrRows] = await database.execute("SELECT user_id FROM users WHERE username = 'rh@example.com'");
  assert.ok(audit.every(row => row.user_id === hrRows[0].user_id));

  await database.query(`CREATE TRIGGER reject_career_audit BEFORE INSERT ON audit_logs FOR EACH ROW
    BEGIN
      IF NEW.entity_type = 'CAREER_EVENT' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test audit failure';
      END IF;
    END`);
  const [otherDirection] = await database.execute("INSERT INTO directions (name, direction_type) VALUES ('Direction RH test B', 'DIRECTION_NORMALE')");
  const failedDecision = { ...promotion, type: "TRANSFER", directionId: otherDirection.insertId,
    decisionNumber: "DEC-TEST-102", effectiveDate: "2025-03-01", decisionDate: "2025-02-28",
    expectedVersion: second.careerVersion };
  assert.equal((await post(failedDecision)).status, 500);
  const [afterFailure] = await database.execute(`SELECT direction_id, grade_id FROM employees WHERE employee_id = ?`, [employeeId]);
  assert.equal(afterFailure[0].direction_id, direction.insertId);
  assert.equal(afterFailure[0].grade_id, laterGrade.insertId);
  assert.equal((await database.execute("SELECT COUNT(*) AS total FROM career_events WHERE employee_id = ?", [employeeId]))[0][0].total, 2);
});

test("unexpected and unavailable failures return safe correlated API and browser responses", async t => {
  const session = await login("rh@example.com", "rhrh");
  const cookie = cookieHeader(...pairsFrom(session.response));
  const execute = database.execute.bind(database);
  let injected;
  t.mock.method(database, "execute", async (...args) => {
    if (injected && requestId()) throw injected;
    return execute(...args);
  });
  for (const [status, code, internalCode] of [[500, "UNEXPECTED_ERROR", "ER_BAD_FIELD_ERROR"],
    [503, "SERVICE_UNAVAILABLE", "ECONNREFUSED"]]) {
    injected = Object.assign(new Error("synthetic private SELECT personnel"), { code: internalCode, sql: "synthetic private SQL" });
    const api = await fetch(`${baseUrl}/api/document-types`, { headers: { Cookie: cookie, Accept: "text/html" } });
    assert.equal(api.status, status);
    assert.match(api.headers.get("content-type"), /application\/json/u);
    const payload = await api.json();
    assert.equal(payload.code, code);
    assert.equal(payload.requestId, api.headers.get("x-request-id"));
    assert.match(payload.requestId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u);
    assert.doesNotMatch(JSON.stringify(payload), /synthetic|SELECT|personnel|ER_BAD_FIELD_ERROR|ECONNREFUSED/u);
    if (status === 503) assert.equal(api.headers.get("retry-after"), "1");
    const browser = await fetch(`${baseUrl}/hr`, { headers: { Cookie: cookie, Accept: "text/html", "Accept-Language": "fr" } });
    assert.equal(browser.status, status);
    assert.match(browser.headers.get("content-type"), /text\/html/u);
    const html = await browser.text();
    assert.match(html, /lang="fr"/u); assert.match(html, /href="\/"/u);
    assert.ok(html.includes(browser.headers.get("x-request-id")));
    assert.doesNotMatch(html, /synthetic|SELECT|personnel|ER_BAD_FIELD_ERROR|ECONNREFUSED/u);
    const head = await fetch(`${baseUrl}/hr`, { method: "HEAD", headers: { Cookie: cookie, Accept: "text/html" } });
    assert.equal(head.status, status); assert.equal(await head.text(), "");
  }
  injected = null;
  const missing = await fetch(`${baseUrl}/api/synthetic-missing`, { headers: { Accept: "text/html" } });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "NOT_FOUND");
  const errors = authEvents.filter(event => event.event === "request_failed");
  assert.ok(errors.some(event => event.code === "INTERNAL_ERROR") && errors.some(event => event.code === "SERVICE_BUSY"));
  assert.doesNotMatch(JSON.stringify(errors), /synthetic private|SELECT|ER_BAD_FIELD_ERROR|ECONNREFUSED/u);
});

test("static serving blocks traversal and sets browser security headers", async () => {
  const home = await fetch(`${baseUrl}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.equal(home.headers.get("x-frame-options"), "DENY");

  const unauthenticatedRolePage = await fetch(`${baseUrl}/employee`, { redirect: "manual" });
  assert.equal(unauthenticatedRolePage.status, 302);

  const authApi = await fetch(`${baseUrl}/src/features/auth/api.js`);
  assert.equal(authApi.status, 200);
  assert.match(await authApi.text(), /X-CSRF-Token/);

  const traversal = await fetch(`${baseUrl}/assets/%2e%2e/README.md`);
  assert.equal(traversal.status, 404);
  assert.doesNotMatch(await traversal.text(), /Later Node\.js integration/);
  assert.equal((await fetch(`${baseUrl}/server/server.mjs`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/server/features/auth.mjs`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/database/reference/BDD.sql`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/tests/server.test.mjs`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/README.md`)).status, 404);

  assert.equal(await requestWithHost(`attacker.example:${new URL(baseUrl).port}`), 421);
});

test("the page serves every linked stylesheet and browser module", async () => {
  const home = await fetch(`${baseUrl}/`);
  const html = await home.text();
  const entry = html.match(/<script[^>]+src="([^"]+)"/u)?.[1];
  assert.ok(entry, "HTML must load a browser entry module");
  const stylesheetPaths = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/gu)].map(match => match[1]);
  assert.ok(stylesheetPaths.length > 0, "HTML must load a stylesheet");

  for (const path of stylesheetPaths) {
    const response = await fetch(new URL(path, baseUrl));
    assert.equal(response.status, 200, `Stylesheet is unavailable: ${path}`);
    assert.match(response.headers.get("content-type"), /text\/css/u);
  }

  const visited = new Set();
  async function checkModule(path) {
    const url = new URL(path, baseUrl);
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const response = await fetch(url);
    assert.equal(response.status, 200, `Browser module is unavailable: ${url.pathname}`);
    assert.match(response.headers.get("content-type"), /text\/javascript/u);
    const source = await response.text();
    for (const match of source.matchAll(/\bfrom\s+["'](\.[^"']+)["']/gu)) {
      await checkModule(new URL(match[1], url));
    }
  }
  await checkModule(entry);
});

test("production startup refuses demo seed credentials", async () => {
  await assert.rejects(createPortalServer({ environment: "production" }), /Demo accounts cannot be enabled in production/);
  await assert.rejects(createPortalServer({ environment: "development", host: "0.0.0.0" }), /loopback bind address/);
});

test("login throttles repeated failures from the same client", async () => {
  let response;
  for (let attempt = 0; attempt < 9; attempt += 1) {
    const csrf = await anonymousCsrf();
    response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin(), "X-CSRF-Token": csrf.csrfToken, Cookie: `portal_csrf=${csrf.csrfCookie}` },
      body: JSON.stringify({ username: "missing@example.com", password: "wrong" })
    });
  }
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("retry-after")) > 0);
});

test("authentication events are structured and omit passwords, tokens, and cookies", () => {
  assert.ok(authEvents.some(event => event.event === "login_success" && event.role === "admin"));
  assert.ok(authEvents.some(event => event.event === "login_invalid_credentials"));
  assert.ok(authEvents.some(event => event.event === "login_throttled"));
  assert.ok(authEvents.some(event => event.event === "logout" && event.role === "employee"));
  for (const event of authEvents) {
    assert.equal(typeof event.timestamp, "string");
    assert.equal(typeof event.remoteAddress, "string");
    assert.ok(!Object.keys(event).some(key => /password|token|cookie/i.test(key)));
  }
});

test("another valid login cannot reset a targeted account's throttle, including after restart", async () => {
  for (let attempt = 0; attempt < 7; attempt++) {
    const result = await login("missing@example.com", "wrong");
    assert.equal(result.response.status, 401);
  }
  assert.equal((await login("admin", "admin")).response.status, 200);
  assert.equal((await login("missing@example.com", "wrong")).response.status, 401);
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  server = await createPortalServer({ database, seedDemo: false, paperConverter, logger() {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await login("missing@example.com", "wrong")).response.status, 429);
  assert.equal((await login("employee@example.com", "employee")).response.status, 200);
});

test("database-equivalent username spellings share the same account throttle", async () => {
  const spellings = ["admin", "ádmin", "àdmin", "âdmin", "ädmin", "admiń", "admiñ", "ādmīn"];
  const [[target]] = await database.execute("SELECT user_id FROM users WHERE username = ?", ["admin"]);
  for (const username of spellings) {
    const [[matched]] = await database.execute("SELECT user_id FROM users WHERE username = ?", [username]);
    assert.equal(matched?.user_id, target.user_id, "Fixture must resolve to the same database account");
    assert.equal((await login(username, "incorrect")).response.status, 401);
  }
  assert.equal((await login("rh@example.com", "rhrh")).response.status, 200);
  assert.equal((await login("ADMIN", "admin")).response.status, 429);
});

test("saved form references, own employee profile and minimized history survive server restart", async () => {
  const hrLogin = await login("rh@example.com", "rhrh");
  const employeeLogin = await login("employee@example.com", "employee");
  const hrCookie = `portal_session=${cookieValue(hrLogin.response, "portal_session")}`;
  const employeeCookie = `portal_session=${cookieValue(employeeLogin.response, "portal_session")}`;
  const get = (path, cookie) => fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie } });
  const profileResponse = await get("/api/employee/profile", employeeCookie);
  assert.equal(profileResponse.status, 200);
  const profile = (await profileResponse.json()).profile;
  assert.deepEqual(Object.keys(profile).sort(), ["direction", "name", "number"]);
  assert.equal(profile.number, employeeLogin.body.user.employeeNumber);
  assert.notEqual(profile.name, "Samira");
  assert.equal((await get("/api/employee/profile?employeeId=1", employeeCookie)).status, 400);
  assert.equal((await get("/api/employee/profile", hrCookie)).status, 403);
  const references = await get("/api/hr/form-references", hrCookie);
  assert.equal(references.status, 200);
  const catalog = (await references.json()).catalog;
  assert.equal(catalog.geography.wilayas.length, 69);
  const [[communes]] = await database.query("SELECT COUNT(*) AS n FROM form_reference_communes");
  assert.equal(communes.n, 1541);
  assert.equal((await get("/api/hr/form-references", employeeCookie)).status, 403);
  const admin = await adminSession();
  await get("/api/document-requests", employeeCookie);
  await get("/api/leave-requests", employeeCookie);
  await get("/api/admin/users", admin.cookie);
  const [readAudits] = await database.query(`SELECT DISTINCT entity_type FROM audit_logs WHERE action_type = 'READ'`);
  for (const entity of ["EMPLOYEE_PROFILE", "FORM_REFERENCE_CATALOG", "DOCUMENT_REQUEST_LIST", "LEAVE_REQUEST_LIST", "USER_LIST"]) {
    assert.ok(readAudits.some(row => row.entity_type === entity));
  }
  const feed = await get("/api/activity", hrCookie);
  assert.equal(feed.status, 200);
  const history = (await feed.json()).activity;
  assert.ok(history.length > 0);
  for (const item of history) {
    assert.deepEqual(Object.keys(item).sort(), ["action", "actor", "actorId", "entityId", "entityType", "outcome", "timestamp"]);
    assert.ok(!["USER_LIST", "ACCOUNT_APPLICATION", "ACCOUNT_APPLICATION_LIST", "USER"].includes(item.entityType));
  }
  assert.equal((await get("/api/activity", employeeCookie)).status, 403);
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await database.end();
  database = await openDatabase({ host: process.env.TEST_DB_HOST || "localhost", port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD, database: schemaName, timezone: "Z", connectionLimit: 5 });
  server = await createPortalServer({ database, seedDemo: false, paperConverter, logger() {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual((await (await get("/api/employee/profile", employeeCookie)).json()).profile, profile);
  assert.deepEqual((await (await get("/api/hr/form-references", hrCookie)).json()).catalog, catalog);
  assert.equal((await get("/api/activity", hrCookie)).status, 200);
});
