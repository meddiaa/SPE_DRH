import { randomBytes, timingSafeEqual } from "node:crypto";
import { appendCookies, cookieString, createPasswordHasher, decodePasswordHash, hashSessionToken, newToken, parseCookies, safeTokenMatch, sessionCookieValue } from "../lib/crypto.mjs";
import { findAccount, pageAccounts } from "../db/accounts.mjs";
import { readSession, saveSession, touchSession, removeSession, removeExpiredSessions } from "../db/sessions.mjs";
import { appendAudit } from "../db/audit.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { consumeRateLimit, clearRateLimit, removeExpiredRateLimits } from "../db/rate-limits.mjs";
import { auditedRead } from "../db/read-audit.mjs";
import { hasSameOrigin, isLoopbackAddress, readJsonBody, sendJson } from "../lib/http.mjs";
import { SESSION_ABSOLUTE_SECONDS } from "../lib/session-policy.mjs";

const SESSION_TTL_MS = SESSION_ABSOLUTE_SECONDS * 1000;
const CSRF_TTL_SECONDS = 15 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAILURE_LIMIT = 8;
const LOGIN_IP_LIMIT = 64;

export async function createAuthFeature({ logger, db }) {
  const passwordHash = createPasswordHasher();
  const dummySalt = randomBytes(16);
  const dummyRecord = { salt: dummySalt, hash: await passwordHash(newToken(), dummySalt) };
  const sessionCookieName = "portal_session";
  const csrfCookieName = "portal_csrf";
  const logAuthEvent = (event, request, fields = {}) => logger(JSON.stringify({
    timestamp: new Date().toISOString(), event, remoteAddress: request.socket.remoteAddress || "unknown", ...fields
  }));
  const getSession = async (request, connection = db, { lock = false } = {}) => {
    const token = sessionCookieValue(parseCookies(request.headers.cookie), sessionCookieName);
    if (!token) return null;
    const key = hashSessionToken(token);
    const current = await readSession(connection, key, { lock });
    const pathname = new URL(request.url || "/", "http://localhost").pathname;
    if (current?.activityTouchDue && !(request.method === "GET" && pathname === "/api/notifications")) {
      await touchSession(connection, key);
    }
    return current;
  };
  const localHttp = request => request.socket?.encrypted !== true && isLoopbackAddress(request.socket?.remoteAddress || "");
  const cookie = (request, name, value, options = {}) => cookieString(name, value, { ...options, secure: !localHttp(request) });
  const sessionResponse = (request, response, user, csrfToken) => {
    appendCookies(response, [cookie(request, csrfCookieName, csrfToken)]);
    sendJson(response, 200, { user, csrfToken });
  };

  async function handle(request, response, pathname) {
    // The HTTP exception is only for the existing local development server.
    // A proxy header cannot turn a remote cleartext connection into trusted TLS.
    if (["/api/auth/session", "/api/auth/login", "/api/auth/logout"].includes(pathname) &&
        request.socket?.encrypted !== true && !localHttp(request)) {
      sendJson(response, 403, { error: "HTTPS required" }); return true;
    }
    if (pathname === "/api/auth/session") {
      if (request.method !== "GET") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" }); return true; }
      const current = await getSession(request);
      if (current) { sessionResponse(request, response, current.session.user, current.session.csrfToken); return true; }
      const csrfToken = sessionCookieValue(parseCookies(request.headers.cookie), csrfCookieName) || newToken();
      appendCookies(response, [cookie(request, csrfCookieName, csrfToken, { maxAge: CSRF_TTL_SECONDS })]);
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
      const limit = await consumeRateLimit(db, "LOGIN", ip, LOGIN_WINDOW_MS, LOGIN_IP_LIMIT);
      if (!limit.allowed) {
        logAuthEvent("login_throttled", request);
        sendJson(response, 429, { error: "Too many login attempts" }, { "Retry-After": String(limit.retryAfter) });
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
      // MySQL collations can equate accented/case variants. Bind known identities
      // to their database identity so alternate spellings cannot evade the limit.
      const accountQuotaKey = account ? `account:${account.userId}` : `unknown:${normalizedUsername}`;
      // A different valid account must not reset another account's throttle.
      const accountLimit = await consumeRateLimit(db, "LOGIN_ACCOUNT", accountQuotaKey, LOGIN_WINDOW_MS, LOGIN_FAILURE_LIMIT);
      if (!accountLimit.allowed) {
        logAuthEvent("login_throttled", request);
        sendJson(response, 429, { error: "Too many login attempts" }, { "Retry-After": String(accountLimit.retryAfter) });
        return true;
      }
      const decoded = decodePasswordHash(account?.encodedHash) || dummyRecord;
      let candidateHash;
      try { candidateHash = await passwordHash(password, decoded.salt); }
      catch (error) {
        if (error.code === "AUTH_BUSY") { sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" }); return true; }
        throw error;
      }
      const validPassword = timingSafeEqual(candidateHash, decoded.hash);
      if (!account || !validPassword || (account && account.accountStatus !== "ACTIVE")) {
        await appendAudit(db, { userId: account?.userId || null, action: "LOGIN", entityType: "USER",
          entityId: account?.userId || null, ip, status: "FAILED", description: "Login rejected" });
        logAuthEvent("login_invalid_credentials", request);
        sendJson(response, 401, { error: "Invalid username or password" }); return true;
      }
      const sessionToken = newToken();
      const csrfToken = newToken();
      const accepted = await inTransaction(db, async connection => {
        // Keep session -> account lock ordering consistent with business mutations.
        if (currentSession) await connection.execute("SELECT token_hash FROM portal_sessions WHERE token_hash = ? FOR UPDATE", [currentSession.key]);
        await connection.execute("SELECT user_id FROM users WHERE user_id = ? FOR UPDATE", [account.userId]);
        const fresh = await findAccount(connection, normalizedUsername, { lock: true });
        // Password hashing happens outside the transaction. A concurrent password,
        // status or identity-link change invalidates the earlier verification.
        if (!fresh || fresh.userId !== account.userId || fresh.accountStatus !== "ACTIVE" ||
            fresh.encodedHash !== account.encodedHash || fresh.employeeId !== account.employeeId) {
          await appendAudit(connection, { userId: fresh?.userId || null, action: "LOGIN", entityType: "USER",
            entityId: fresh?.userId || null, ip, status: "FAILED", description: "Login rejected" });
          return null;
        }
        await clearRateLimit(connection, "LOGIN_ACCOUNT", accountQuotaKey);
        if (currentSession) await removeSession(connection, currentSession.key);
        await saveSession(connection, hashSessionToken(sessionToken), account.userId, csrfToken, Date.now() + SESSION_TTL_MS);
        await connection.execute("UPDATE users SET last_login = UTC_TIMESTAMP() WHERE user_id = ?", [account.userId]);
        await appendAudit(connection, { userId: account.userId, action: "LOGIN", entityType: "USER", entityId: account.userId, ip, description: "Login success" });
        return fresh;
      });
      if (!accepted) {
        logAuthEvent("login_invalid_credentials", request);
        sendJson(response, 401, { error: "Invalid username or password" }); return true;
      }
      logAuthEvent("login_success", request, { actorId: accepted.user.id, role: accepted.user.role });
      appendCookies(response, [cookie(request, sessionCookieName, sessionToken, { maxAge: Math.floor(SESSION_TTL_MS / 1000) }),
        cookie(request, csrfCookieName, csrfToken, { maxAge: Math.floor(SESSION_TTL_MS / 1000) })]);
      sendJson(response, 200, { user: accepted.user, csrfToken }); return true;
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
      logAuthEvent("logout", request, { actorId: current.session.user.id, role: current.session.user.role });
      const anonymousCsrf = newToken();
      response.writeHead(204, { "Content-Length": "0", "Set-Cookie": [cookie(request, sessionCookieName, "", { maxAge: 0 }),
        cookie(request, csrfCookieName, anonymousCsrf, { maxAge: CSRF_TTL_SECONDS })] });
      response.end(); return true;
    }
    return false;
  }
  const cleanup = setInterval(() => {
    void removeExpiredRateLimits(db).catch(() => logger(JSON.stringify({ event: "rate_limit_cleanup_failed" })));
    void removeExpiredSessions(db).catch(() => logger(JSON.stringify({ event: "session_cleanup_failed" })));
  }, 60 * 1000);
  cleanup.unref();
  return { handle, getSession, csrfCookieName, passwordHash, logAuthEvent,
    hasPermission: (current, code) => current.session.user.permissions.includes(code),
    listUsers: (actor, query) => auditedRead(db, actor, connection => pageAccounts(connection, query)), dispose: () => clearInterval(cleanup) };
}
