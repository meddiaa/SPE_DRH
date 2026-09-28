import { randomBytes, timingSafeEqual } from "node:crypto";
import { appendCookies, cookieString, createPasswordHasher, hashSessionToken, newToken, parseCookies, safeTokenMatch, sessionCookieValue } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const CSRF_TTL_SECONDS = 15 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAILURE_LIMIT = 8;

// These identities exist only in the loopback development server.
const SEED_USERS = [
  { id: "admin", username: "admin", password: "admin", role: "admin", displayName: "Administrator" },
  { id: "hr", username: "rh@example.com", password: "rhrh", role: "hr", displayName: "Agent RH" },
  { id: "employee", username: "employee@example.com", password: "employee", role: "employee", displayName: "Samira Benali", employeeNumberKey: "EMP-00128" }
];

export async function createAuthFeature({ logger, access }) {
  const passwordHash = createPasswordHasher();
  const accounts = new Map();
  for (const account of SEED_USERS) {
    const salt = randomBytes(16);
    const hash = await passwordHash(account.password, salt);
    accounts.set(account.username, {
      user: {
        id: account.id, username: account.username, role: account.role, roleId: account.role,
        roleName: access.getRole(account.role).name,
        permissions: [...access.getRole(account.role).permissions], displayName: account.displayName
      },
      employeeNumberKey: account.employeeNumberKey || null,
      salt,
      hash
    });
  }
  const dummySalt = randomBytes(16);
  const dummyHash = await passwordHash(newToken(), dummySalt);
  const dummyRecord = { salt: dummySalt, hash: dummyHash };
  let registrationLookup = () => null;
  const sessions = new Map();
  const failures = new Map();
  const productionSecureCookies = false;
  const sessionCookieName = productionSecureCookies ? "__Host-portal_session" : "portal_session";
  const csrfCookieName = productionSecureCookies ? "__Host-portal_csrf" : "portal_csrf";

  const logAuthEvent = (event, request, fields = {}) => {
    logger(JSON.stringify({
      timestamp: new Date().toISOString(),
      event,
      remoteAddress: request.socket.remoteAddress || "unknown",
      ...fields
    }));
  };

  const getSession = request => {
    const cookies = parseCookies(request.headers.cookie);
    const token = sessionCookieValue(cookies, sessionCookieName);
    if (!token) return null;
    const key = hashSessionToken(token);
    const session = sessions.get(key);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(key);
      return null;
    }
    return { key, session };
  };

  const hasAccountIdentity = (username, employeeNumberKey) => {
    for (const account of accounts.values()) {
      if (account.user.username === username || account.employeeNumberKey === employeeNumberKey) return true;
    }
    return false;
  };

  const addApprovedEmployee = (registration, roleId) => {
    if (hasAccountIdentity(registration.email, registration.employeeNumberKey)) return false;
    const assignedRole = access.getRole(roleId);
    if (!assignedRole) return false;
    accounts.set(registration.email, {
      user: {
        id: `registration-${registration.requestId}`,
        username: registration.email,
        role: assignedRole.workspace,
        roleId: assignedRole.id,
        roleName: assignedRole.name,
        permissions: [...assignedRole.permissions],
        displayName: `${registration.firstName} ${registration.lastName}`,
        employeeNumber: registration.employeeNumber
      },
      employeeNumberKey: registration.employeeNumberKey,
      salt: registration.salt,
      hash: registration.hash
    });
    return true;
  };

  const rateLimitFor = ip => {
    const record = failures.get(ip);
    if (!record || record.startedAt + LOGIN_WINDOW_MS <= Date.now()) {
      failures.delete(ip);
      return null;
    }
    return record;
  };

  const sessionResponse = (response, user, csrfToken) => {
    appendCookies(response, [cookieString(csrfCookieName, csrfToken, { secure: productionSecureCookies })]);
    sendJson(response, 200, { user, csrfToken });
  };

  async function handle(request, response, pathname) {
    if (pathname === "/api/auth/session") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
        return true;
      }
      const current = getSession(request);
      if (current) {
        sessionResponse(response, current.session.user, current.session.csrfToken);
        return true;
      }
      const cookies = parseCookies(request.headers.cookie);
      let csrfToken = sessionCookieValue(cookies, csrfCookieName);
      if (!csrfToken) csrfToken = newToken();
      appendCookies(response, [cookieString(csrfCookieName, csrfToken, { secure: productionSecureCookies, maxAge: CSRF_TTL_SECONDS })]);
      sendJson(response, 401, { csrfToken });
      return true;
    }

    if (pathname === "/api/auth/login") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" });
        return true;
      }
      if (!hasSameOrigin(request)) {
        sendJson(response, 403, { error: "Request verification failed" });
        return true;
      }

      const cookies = parseCookies(request.headers.cookie);
      const currentSession = getSession(request);
      const storedCsrf = currentSession?.session.csrfToken ?? sessionCookieValue(cookies, csrfCookieName);
      if (!safeTokenMatch(storedCsrf, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return true;
      }

      const ip = request.socket.remoteAddress || "unknown";
      const limit = rateLimitFor(ip);
      if (limit?.attempts >= LOGIN_FAILURE_LIMIT) {
        logAuthEvent("login_throttled", request);
        sendJson(response, 429, { error: "Too many login attempts" }, { "Retry-After": String(Math.max(1, Math.ceil((limit.startedAt + LOGIN_WINDOW_MS - Date.now()) / 1000))) });
        return true;
      }

      const parsed = await readJsonBody(request);
      if (parsed.error) {
        sendJson(response, parsed.error, { error: parsed.error === 415 ? "Content-Type must be application/json" : parsed.error === 413 ? "Request body too large" : "Invalid JSON body" });
        return true;
      }
      const { username, password } = parsed.value;
      if (typeof username !== "string" || typeof password !== "string" || username.length > 128 || password.length > 1024) {
        sendJson(response, 400, { error: "Username and password are required" });
        return true;
      }

      let normalizedUsername = username.trim().toLowerCase();
      if (!normalizedUsername) normalizedUsername = "\u0000";
      const account = accounts.get(normalizedUsername);
      const registration = account ? null : registrationLookup(normalizedUsername);
      const record = account || registration || dummyRecord;
      let candidateHash;
      try {
        candidateHash = await passwordHash(password, record.salt);
      } catch (error) {
        if (error.code === "AUTH_BUSY") {
          sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" });
          return true;
        }
        throw error;
      }
      const validPassword = timingSafeEqual(candidateHash, record.hash);
      if ((!account && !registration) || !validPassword) {
        const now = Date.now();
        const currentFailure = rateLimitFor(ip);
        failures.set(ip, currentFailure ? { ...currentFailure, attempts: currentFailure.attempts + 1 } : { startedAt: now, attempts: 1 });
        logAuthEvent("login_invalid_credentials", request, { username: normalizedUsername.slice(0, 128) });
        sendJson(response, 401, { error: "Invalid username or password" });
        return true;
      }

      failures.delete(ip);
      if (registration) {
        logAuthEvent("login_registration_status", request, { username: normalizedUsername, status: registration.status });
        sendJson(response, 403, registration.status === "pending" ? { error: "account_pending" } :
          { error: "account_rejected", reason: registration.rejectionReason });
        return true;
      }
      logAuthEvent("login_success", request, { username: account.user.username, role: account.user.role });
      if (currentSession) sessions.delete(currentSession.key);
      const sessionToken = newToken();
      const csrfToken = newToken();
      const expiresAt = Date.now() + SESSION_TTL_MS;
      sessions.set(hashSessionToken(sessionToken), { user: account.user, csrfToken, expiresAt });
      appendCookies(response, [
        cookieString(sessionCookieName, sessionToken, { secure: productionSecureCookies, maxAge: Math.floor(SESSION_TTL_MS / 1000) }),
        cookieString(csrfCookieName, csrfToken, { secure: productionSecureCookies, maxAge: Math.floor(SESSION_TTL_MS / 1000) })
      ]);
      sendJson(response, 200, { user: account.user, csrfToken });
      return true;
    }

    if (pathname === "/api/auth/logout") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" });
        return true;
      }
      if (!hasSameOrigin(request)) {
        sendJson(response, 403, { error: "Request verification failed" });
        return true;
      }

      const current = getSession(request);
      if (!current || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return true;
      }

      sessions.delete(current.key);
      logAuthEvent("logout", request, { username: current.session.user.username, role: current.session.user.role });
      const anonymousCsrf = newToken();
      response.writeHead(204, {
        "Content-Length": "0",
        "Set-Cookie": [
          cookieString(sessionCookieName, "", { secure: productionSecureCookies, maxAge: 0 }),
          cookieString(csrfCookieName, anonymousCsrf, { secure: productionSecureCookies, maxAge: CSRF_TTL_SECONDS })
        ]
      });
      response.end();
      return true;
    }

    return false;
  }

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) if (session.expiresAt <= now) sessions.delete(token);
    for (const [ip, record] of failures) if (record.startedAt + LOGIN_WINDOW_MS <= now) failures.delete(ip);
  }, 60 * 1000);
  cleanup.unref();

  return {
    handle,
    getSession,
    csrfCookieName,
    passwordHash,
    logAuthEvent,
    hasAccountIdentity,
    addApprovedEmployee,
    setRegistrationLookup: lookup => { registrationLookup = lookup; },
    hasPermission: (current, code) => current.session.user.permissions.includes(code),
    listUsers: () => [...accounts.values()].map(account => ({ ...account.user, permissions: [...account.user.permissions] })),
    dispose: () => clearInterval(cleanup)
  };
}
