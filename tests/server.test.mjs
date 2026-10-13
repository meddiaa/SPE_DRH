import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { afterEach, beforeEach, test } from "node:test";
import { createPortalServer } from "../server/server.mjs";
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

async function registrationRequest(fields, { csrfToken: suppliedToken, csrfCookie: suppliedCookie, origin: requestOrigin = origin() } = {}) {
  const csrf = suppliedToken ? { csrfToken: suppliedToken, csrfCookie: suppliedCookie } : await anonymousCsrf();
  return fetch(`${baseUrl}/api/registration-requests`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: requestOrigin,
      "X-CSRF-Token": csrf.csrfToken,
      Cookie: `portal_csrf=${csrf.csrfCookie}`
    },
    body: JSON.stringify(fields)
  });
}

async function adminSession() {
  const { response, body } = await login("admin", "admin");
  assert.equal(response.status, 200);
  return {
    cookie: cookieHeader(`portal_session=${cookieValue(response, "portal_session")}`, `portal_csrf=${cookieValue(response, "portal_csrf")}`),
    csrfToken: body.csrfToken
  };
}

const applicant = (overrides = {}) => ({
  employeeNumber: "EMP-00888",
  firstName: "Nadia",
  lastName: "Test",
  dateOfBirth: "1994-03-12",
  email: "nadia.test@example.com",
  phone: "+213555123456",
  password: "a-long-demo-password-2026",
  ...overrides
});

async function adminRegistrationAction(path, action, { cookie, csrfToken }, token = csrfToken, verification = action.endsWith("/approve") ? { verifiedAgainstHrRecord: true, roleId: "employee" } : { reason: "Dossier RH incomplet" }) {
  return fetch(`${baseUrl}${path}/${action}`, {
    method: "POST",
    headers: { Origin: origin(), "X-CSRF-Token": token, Cookie: cookie, ...(verification ? { "Content-Type": "application/json" } : {}) },
    ...(verification ? { body: JSON.stringify(verification) } : {})
  });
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
    templateKey: null, templateReviewRequired: false, requestFields: [], balanceGroup: type.id });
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
  assert.deepEqual(retainedTypes.find(item => item.id === type.id), { ...type, active: false });
  assert.equal(retainedTypes.filter(item => item.templateKey).length, 9);
  assert.ok(authEvents.some(event => event.event === "leave_type_retired" && event.typeId === type.id));
  assert.ok(!authEvents.some(event => JSON.stringify(event).includes(entry.names.fr)));
});

test("approval requires one of the three fixed roles", async () => {
  const admin = await adminSession();
  const pending = await registrationRequest(applicant({ employeeNumber: "EMP-00997", email: "limited.rh@example.com" }));
  const { requestId } = await pending.json();
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true })).status, 400);
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true, roleId: "unknown" })).status, 400);
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true, roleId: "role-previously-created" })).status, 400);
  const approved = await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true, roleId: "hr" });
  assert.equal(approved.status, 200);
  const { response, body } = await login("limited.rh@example.com", "a-long-demo-password-2026");
  assert.equal(response.status, 200);
  assert.equal(body.user.role, "hr");
  assert.equal(body.user.roleId, "hr");
  assert.ok(body.user.permissions.includes("requests.view"));
  const cookie = `portal_session=${cookieValue(response, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/hr`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/rh`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/admin`, { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: cookie } })).status, 403);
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
    assert.equal(body.user.permissions.includes("payroll.view"), role === "hr");
    assert.equal(body.user.displayName, role === "admin" ? "Administrator" : role === "hr" ? "Agent RH" : "Samira Benali");
    assert.equal(typeof body.csrfToken, "string");

    const sessionCookie = cookieValue(response, "portal_session");
    const csrfCookie = cookieValue(response, "portal_csrf");
    assert.ok(sessionCookie);
    assert.ok(csrfCookie);
    assert.ok(response.headers.getSetCookie().some(value => value.includes("HttpOnly") && value.startsWith("portal_session=")));
    assert.ok(response.headers.getSetCookie().some(value => value.includes("SameSite=Strict") && value.startsWith("portal_session=")));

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

test("registration requests stay pending until an admin approves, then create employee login", async () => {
  const submitted = await registrationRequest(applicant());
  assert.equal(submitted.status, 202);
  const receipt = await submitted.json();
  assert.equal(receipt.status, "pending");
  assert.match(receipt.requestId, /^[A-Za-z0-9_-]{32}$/);

  const beforeApproval = await login("nadia.test@example.com", "a-long-demo-password-2026");
  assert.equal(beforeApproval.response.status, 403);
  assert.deepEqual(await beforeApproval.response.json(), { error: "account_pending" });
  assert.equal(cookieValue(beforeApproval.response, "portal_session"), undefined);
  const wrongPendingPassword = await login("nadia.test@example.com", "wrong-password");
  assert.equal(wrongPendingPassword.response.status, 401);
  assert.deepEqual(await wrongPendingPassword.response.json(), { error: "Invalid username or password" });

  const admin = await adminSession();
  const listResponse = await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: admin.cookie } });
  assert.equal(listResponse.status, 200);
  const list = await listResponse.json();
  const pending = list.requests.find(request => request.requestId === receipt.requestId);
  assert.deepEqual(pending, {
    requestId: receipt.requestId,
    status: "pending",
    submittedAt: pending.submittedAt,
    employeeNumber: "EMP-00888",
    firstName: "Nadia",
    lastName: "Test",
    dateOfBirth: "1994-03-12",
    email: "nadia.test@example.com",
    phone: "+213555123456",
    roleId: null
  });
  assert.doesNotMatch(JSON.stringify(list), /password|hash|a-long-demo-password-2026/i);

  const rejectedWithoutCsrf = await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/approve`, admin, "invalid");
  assert.equal(rejectedWithoutCsrf.status, 403);
  const rejectedWithoutVerification = await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/approve`, admin, admin.csrfToken, null);
  assert.equal(rejectedWithoutVerification.status, 400);
  const approved = await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/approve`, admin);
  assert.equal(approved.status, 200);
  assert.deepEqual(await approved.json(), { requestId: receipt.requestId, status: "approved" });
  assert.ok(authEvents.some(event => event.event === "registration_request_approved" && event.requestId === receipt.requestId && event.actorId === "admin"));

  const acceptedLogin = await login("nadia.test@example.com", "a-long-demo-password-2026");
  assert.equal(acceptedLogin.response.status, 200);
  assert.equal(acceptedLogin.body.user.role, "employee");
  assert.equal(acceptedLogin.body.user.username, "nadia.test@example.com");
  assert.equal(acceptedLogin.body.user.employeeNumber, "EMP-00888");
});

test("admin registration queue and decisions are restricted to administrators", async () => {
  const anonymous = await fetch(`${baseUrl}/api/admin/registration-requests`);
  assert.equal(anonymous.status, 401);

  for (const credentials of [["rh@example.com", "rhrh"], ["employee@example.com", "employee"]]) {
    const { response } = await login(...credentials);
    const cookie = cookieHeader(`portal_session=${cookieValue(response, "portal_session")}`);
    const deniedList = await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: cookie } });
    assert.equal(deniedList.status, 403);
    const deniedAction = await fetch(`${baseUrl}/api/admin/registration-requests/not-a-real-id/approve`, {
      method: "POST", headers: { Origin: origin(), Cookie: cookie }
    });
    assert.equal(deniedAction.status, 403);
  }
});

test("duplicate registrations return a generic receipt and only one account can be approved", async () => {
  const [first, second] = await Promise.all([
    registrationRequest(applicant({ employeeNumber: "EMP-00889", email: "duplicate@example.com" })),
    registrationRequest(applicant({ employeeNumber: "EMP-00889", email: "duplicate@example.com" }))
  ]);
  assert.equal(first.status, 202);
  assert.equal(second.status, 202);
  const firstReceipt = await first.json();
  const secondReceipt = await second.json();
  assert.equal(typeof firstReceipt.requestId, "string");
  assert.equal(typeof secondReceipt.requestId, "string");
  assert.equal(secondReceipt.status, "pending");
  assert.notEqual(secondReceipt.requestId, firstReceipt.requestId);

  const admin = await adminSession();
  const list = await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: admin.cookie } });
  assert.equal(list.status, 200);
  assert.equal((await list.json()).requests.filter(request => request.employeeNumber === "EMP-00889").length, 1);

  const existingEmployee = await registrationRequest(applicant({ employeeNumber: "EMP-00128", email: "another.sam@example.com" }));
  assert.equal(existingEmployee.status, 202);
  const refreshed = await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: admin.cookie } });
  assert.equal((await refreshed.json()).requests.some(request => request.email === "another.sam@example.com"), false);
});

test("an administrator can reject a request without creating a login", async () => {
  const submitted = await registrationRequest(applicant({ employeeNumber: "EMP-00890", email: "rejected@example.com" }));
  const receipt = await submitted.json();
  const admin = await adminSession();
  const path = "/api/admin/registration-requests";
  assert.equal((await adminRegistrationAction(path, `${receipt.requestId}/reject`, admin, "wrong")).status, 403);
  assert.equal((await adminRegistrationAction(path, `${receipt.requestId}/reject`, admin, admin.csrfToken, null)).status, 400);
  assert.equal((await adminRegistrationAction(path, `${receipt.requestId}/reject`, admin, admin.csrfToken, { reason: "Non" })).status, 400);
  assert.equal((await adminRegistrationAction(path, `${receipt.requestId}/reject`, admin, admin.csrfToken, { reason: "<script>alert(1)</script>" })).status, 400);
  assert.equal((await adminRegistrationAction(path, `${receipt.requestId}/reject`, admin, admin.csrfToken, { reason: "x".repeat(501) })).status, 400);
  const rejected = await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/reject`, admin);
  assert.equal(rejected.status, 200);
  assert.deepEqual(await rejected.json(), { requestId: receipt.requestId, status: "rejected" });
  const list = await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: admin.cookie } });
  assert.equal((await list.json()).requests.find(item => item.requestId === receipt.requestId).rejectionReason, "Dossier RH incomplet");

  const rejectedLogin = await login("rejected@example.com", "a-long-demo-password-2026");
  assert.equal(rejectedLogin.response.status, 403);
  assert.deepEqual(await rejectedLogin.response.json(), { error: "account_rejected", reason: "Dossier RH incomplet" });
  assert.equal(cookieValue(rejectedLogin.response, "portal_session"), undefined);
  const wrongPassword = await login("rejected@example.com", "wrong-password");
  assert.equal(wrongPassword.response.status, 401);
  assert.deepEqual(await wrongPassword.response.json(), { error: "Invalid username or password" });
  assert.ok(!authEvents.some(event => JSON.stringify(event).includes("Dossier RH incomplet")));

  const reapplied = await registrationRequest(applicant({ employeeNumber: "EMP-00890", email: "rejected@example.com", password: "another-long-password-2026" }));
  assert.equal(reapplied.status, 202);
  const oldPassword = await login("rejected@example.com", "a-long-demo-password-2026");
  assert.equal(oldPassword.response.status, 401);
  const awaitingReview = await login("rejected@example.com", "another-long-password-2026");
  assert.equal(awaitingReview.response.status, 403);
  assert.deepEqual(await awaitingReview.response.json(), { error: "account_pending" });
  const newReceipt = await reapplied.json();
  assert.equal((await adminRegistrationAction(path, `${newReceipt.requestId}/approve`, admin)).status, 409);
  await database.execute(`INSERT INTO employees
    (employee_number, first_name, last_name, date_of_birth, email)
    VALUES ('EMP-00890', 'Nadia', 'Test', '1994-03-12', 'rejected@example.com')`);
  assert.equal((await adminRegistrationAction(path, `${newReceipt.requestId}/approve`, admin)).status, 200);
  assert.equal((await login("rejected@example.com", "another-long-password-2026")).response.status, 200);
});

test("registration enforces same-origin, CSRF, strong password, and request rate limits", async () => {
  const csrf = await anonymousCsrf();
  const invalidCsrf = await registrationRequest(applicant({ email: "csrf@example.com" }), { ...csrf, csrfToken: "invalid" });
  assert.equal(invalidCsrf.status, 403);
  const crossOrigin = await registrationRequest(applicant({ email: "origin@example.com" }), { ...csrf, origin: "https://attacker.example" });
  assert.equal(crossOrigin.status, 403);
  const weakPassword = await registrationRequest(applicant({ email: "weak@example.com", password: "short" }));
  assert.equal(weakPassword.status, 400);
  const invalidDate = await registrationRequest(applicant({ email: "date@example.com", dateOfBirth: "2026-02-30" }));
  assert.equal(invalidDate.status, 400);
  const futureDate = await registrationRequest(applicant({ email: "future@example.com", dateOfBirth: "2999-01-01" }));
  assert.equal(futureDate.status, 400);

  let limitedResponse;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    limitedResponse = await registrationRequest({ invalid: true });
    if (limitedResponse.status === 429) break;
  }
  assert.equal(limitedResponse.status, 429);
  assert.ok(Number(limitedResponse.headers.get("retry-after")) > 0);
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
  assert.equal(issued.status, 200);
  assert.equal((await issued.json()).request.status, "issued");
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

  const application = await registrationRequest(applicant());
  assert.equal(application.status, 202);
  const receipt = await application.json();
  const admin = await adminSession();
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/approve`, admin)).status, 200);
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
  const otherLogin = await login("nadia.test@example.com", "a-long-demo-password-2026");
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
  assert.equal((await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: admin.cookie } })).status, 200);
  const restoredTypes = await fetch(`${baseUrl}/api/document-types`, { headers: { Cookie: employee.cookie } });
  assert.ok((await restoredTypes.json()).types.some(type => type.id === persistedTypeId));
  const restoredLeaves = await fetch(`${baseUrl}/api/leave-types`, { headers: { Cookie: employee.cookie } });
  assert.ok((await restoredLeaves.json()).types.some(type => type.id === persistedLeaveId));
  assert.equal((await login("nadia.test@example.com", "a-long-demo-password-2026")).response.status, 200);
  const [workflow] = await database.execute("SELECT action FROM workflow_actions WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ? ORDER BY workflow_action_id", [created.id]);
  assert.deepEqual(workflow.map(row => row.action), ["SUBMITTED", "IN_REVIEW", "APPROVED", "ISSUED"]);
  const [audits] = await database.execute("SELECT action_type FROM audit_logs WHERE entity_type = 'DOCUMENT_REQUEST' AND entity_id = ?", [created.id]);
  assert.deepEqual(audits.filter(row => row.action_type !== "READ").map(row => row.action_type), ["CREATE", "UPDATE", "APPROVE", "GENERATE_DOCUMENT"]);
  assert.ok(audits.some(row => row.action_type === "READ"));
  const [downloadAudit] = await database.execute("SELECT COUNT(*) AS total FROM audit_logs WHERE entity_type = 'DOCUMENT'");
  assert.ok(downloadAudit[0].total >= 2);
});

test("Word conversion failure returns 503 and leaves issuance rows and workflow unchanged", async () => {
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
  assert.equal(issued.status, 503);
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

test("approval cannot attach an account to a different employee record", async () => {
  const submitted = await registrationRequest(applicant({ firstName: "Another", email: "nadia.test@example.com" }));
  assert.equal(submitted.status, 202);
  const receipt = await submitted.json();
  const admin = await adminSession();
  const decision = await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/approve`, admin);
  assert.equal(decision.status, 409);
  assert.equal((await decision.json()).error, "employee_record_mismatch");
  const [accounts] = await database.execute("SELECT user_id FROM users WHERE username = 'nadia.test@example.com'");
  assert.equal(accounts.length, 0);
  const [applications] = await database.execute("SELECT status FROM account_applications WHERE request_id = ?", [receipt.requestId]);
  assert.equal(applications[0].status, "PENDING");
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
  const post = (path, who, body) => fetch(`${baseUrl}${path}`, { method: "POST", headers: {
    Origin: origin(), Cookie: who.cookie, "X-CSRF-Token": who.csrf, "Content-Type": "application/json"
  }, body: JSON.stringify(body) });
  const typeCreated = await post("/api/admin/leave-types", { cookie: admin.cookie, csrf: admin.csrfToken }, {
    names: { fr: "Congé annuel test", en: "Annual leave test", ar: "عطلة سنوية تجريبية" },
    defaultDays: 30, requiresBalance: true
  });
  assert.equal(typeCreated.status, 201);
  const typeId = (await typeCreated.json()).type.id;
  const submitted = await post("/api/leave-requests", employee, { typeId,
    startDate: "2027-01-02", endDate: "2027-01-06", reason: "Congé planifié" });
  assert.equal(submitted.status, 201);
  const created = (await submitted.json()).request;
  assert.equal(created.days, 5);
  assert.equal(created.status, "submitted");
  assert.equal((await post(`/api/leave-requests/${created.id}/approve`, employee, {})).status, 403);
  assert.equal((await post(`/api/leave-requests/${created.id}/approve`, hr, {})).status, 409);
  const allocated = await post("/api/hr/leave-balances", hr, { employeeNumber: "EMP-00128",
    typeId, year: 2027, allocatedDays: 8, reason: "Solde RH validé" });
  assert.equal(allocated.status, 200);
  assert.equal((await post(`/api/leave-requests/${created.id}/approve`, hr, {})).status, 200);
  const own = await fetch(`${baseUrl}/api/leave-requests/${created.id}`, { headers: { Cookie: employee.cookie } });
  assert.equal(own.status, 200);
  const leave = (await own.json()).request;
  assert.equal(leave.status, "approved");
  assert.deepEqual(leave.history.map(item => item.action), ["SUBMITTED", "APPROVED"]);
  const balance = await fetch(`${baseUrl}/api/leave-balances`, { headers: { Cookie: employee.cookie } });
  assert.equal(balance.status, 200);
  assert.deepEqual((await balance.json()).balances.find(item => item.typeId === typeId && item.year === 2027),
    { typeId, year: 2027, allocatedDays: 8, usedDays: 5, availableDays: 3 });

  const application = await registrationRequest(applicant());
  const receipt = await application.json();
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/approve`, admin)).status, 200);
  const otherLogin = await login("nadia.test@example.com", "a-long-demo-password-2026");
  const otherCookie = `portal_session=${cookieValue(otherLogin.response, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/leave-requests/${created.id}`, { headers: { Cookie: otherCookie } })).status, 404);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/leave-requests`, { headers: { Cookie: otherCookie } })).json()).requests, []);

  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  server = await createPortalServer({ environment: "development", database, seedDemo: false, paperConverter, logger: () => {} });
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
  const post = (path, who, body) => fetch(`${baseUrl}${path}`, { method: "POST", headers: {
    Origin: origin(), Cookie: who.cookie, "X-CSRF-Token": who.csrf, "Content-Type": "application/json"
  }, body: JSON.stringify(body) });
  const catalog = await post("/api/admin/leave-types", { cookie: admin.cookie, csrf: admin.csrfToken }, {
    names: { fr: "Congé annuel test", en: "Annual leave test", ar: "عطلة سنوية تجريبية" }, defaultDays: 30
  });
  const typeId = (await catalog.json()).type.id;
  const submitted = await post("/api/leave-requests", employee, { typeId,
    startDate: "2027-12-30", endDate: "2028-01-02", reason: "Fin d'année" });
  assert.equal(submitted.status, 201);
  const request = (await submitted.json()).request;
  assert.equal(request.days, 4);
  assert.deepEqual(request.charges.map(item => [item.year, item.days]), [[2027, 2], [2028, 2]]);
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
  const post = (path, actor, body) => fetch(`${baseUrl}${path}`, { method: "POST", headers: {
    Origin: origin(), Cookie: actor.cookie, "X-CSRF-Token": actor.csrf, "Content-Type": "application/json"
  }, body: JSON.stringify(body) });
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
  assert.equal((await post(`/api/leave-requests/${first.id}/approve`, hr, {})).status, 200);
  assert.equal((await (await fetch(`${baseUrl}/api/leave-balances`,
    { headers: { Cookie: employee.cookie } })).json()).balances.length, 0);
  const overlapping = (await (await submit("2028-03-12", "2028-03-13")).json()).request;
  assert.equal((await post(`/api/leave-requests/${overlapping.id}/approve`, hr, {})).status, 409);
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
    assert.deepEqual(Object.keys(item).sort(), ["action", "actor", "entityId", "entityType", "timestamp"]);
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
