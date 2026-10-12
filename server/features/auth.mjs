import { randomBytes, timingSafeEqual } from "node:crypto";
import { appendCookies, cookieString, createPasswordHasher, decodePasswordHash, hashSessionToken, newToken, parseCookies, safeTokenMatch, sessionCookieValue } from "../lib/crypto.mjs";
import { findAccount, findApplicationForLogin, listAccounts } from "../db/accounts.mjs";
import { readSession, saveSession, removeSession, removeExpiredSessions } from "../db/sessions.mjs";
import { appendAudit } from "../db/audit.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { consumeRateLimit, clearRateLimit, removeExpiredRateLimits } from "../db/rate-limits.mjs";
import { auditedRead } from "../db/read-audit.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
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
  const getSession = async request => {
    const token = sessionCookieValue(parseCookies(request.headers.cookie), sessionCookieName);
    return token ? readSession(db, hashSessionToken(token)) : null;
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
      const application = account ? null : await findApplicationForLogin(db, normalizedUsername);
      // MySQL collations can equate accented/case variants. Bind known identities
      // to their database identity so alternate spellings cannot evade the limit.
      const accountQuotaKey = account ? `account:${account.userId}` : application ?
        `application:${application.email}` : `unknown:${normalizedUsername}`;
      // A different valid account must not reset another account's throttle.
      const accountLimit = await consumeRateLimit(db, "LOGIN_ACCOUNT", accountQuotaKey, LOGIN_WINDOW_MS, LOGIN_FAILURE_LIMIT);
      if (!accountLimit.allowed) {
        logAuthEvent("login_throttled", request);
        sendJson(response, 429, { error: "Too many login attempts" }, { "Retry-After": String(accountLimit.retryAfter) });
        return true;
      }
      const decoded = decodePasswordHash(account?.encodedHash || application?.passwordHash) || dummyRecord;
      let candidateHash;
      try { candidateHash = await passwordHash(password, decoded.salt); }
      catch (error) {
        if (error.code === "AUTH_BUSY") { sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" }); return true; }
        throw error;
      }
      const validPassword = timingSafeEqual(candidateHash, decoded.hash);
      if ((!account && !application) || !validPassword || (account && account.accountStatus !== "ACTIVE")) {
        await appendAudit(db, { userId: account?.userId || null, action: "LOGIN", entityType: "USER",
          entityId: account?.userId || null, ip, status: "FAILED", description: "Login rejected" });
        logAuthEvent("login_invalid_credentials", request);
        sendJson(response, 401, { error: "Invalid username or password" }); return true;
      }
      if (application) {
        await inTransaction(db, async connection => {
          await clearRateLimit(connection, "LOGIN_ACCOUNT", accountQuotaKey);
          await appendAudit(connection, { action: "LOGIN", entityType: "REGISTRATION_STATUS", ip,
            status: "FAILED", description: "Login blocked by account review status" });
        });
        logAuthEvent("login_registration_status", request, { status: application.status });
        sendJson(response, 403, application.status === "pending" ? { error: "account_pending" } :
          { error: "account_rejected", reason: application.rejectionReason }); return true;
      }
      const sessionToken = newToken();
      const csrfToken = newToken();
      await inTransaction(db, async connection => {
        await clearRateLimit(connection, "LOGIN_ACCOUNT", accountQuotaKey);
        if (currentSession) await removeSession(connection, currentSession.key);
        await saveSession(connection, hashSessionToken(sessionToken), account.userId, csrfToken, Date.now() + SESSION_TTL_MS);
        await connection.execute("UPDATE users SET last_login = UTC_TIMESTAMP() WHERE user_id = ?", [account.userId]);
        await appendAudit(connection, { userId: account.userId, action: "LOGIN", entityType: "USER", entityId: account.userId, ip, description: "Login success" });
      });
      logAuthEvent("login_success", request, { actorId: account.user.id, role: account.user.role });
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
      logAuthEvent("logout", request, { actorId: current.session.user.id, role: current.session.user.role });
      const anonymousCsrf = newToken();
      response.writeHead(204, { "Content-Length": "0", "Set-Cookie": [cookieString(sessionCookieName, "", { maxAge: 0 }),
        cookieString(csrfCookieName, anonymousCsrf, { maxAge: CSRF_TTL_SECONDS })] });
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
    listUsers: actor => auditedRead(db, actor, connection => listAccounts(connection)), dispose: () => clearInterval(cleanup) };
}
