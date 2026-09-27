import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";

const PROJECT_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PASSWORD_HASH = Object.freeze({ N: 2 ** 17, r: 8, p: 1, keyLength: 64, maxmem: 256 * 1024 * 1024 });
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const CSRF_TTL_SECONDS = 15 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAILURE_LIMIT = 8;
const REGISTRATION_WINDOW_MS = 15 * 60 * 1000;
const REGISTRATION_REQUEST_LIMIT = 8;
const MAX_REGISTRATION_REQUESTS = 1000;
const MAX_JSON_BYTES = 16 * 1024;
const HASH_CONCURRENCY = 2;
const HASH_QUEUE_LIMIT = 16;

const SEED_USERS = [
  { id: "admin", username: "admin", password: "admin", role: "admin", displayName: "Administrator" },
  { id: "hr", username: "rh@example.com", password: "rhrh", role: "hr", displayName: "Agent RH" },
  { id: "employee", username: "employee@example.com", password: "employee", role: "employee", displayName: "Samira Benali", employeeNumberKey: "EMP-00128" }
];

const PUBLIC_FILES = new Map([
  ["/styles.css", "styles.css"],
  ["/src/main.js", "src/main.js"],
  ["/src/auth-api.js", "src/auth-api.js"],
  ["/src/views.js", "src/views.js"],
  ["/src/i18n.js", "src/i18n.js"],
  ["/src/data.js", "src/data.js"],
  ["/assets/flagpng.png", "assets/flagpng.png"],
  ["/assets/algeria-flag.svg", "assets/algeria-flag.svg"]
]);

const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"]
]);

function createPasswordHasher() {
  let active = 0;
  const waiting = [];

  return (password, salt) => new Promise((resolveHash, rejectHash) => {
    if (active >= HASH_CONCURRENCY && waiting.length >= HASH_QUEUE_LIMIT) {
      rejectHash(Object.assign(new Error("Password hashing is busy"), { code: "AUTH_BUSY" }));
      return;
    }

    const run = () => {
      active += 1;
      scrypt(password, salt, PASSWORD_HASH.keyLength, {
        N: PASSWORD_HASH.N,
        r: PASSWORD_HASH.r,
        p: PASSWORD_HASH.p,
        maxmem: PASSWORD_HASH.maxmem
      }, (error, derivedKey) => {
        active -= 1;
        if (error) rejectHash(error);
        else resolveHash(derivedKey);
        waiting.shift()?.();
      });
    };

    if (active < HASH_CONCURRENCY) run();
    else waiting.push(run);
  });
}

function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("base64url");
}

function newToken() {
  return randomBytes(32).toString("base64url");
}

function isToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function safeTokenMatch(left, right) {
  if (!isToken(left) || !isToken(right)) return false;
  return timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

function parseCookies(header) {
  const cookies = new Map();
  for (const segment of (header || "").split(";")) {
    const splitAt = segment.indexOf("=");
    if (splitAt < 1) continue;
    const name = segment.slice(0, splitAt).trim();
    const value = segment.slice(splitAt + 1).trim();
    const previous = cookies.get(name);
    cookies.set(name, previous === undefined ? value : null);
  }
  return cookies;
}

function sessionCookieValue(cookies, name) {
  const token = cookies.get(name);
  return isToken(token) ? token : null;
}

function isLoopbackAddress(host) {
  if (isIP(host) === 4) return host.split(".")[0] === "127";
  return host.toLowerCase() === "::1";
}

function setSecurityHeaders(response, request) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  response.setHeader("Content-Security-Policy", "default-src 'self'; base-uri 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self'");
  response.setHeader("Cache-Control", "no-store");
  if (request.socket.encrypted) response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}

function sendJson(response, status, payload, extraHeaders = {}) {
  const body = payload === null ? "" : JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders
  });
  response.end(body);
}

function sendText(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders
  });
  response.end(body);
}

function cookieString(name, value, { secure, httpOnly = true, maxAge } = {}) {
  return [
    `${name}=${value}`,
    "Path=/",
    "SameSite=Strict",
    ...(httpOnly ? ["HttpOnly"] : []),
    ...(secure ? ["Secure"] : []),
    ...(maxAge === undefined ? [] : [`Max-Age=${maxAge}`])
  ].join("; ");
}

function appendCookies(response, cookies) {
  const existing = response.getHeader("Set-Cookie");
  response.setHeader("Set-Cookie", [...(Array.isArray(existing) ? existing : existing ? [existing] : []), ...cookies]);
}

async function readJsonBody(request) {
  const contentType = (request.headers["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return { error: 415 };

  const declaredLength = Number(request.headers["content-length"] || 0);
  if (declaredLength > MAX_JSON_BYTES) return { error: 413 };

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_JSON_BYTES) return { error: 413 };
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? { value } : { error: 400 };
  } catch {
    return { error: 400 };
  }
}

function hasSameOrigin(request) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin !== "string" || !host) return false;
  const fetchSite = request.headers["sec-fetch-site"];
  if (fetchSite && fetchSite !== "same-origin") return false;

  try {
    const expectedOrigin = `${request.socket.encrypted ? "https" : "http"}://${host}`;
    return new URL(origin).origin === new URL(expectedOrigin).origin;
  } catch {
    return false;
  }
}

function requestHasValidHost(request, server, bindHost) {
  const address = server.address();
  if (!request.headers.host || !address || typeof address !== "object") return false;
  try {
    const parsed = new URL(`http://${request.headers.host}`);
    const requestHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const expectedHost = bindHost.replace(/^\[|\]$/g, "").toLowerCase();
    return !parsed.username && !parsed.password && parsed.pathname === "/" && !parsed.search && !parsed.hash &&
      isLoopbackAddress(requestHost) && requestHost === expectedHost && parsed.port === String(address.port);
  } catch {
    return false;
  }
}

function isWithinRoot(root, target) {
  const childPath = relative(root, target);
  return childPath === "" || (!childPath.startsWith(`..${sep}`) && childPath !== ".." && !isAbsolute(childPath));
}

export async function createPortalServer({
  environment = process.env.NODE_ENV || "development",
  host = "127.0.0.1",
  rootDir = PROJECT_ROOT,
  logger = value => console.info(value)
} = {}) {
  if (environment !== "development") {
    throw new Error("Demo accounts cannot be enabled in production; configure a real authentication provider first");
  }
  if (!isLoopbackAddress(host)) {
    throw new Error("Demo accounts are restricted to a loopback bind address");
  }

  const root = await realpath(resolve(rootDir));
  const passwordHash = createPasswordHasher();
  const accounts = new Map();
  for (const account of SEED_USERS) {
    const salt = randomBytes(16);
    const hash = await passwordHash(account.password, salt);
    accounts.set(account.username, {
      user: { id: account.id, username: account.username, role: account.role, displayName: account.displayName },
      employeeNumberKey: account.employeeNumberKey || null,
      salt,
      hash
    });
  }
  const dummySalt = randomBytes(16);
  const dummyHash = await passwordHash(newToken(), dummySalt);
  const dummyRecord = { salt: dummySalt, hash: dummyHash };
  const sessions = new Map();
  const failures = new Map();
  const registrationAttempts = new Map();
  const registrationRequests = new Map();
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

  const sessionResponse = (response, user, csrfToken) => {
    appendCookies(response, [cookieString(csrfCookieName, csrfToken, { secure: productionSecureCookies })]);
    sendJson(response, 200, { user, csrfToken });
  };

  const rateLimitFor = ip => {
    const record = failures.get(ip);
    if (!record || record.startedAt + LOGIN_WINDOW_MS <= Date.now()) {
      failures.delete(ip);
      return null;
    }
    return record;
  };

  const registrationRateLimitFor = ip => {
    const record = registrationAttempts.get(ip);
    if (!record || record.startedAt + REGISTRATION_WINDOW_MS <= Date.now()) {
      registrationAttempts.delete(ip);
      return null;
    }
    return record;
  };

  const safeRegistrationRequest = requestRecord => ({
    requestId: requestRecord.requestId,
    status: requestRecord.status,
    submittedAt: requestRecord.submittedAt,
    employeeNumber: requestRecord.employeeNumber,
    firstName: requestRecord.firstName,
    lastName: requestRecord.lastName,
    dateOfBirth: requestRecord.dateOfBirth,
    email: requestRecord.email,
    phone: requestRecord.phone
  });

  const hasExistingRegistrationIdentity = (username, employeeNumberKey) => {
    for (const account of accounts.values()) {
      if (account.user.username === username || account.employeeNumberKey === employeeNumberKey) return true;
    }
    for (const record of registrationRequests.values()) {
      if (record.status === "pending" && (record.email === username || record.employeeNumberKey === employeeNumberKey)) return true;
    }
    return false;
  };

  const validateRegistration = value => {
    const allowedFields = new Set(["employeeNumber", "firstName", "lastName", "dateOfBirth", "email", "phone", "password"]);
    if (Object.keys(value).some(key => !allowedFields.has(key))) return null;

    const cleanText = (candidate, maxLength) => typeof candidate === "string" && candidate === candidate.trim() &&
      candidate.length > 0 && candidate.length <= maxLength && !/[\u0000-\u001f\u007f]/u.test(candidate);
    const employeeNumber = value.employeeNumber;
    const firstName = value.firstName;
    const lastName = value.lastName;
    const dateOfBirth = value.dateOfBirth;
    const email = value.email;
    const phone = value.phone === undefined || value.phone === "" ? null : value.phone;
    const password = value.password;
    const parsedDate = typeof dateOfBirth === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(dateOfBirth)
      ? new Date(`${dateOfBirth}T00:00:00.000Z`)
      : null;

    if (!cleanText(employeeNumber, 50) || !cleanText(firstName, 100) || !cleanText(lastName, 100) ||
        !parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dateOfBirth ||
        parsedDate.getTime() > Date.now() ||
        !cleanText(email, 100) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) ||
        (phone !== null && !cleanText(phone, 50)) || typeof password !== "string" ||
        [...password].length < 12 || [...password].length > 128 || Buffer.byteLength(password) > 1024) return null;

    return {
      employeeNumber,
      employeeNumberKey: employeeNumber.toLocaleUpperCase("en-US"),
      firstName,
      lastName,
      dateOfBirth,
      email: email.toLowerCase(),
      phone,
      password
    };
  };

  const route = async (request, response) => {
    setSecurityHeaders(response, request);
    if (!requestHasValidHost(request, server, host)) {
      sendText(response, 421, "Misdirected request");
      return;
    }

    let url;
    try {
      url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    } catch {
      sendText(response, 400, "Bad request");
      return;
    }

    if (url.pathname === "/api/auth/session") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
        return;
      }

      const current = getSession(request);
      if (current) {
        sessionResponse(response, current.session.user, current.session.csrfToken);
        return;
      }

      const cookies = parseCookies(request.headers.cookie);
      let csrfToken = sessionCookieValue(cookies, csrfCookieName);
      if (!csrfToken) csrfToken = newToken();
      appendCookies(response, [cookieString(csrfCookieName, csrfToken, { secure: productionSecureCookies, maxAge: CSRF_TTL_SECONDS })]);
      sendJson(response, 401, { csrfToken });
      return;
    }

    if (url.pathname === "/api/registration-requests") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" });
        return;
      }
      if (!hasSameOrigin(request)) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
      }

      const cookies = parseCookies(request.headers.cookie);
      const currentSession = getSession(request);
      const storedCsrf = currentSession?.session.csrfToken ?? sessionCookieValue(cookies, csrfCookieName);
      if (!safeTokenMatch(storedCsrf, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
      }

      const ip = request.socket.remoteAddress || "unknown";
      const limit = registrationRateLimitFor(ip);
      if (limit?.attempts >= REGISTRATION_REQUEST_LIMIT) {
        logAuthEvent("registration_request_throttled", request);
        sendJson(response, 429, { error: "Too many registration requests" }, {
          "Retry-After": String(Math.max(1, Math.ceil((limit.startedAt + REGISTRATION_WINDOW_MS - Date.now()) / 1000)))
        });
        return;
      }
      const now = Date.now();
      registrationAttempts.set(ip, limit ? { ...limit, attempts: limit.attempts + 1 } : { startedAt: now, attempts: 1 });

      const parsed = await readJsonBody(request);
      if (parsed.error) {
        sendJson(response, parsed.error, {
          error: parsed.error === 415 ? "Content-Type must be application/json" : parsed.error === 413 ? "Request body too large" : "Invalid JSON body"
        });
        return;
      }

      const registration = validateRegistration(parsed.value);
      if (!registration) {
        sendJson(response, 400, { error: "Invalid registration details" });
        return;
      }

      const salt = randomBytes(16);
      let hash;
      try {
        hash = await passwordHash(registration.password, salt);
      } catch (error) {
        if (error.code === "AUTH_BUSY") {
          sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" });
          return;
        }
        throw error;
      }

      const requestId = randomBytes(24).toString("base64url");
      const receipt = { requestId, status: "pending" };
      if (hasExistingRegistrationIdentity(registration.email, registration.employeeNumberKey)) {
        logAuthEvent("registration_request_received", request, { requestId });
        sendJson(response, 202, receipt);
        return;
      }
      if (registrationRequests.size >= MAX_REGISTRATION_REQUESTS) {
        sendJson(response, 503, { error: "Registration review is temporarily unavailable" }, { "Retry-After": "60" });
        return;
      }

      const { password: _password, ...applicantFields } = registration;
      registrationRequests.set(requestId, {
        ...applicantFields,
        requestId,
        status: "pending",
        submittedAt: new Date(now).toISOString(),
        salt,
        hash
      });
      logAuthEvent("registration_request_received", request, { requestId });
      sendJson(response, 202, receipt);
      return;
    }

    const registrationAdminList = url.pathname === "/api/admin/registration-requests";
    const registrationReview = url.pathname.match(/^\/api\/admin\/registration-requests\/([^/]+)\/(approve|reject)$/u);
    if (registrationAdminList || registrationReview) {
      const expectedMethod = registrationAdminList ? "GET" : "POST";
      if (request.method !== expectedMethod) {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod });
        return;
      }

      const current = getSession(request);
      if (!current) {
        sendJson(response, 401, { error: "Authentication required" });
        return;
      }
      if (current.session.user.role !== "admin") {
        sendJson(response, 403, { error: "Forbidden" });
        return;
      }

      if (registrationAdminList) {
        const requests = [...registrationRequests.values()]
          .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt))
          .map(safeRegistrationRequest);
        sendJson(response, 200, { requests });
        return;
      }

      if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
      }

      const [, requestId, decision] = registrationReview;
      const registration = registrationRequests.get(requestId);
      if (!registration || registration.status !== "pending") {
        sendJson(response, 404, { error: "Registration request not found" });
        return;
      }

      if (decision === "approve") {
        const verification = await readJsonBody(request);
        if (verification.error || Object.keys(verification.value).length !== 1 ||
            verification.value.verifiedAgainstHrRecord !== true) {
          sendJson(response, 400, { error: "HR record verification is required" });
          return;
        }
        const usernameConflict = accounts.has(registration.email);
        const employeeNumberConflict = [...accounts.values()].some(account => account.employeeNumberKey === registration.employeeNumberKey);
        if (usernameConflict || employeeNumberConflict) {
          sendJson(response, 409, { error: "Registration request cannot be approved" });
          return;
        }
        accounts.set(registration.email, {
          user: {
            id: `registration-${registration.requestId}`,
            username: registration.email,
            role: "employee",
            displayName: `${registration.firstName} ${registration.lastName}`,
            employeeNumber: registration.employeeNumber
          },
          employeeNumberKey: registration.employeeNumberKey,
          salt: registration.salt,
          hash: registration.hash
        });
        registration.status = "approved";
        delete registration.salt;
        delete registration.hash;
      } else {
        registration.status = "rejected";
        delete registration.salt;
        delete registration.hash;
      }

      logAuthEvent(`registration_request_${decision === "approve" ? "approved" : "rejected"}`, request, {
        requestId,
        role: current.session.user.role,
        actorId: current.session.user.id
      });
      sendJson(response, 200, { requestId, status: registration.status });
      return;
    }

    if (url.pathname === "/api/auth/login") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" });
        return;
      }
      if (!hasSameOrigin(request)) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
      }

      const cookies = parseCookies(request.headers.cookie);
      const currentSession = getSession(request);
      const storedCsrf = currentSession?.session.csrfToken ?? sessionCookieValue(cookies, csrfCookieName);
      if (!safeTokenMatch(storedCsrf, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
      }

      const ip = request.socket.remoteAddress || "unknown";
      const limit = rateLimitFor(ip);
      if (limit?.attempts >= LOGIN_FAILURE_LIMIT) {
        logAuthEvent("login_throttled", request);
        sendJson(response, 429, { error: "Too many login attempts" }, { "Retry-After": String(Math.max(1, Math.ceil((limit.startedAt + LOGIN_WINDOW_MS - Date.now()) / 1000))) });
        return;
      }

      const parsed = await readJsonBody(request);
      if (parsed.error) {
        sendJson(response, parsed.error, { error: parsed.error === 415 ? "Content-Type must be application/json" : parsed.error === 413 ? "Request body too large" : "Invalid JSON body" });
        return;
      }
      const { username, password } = parsed.value;
      if (typeof username !== "string" || typeof password !== "string" || username.length > 128 || password.length > 1024) {
        sendJson(response, 400, { error: "Username and password are required" });
        return;
      }

      let normalizedUsername = username.trim().toLowerCase();
      if (!normalizedUsername) normalizedUsername = "\u0000";
      const account = accounts.get(normalizedUsername);
      const record = account || dummyRecord;
      let candidateHash;
      try {
        candidateHash = await passwordHash(password, record.salt);
      } catch (error) {
        if (error.code === "AUTH_BUSY") {
          sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" });
          return;
        }
        throw error;
      }
      const validPassword = timingSafeEqual(candidateHash, record.hash);
      if (!account || !validPassword) {
        const now = Date.now();
        const currentFailure = rateLimitFor(ip);
        failures.set(ip, currentFailure ? { ...currentFailure, attempts: currentFailure.attempts + 1 } : { startedAt: now, attempts: 1 });
        logAuthEvent("login_invalid_credentials", request, { username: normalizedUsername.slice(0, 128) });
        sendJson(response, 401, { error: "Invalid username or password" });
        return;
      }

      failures.delete(ip);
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
      return;
    }

    if (url.pathname === "/api/auth/logout") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" });
        return;
      }
      if (!hasSameOrigin(request)) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
      }

      const current = getSession(request);
      if (!current || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return;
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
      return;
    }

    const rolePaths = new Map([["/employee", "employee"], ["/rh", "hr"], ["/admin", "admin"]]);
    if (rolePaths.has(url.pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendText(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
        return;
      }
      const current = getSession(request);
      if (!current) {
        response.writeHead(302, { Location: "/", "Content-Length": "0" });
        response.end();
        return;
      }
      if (current.session.user.role !== rolePaths.get(url.pathname)) {
        sendText(response, 403, "Forbidden");
        return;
      }
      const indexPath = resolve(root, "index.html");
      const contents = await readFile(indexPath);
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": contents.length });
      response.end(request.method === "HEAD" ? undefined : contents);
      return;
    }

    if (url.pathname === "/") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendText(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
        return;
      }
      const indexPath = resolve(root, "index.html");
      const contents = await readFile(indexPath);
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": contents.length });
      response.end(request.method === "HEAD" ? undefined : contents);
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    const relativeFile = PUBLIC_FILES.get(url.pathname);
    if (!relativeFile || (request.method !== "GET" && request.method !== "HEAD")) {
      sendText(response, request.method === "GET" || request.method === "HEAD" ? 404 : 405, request.method === "GET" || request.method === "HEAD" ? "Not found" : "Method not allowed");
      return;
    }

    const filePath = resolve(root, relativeFile);
    if (!isWithinRoot(root, filePath)) {
      sendText(response, 404, "Not found");
      return;
    }
    try {
      const actualPath = await realpath(filePath);
      if (!isWithinRoot(root, actualPath)) {
        sendText(response, 404, "Not found");
        return;
      }
      const fileStat = await stat(actualPath);
      if (!fileStat.isFile()) {
        sendText(response, 404, "Not found");
        return;
      }
      response.writeHead(200, {
        "Content-Type": CONTENT_TYPES.get(extname(actualPath).toLowerCase()) || "application/octet-stream",
        "Content-Length": fileStat.size
      });
      if (request.method === "HEAD") response.end();
      else response.end(await readFile(actualPath));
    } catch {
      sendText(response, 404, "Not found");
    }
  };

  const server = createServer((request, response) => {
    route(request, response).catch(error => {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      setSecurityHeaders(response, request);
      sendJson(response, 500, { error: "Internal server error" });
    });
  });

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) if (session.expiresAt <= now) sessions.delete(token);
    for (const [ip, record] of failures) if (record.startedAt + LOGIN_WINDOW_MS <= now) failures.delete(ip);
  }, 60 * 1000);
  cleanup.unref();
  server.once("close", () => clearInterval(cleanup));
  return server;
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be an integer between 0 and 65535");
  const server = await createPortalServer({ environment: process.env.NODE_ENV || "development", host });
  server.listen(port, host, () => console.log(`Portal server listening at http://${host}:${server.address().port}`));
}
