import { randomBytes, timingSafeEqual } from "node:crypto";
import { appendCookies, cookieString, createPasswordHasher, decodePasswordHash, hashSessionToken, newToken, parseCookies, safeTokenMatch, sessionCookieValue } from "../lib/crypto.mjs";
import { findAccount, findApplicationForLogin, listAccounts } from "../db/accounts.mjs";
import { readSession, saveSession, removeSession, removeExpiredSessions } from "../db/sessions.mjs";
import { appendAudit } from "../db/audit.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const CSRF_TTL_SECONDS = 15 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAILURE_LIMIT = 8;

export async function createAuthFeature({ logger, db }) {
  const passwordHash = createPasswordHasher();
  const dummySalt = randomBytes(16);
  const dummyRecord = { salt: dummySalt, hash: await passwordHash(newToken(), dummySalt) };
  const failures = new Map();
  const sessionCookieName = "portal_session";
  const csrfCookieName = "portal_csrf";
  const logAuthEvent = (event, request, fields = {}) => logger(JSON.stringify({
    timestamp: new Date().toISOString(), event, remoteAddress: request.socket.remoteAddress || "unknown", ...fields
  }));
  const getSession = async request => {
    const token = sessionCookieValue(parseCookies(request.headers.cookie), sessionCookieName);
    return token ? readSession(db, hashSessionToken(token)) : null;
  };
  const rateLimitFor = ip => {
    const record = failures.get(ip);
    if (!record || record.startedAt + LOGIN_WINDOW_MS <= Date.now()) { failures.delete(ip); return null; }
    return record;
  };
  const sessionResponse = (response, user, csrfToken) => {
    appendCookies(response, [cookieString(csrfCookieName, csrfToken)]);
    sendJson(response, 200, { user, csrfToken });
  };

  async function handle(request, response, pathname) {
    if (pathname === "/api/auth/session") {
      if (request.method !== "GET") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" }); return true; }
      const current = await getSession(request);
      if (current) { sessionResponse(response, current.session.user, current.session.csrfToken); return true; }
      const csrfToken = sessionCookieValue(parseCookies(request.headers.cookie), csrfCookieName) || newToken();
      appendCookies(response, [cookieString(csrfCookieName, csrfToken, { maxAge: CSRF_TTL_SECONDS })]);
      sendJson(response, 401, { csrfToken }); return true;
    }
    if (pathname === "/api/auth/login") {
      if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" }); return true; }
      if (!hasSameOrigin(request)) { sendJson(response, 403, { error: "Request verification failed" }); return true; }
      const currentSession = await getSession(request);
      const storedCsrf = currentSession?.session.csrfToken ?? sessionCookieValue(parseCookies(request.headers.cookie), csrfCookieName);
      if (!safeTokenMatch(storedCsrf, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" }); return true;
      }
      const ip = request.socket.remoteAddress || "unknown";
      const limit = rateLimitFor(ip);
      if (limit?.attempts >= LOGIN_FAILURE_LIMIT) {
        logAuthEvent("login_throttled", request);
        sendJson(response, 429, { error: "Too many login attempts" }, { "Retry-After": String(Math.max(1, Math.ceil((limit.startedAt + LOGIN_WINDOW_MS - Date.now()) / 1000))) });
        return true;
      }
      const parsed = await readJsonBody(request);
      if (parsed.error) { sendJson(response, parsed.error, { error: "Invalid JSON body" }); return true; }
      const { username, password } = parsed.value;
      if (typeof username !== "string" || typeof password !== "string" || username.length > 128 || password.length > 1024) {
        sendJson(response, 400, { error: "Username and password are required" }); return true;
      }
      const normalizedUsername = username.trim().toLowerCase() || "\u0000";
      const account = await findAccount(db, normalizedUsername);
      const application = account ? null : await findApplicationForLogin(db, normalizedUsername);
      const decoded = decodePasswordHash(account?.encodedHash || application?.passwordHash) || dummyRecord;
      let candidateHash;
      try { candidateHash = await passwordHash(password, decoded.salt); }
      catch (error) {
        if (error.code === "AUTH_BUSY") { sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" }); return true; }
        throw error;
      }
      const validPassword = timingSafeEqual(candidateHash, decoded.hash);
      if ((!account && !application) || !validPassword || (account && account.accountStatus !== "ACTIVE")) {
        const now = Date.now();
        const failure = rateLimitFor(ip);
        failures.set(ip, failure ? { ...failure, attempts: failure.attempts + 1 } : { startedAt: now, attempts: 1 });
        logAuthEvent("login_invalid_credentials", request, { username: normalizedUsername.slice(0, 128) });
        sendJson(response, 401, { error: "Invalid username or password" }); return true;
      }
      failures.delete(ip);
      if (application) {
        logAuthEvent("login_registration_status", request, { username: normalizedUsername, status: application.status });
        sendJson(response, 403, application.status === "pending" ? { error: "account_pending" } :
          { error: "account_rejected", reason: application.rejectionReason }); return true;
      }
      const sessionToken = newToken();
      const csrfToken = newToken();
      await inTransaction(db, async connection => {
        if (currentSession) await removeSession(connection, currentSession.key);
        await saveSession(connection, hashSessionToken(sessionToken), account.userId, csrfToken, Date.now() + SESSION_TTL_MS);
        await connection.execute("UPDATE users SET last_login = UTC_TIMESTAMP() WHERE user_id = ?", [account.userId]);
        await appendAudit(connection, { userId: account.userId, action: "LOGIN", entityType: "USER", entityId: account.userId, ip, description: "Login success" });
      });
      logAuthEvent("login_success", request, { username: account.user.username, role: account.user.role });
      appendCookies(response, [cookieString(sessionCookieName, sessionToken, { maxAge: Math.floor(SESSION_TTL_MS / 1000) }),
        cookieString(csrfCookieName, csrfToken, { maxAge: Math.floor(SESSION_TTL_MS / 1000) })]);
      sendJson(response, 200, { user: account.user, csrfToken }); return true;
    }
    if (pathname === "/api/auth/logout") {
      if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" }); return true; }
      if (!hasSameOrigin(request)) { sendJson(response, 403, { error: "Request verification failed" }); return true; }
      const current = await getSession(request);
      if (!current || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" }); return true;
      }
      await inTransaction(db, async connection => {
        await removeSession(connection, current.key);
        await appendAudit(connection, { userId: current.session.userId, action: "LOGOUT", entityType: "USER",
          entityId: current.session.userId, ip: request.socket.remoteAddress || null, description: "Logout" });
      });
      logAuthEvent("logout", request, { username: current.session.user.username, role: current.session.user.role });
      const anonymousCsrf = newToken();
      response.writeHead(204, { "Content-Length": "0", "Set-Cookie": [cookieString(sessionCookieName, "", { maxAge: 0 }),
        cookieString(csrfCookieName, anonymousCsrf, { maxAge: CSRF_TTL_SECONDS })] });
      response.end(); return true;
    }
    return false;
  }
  const cleanup = setInterval(() => {
    for (const [ip, record] of failures) if (record.startedAt + LOGIN_WINDOW_MS <= Date.now()) failures.delete(ip);
    void removeExpiredSessions(db).catch(error => logger(JSON.stringify({ event: "session_cleanup_failed", error: error.message })));
  }, 60 * 1000);
  cleanup.unref();
  return { handle, getSession, csrfCookieName, passwordHash, logAuthEvent,
    hasPermission: (current, code) => current.session.user.permissions.includes(code),
    listUsers: () => listAccounts(db), dispose: () => clearInterval(cleanup) };
}
