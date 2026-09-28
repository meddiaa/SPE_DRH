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

async function adminRegistrationAction(path, action, { cookie, csrfToken }, token = csrfToken, verification = action.endsWith("/approve") ? { verifiedAgainstHrRecord: true, roleId: "employee" } : null) {
  return fetch(`${baseUrl}${path}/${action}`, {
    method: "POST",
    headers: { Origin: origin(), "X-CSRF-Token": token, Cookie: cookie, ...(verification ? { "Content-Type": "application/json" } : {}) },
    ...(verification ? { body: JSON.stringify(verification) } : {})
  });
}

async function adminJson(path, method, body, session) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { Origin: origin(), Cookie: session.cookie, "X-CSRF-Token": session.csrfToken, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("admin can create a scoped role; non-admins and invalid grants are denied", async () => {
  const admin = await adminSession();
  const list = await fetch(`${baseUrl}/api/admin/access`, { headers: { Cookie: admin.cookie } });
  assert.equal(list.status, 200);
  const access = await list.json();
  assert.ok(access.permissions.some(item => item.code === "accounts.review" && item.workspace === "admin"));
  assert.ok(access.roles.some(item => item.id === "employee"));
  const usersResponse = await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: admin.cookie } });
  assert.equal(usersResponse.status, 200);
  const users = await usersResponse.json();
  assert.ok(users.users.some(item => item.username === "admin"));
  assert.doesNotMatch(JSON.stringify(users), /salt|hash|password/i);

  const { response: employeeLogin } = await login("employee@example.com", "employee");
  const employeeCookie = `portal_session=${cookieValue(employeeLogin, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/api/admin/access`, { headers: { Cookie: employeeCookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: employeeCookie } })).status, 403);
  assert.equal((await adminJson("/api/admin/roles", "POST", { name: "Intruder", workspace: "hr", permissions: ["requests.process"] }, { cookie: employeeCookie, csrfToken: "invalid" })).status, 403);
  assert.equal((await adminJson("/api/admin/roles", "POST", { name: "Bad", workspace: "hr", permissions: ["accounts.review"] }, admin)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/admin/roles`, {
    method: "POST", headers: { Origin: origin(), Cookie: admin.cookie, "X-CSRF-Token": "invalid", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "No CSRF", workspace: "hr", permissions: ["requests.view"] })
  })).status, 403);

  const created = await adminJson("/api/admin/roles", "POST", { name: "RH lecture", workspace: "hr", permissions: ["requests.view"] }, admin);
  assert.equal(created.status, 201);
  const role = (await created.json()).role;
  assert.equal(role.name, "RH lecture");
  assert.deepEqual(role.permissions, ["requests.view"]);
  assert.equal((await adminJson("/api/admin/roles", "POST", { name: "rh lecture", workspace: "hr", permissions: ["requests.view"] }, admin)).status, 409);
});

test("a custom admin role cannot review accounts without that permission", async () => {
  const admin = await adminSession();
  const created = await adminJson("/api/admin/roles", "POST", { name: "Gestionnaire de rôles", workspace: "admin", permissions: ["roles.manage"] }, admin);
  assert.equal(created.status, 201);
  const roleId = (await created.json()).role.id;
  const pending = await registrationRequest(applicant({ employeeNumber: "EMP-00996", email: "role.manager@example.com" }));
  const { requestId } = await pending.json();
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true, roleId })).status, 200);
  const { response } = await login("role.manager@example.com", "a-long-demo-password-2026");
  const cookie = `portal_session=${cookieValue(response, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/admin`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/admin/registration-requests`, { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/access`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: cookie } })).status, 403);
});

test("approval requires an explicit valid role and grants only its permissions", async () => {
  const admin = await adminSession();
  const created = await adminJson("/api/admin/roles", "POST", { name: "Accueil RH", workspace: "hr", permissions: ["requests.view"] }, admin);
  assert.equal(created.status, 201);
  const roleId = (await created.json()).role.id;
  const pending = await registrationRequest(applicant({ employeeNumber: "EMP-00997", email: "limited.rh@example.com" }));
  const { requestId } = await pending.json();
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true })).status, 400);
  assert.equal((await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true, roleId: "unknown" })).status, 400);
  const approved = await adminRegistrationAction("/api/admin/registration-requests", `${requestId}/approve`, admin, admin.csrfToken, { verifiedAgainstHrRecord: true, roleId });
  assert.equal(approved.status, 200);
  const { response, body } = await login("limited.rh@example.com", "a-long-demo-password-2026");
  assert.equal(response.status, 200);
  assert.equal(body.user.role, "hr");
  assert.equal(body.user.roleId, roleId);
  assert.deepEqual(body.user.permissions, ["requests.view"]);
  const cookie = `portal_session=${cookieValue(response, "portal_session")}`;
  assert.equal((await fetch(`${baseUrl}/rh`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/admin`, { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/access`, { headers: { Cookie: cookie } })).status, 403);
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
  assert.equal(beforeApproval.response.status, 401);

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
  const rejected = await adminRegistrationAction("/api/admin/registration-requests", `${receipt.requestId}/reject`, admin);
  assert.equal(rejected.status, 200);
  assert.deepEqual(await rejected.json(), { requestId: receipt.requestId, status: "rejected" });

  const rejectedLogin = await login("rejected@example.com", "a-long-demo-password-2026");
  assert.equal(rejectedLogin.response.status, 401);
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
