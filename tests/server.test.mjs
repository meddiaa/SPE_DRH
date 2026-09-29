import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { afterEach, beforeEach, test } from "node:test";
import { createPortalServer } from "../server/server.mjs";

let server;
let baseUrl;
const authEvents = [];

beforeEach(async () => {
  server = await createPortalServer({ environment: "development", logger: value => authEvents.push(JSON.parse(value)) });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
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
  assert.ok((await initial.json()).types.some(type => type.id === "workCertificate"));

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
  assert.deepEqual((await initial.json()).types, []);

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
  assert.deepEqual(type, { id: type.id, ...entry, active: true });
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
  assert.deepEqual((await retained.json()).types, [{ ...type, active: false }]);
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
  assert.equal((await fetch(`${baseUrl}/rh`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/admin`, { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: cookie } })).status, 403);
});

test("demo accounts authenticate into server assigned roles and role routes enforce access", async () => {
  const credentials = [
    ["admin", "admin", "admin", "/admin", "/rh"],
    ["rh@example.com", "rhrh", "hr", "/rh", "/employee"],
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
