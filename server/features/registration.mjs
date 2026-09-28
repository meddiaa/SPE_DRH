import { randomBytes } from "node:crypto";
import { parseCookies, safeTokenMatch, sessionCookieValue } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";

const REGISTRATION_WINDOW_MS = 15 * 60 * 1000;
const REGISTRATION_REQUEST_LIMIT = 8;
const MAX_REGISTRATION_REQUESTS = 1000;

const safeRegistrationRequest = requestRecord => ({
  requestId: requestRecord.requestId,
  status: requestRecord.status,
  submittedAt: requestRecord.submittedAt,
  employeeNumber: requestRecord.employeeNumber,
  firstName: requestRecord.firstName,
  lastName: requestRecord.lastName,
  dateOfBirth: requestRecord.dateOfBirth,
  email: requestRecord.email,
  phone: requestRecord.phone,
  roleId: requestRecord.roleId || null,
  ...(requestRecord.status === "rejected" ? { rejectionReason: requestRecord.rejectionReason } : {})
});

function validateRegistration(value) {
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
}

export function createRegistrationFeature(auth, access) {
  const registrationAttempts = new Map();
  const registrationRequests = new Map();
  const latestRequestByEmail = new Map();

  const registrationRateLimitFor = ip => {
    const record = registrationAttempts.get(ip);
    if (!record || record.startedAt + REGISTRATION_WINDOW_MS <= Date.now()) {
      registrationAttempts.delete(ip);
      return null;
    }
    return record;
  };

  const hasExistingRegistrationIdentity = (username, employeeNumberKey) => {
    if (auth.hasAccountIdentity(username, employeeNumberKey)) return true;
    for (const record of registrationRequests.values()) {
      if (record.status === "pending" && (record.email === username || record.employeeNumberKey === employeeNumberKey)) return true;
    }
    return false;
  };

  async function handle(request, response, pathname) {
    if (pathname === "/api/registration-requests") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" });
        return true;
      }
      if (!hasSameOrigin(request)) {
        sendJson(response, 403, { error: "Request verification failed" });
        return true;
      }

      const cookies = parseCookies(request.headers.cookie);
      const currentSession = auth.getSession(request);
      const storedCsrf = currentSession?.session.csrfToken ?? sessionCookieValue(cookies, auth.csrfCookieName);
      if (!safeTokenMatch(storedCsrf, request.headers["x-csrf-token"])) {
        sendJson(response, 403, { error: "Request verification failed" });
        return true;
      }

      const ip = request.socket.remoteAddress || "unknown";
      const limit = registrationRateLimitFor(ip);
      if (limit?.attempts >= REGISTRATION_REQUEST_LIMIT) {
        auth.logAuthEvent("registration_request_throttled", request);
        sendJson(response, 429, { error: "Too many registration requests" }, {
          "Retry-After": String(Math.max(1, Math.ceil((limit.startedAt + REGISTRATION_WINDOW_MS - Date.now()) / 1000)))
        });
        return true;
      }
      const now = Date.now();
      registrationAttempts.set(ip, limit ? { ...limit, attempts: limit.attempts + 1 } : { startedAt: now, attempts: 1 });

      const parsed = await readJsonBody(request);
      if (parsed.error) {
        sendJson(response, parsed.error, {
          error: parsed.error === 415 ? "Content-Type must be application/json" : parsed.error === 413 ? "Request body too large" : "Invalid JSON body"
        });
        return true;
      }

      const registration = validateRegistration(parsed.value);
      if (!registration) {
        sendJson(response, 400, { error: "Invalid registration details" });
        return true;
      }

      const salt = randomBytes(16);
      let hash;
      try {
        hash = await auth.passwordHash(registration.password, salt);
      } catch (error) {
        if (error.code === "AUTH_BUSY") {
          sendJson(response, 503, { error: "Authentication is busy; retry shortly" }, { "Retry-After": "1" });
          return true;
        }
        throw error;
      }

      const requestId = randomBytes(24).toString("base64url");
      const receipt = { requestId, status: "pending" };
      if (hasExistingRegistrationIdentity(registration.email, registration.employeeNumberKey)) {
        auth.logAuthEvent("registration_request_received", request, { requestId });
        sendJson(response, 202, receipt);
        return true;
      }
      if (registrationRequests.size >= MAX_REGISTRATION_REQUESTS) {
        sendJson(response, 503, { error: "Registration review is temporarily unavailable" }, { "Retry-After": "60" });
        return true;
      }

      const { password: _password, ...applicantFields } = registration;
      const previous = registrationRequests.get(latestRequestByEmail.get(registration.email));
      if (previous?.status === "rejected") {
        delete previous.salt;
        delete previous.hash;
      }
      registrationRequests.set(requestId, {
        ...applicantFields,
        requestId,
        status: "pending",
        submittedAt: new Date(now).toISOString(),
        salt,
        hash
      });
      latestRequestByEmail.set(registration.email, requestId);
      auth.logAuthEvent("registration_request_received", request, { requestId });
      sendJson(response, 202, receipt);
      return true;
    }

    const registrationAdminList = pathname === "/api/admin/registration-requests";
    const registrationReview = pathname.match(/^\/api\/admin\/registration-requests\/([^/]+)\/(approve|reject)$/u);
    if (!registrationAdminList && !registrationReview) return false;

    const expectedMethod = registrationAdminList ? "GET" : "POST";
    if (request.method !== expectedMethod) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod });
      return true;
    }

    const current = auth.getSession(request);
    if (!current) {
      sendJson(response, 401, { error: "Authentication required" });
      return true;
    }
    if (!auth.hasPermission(current, "accounts.review")) {
      sendJson(response, 403, { error: "Forbidden" });
      return true;
    }

    if (registrationAdminList) {
      const requests = [...registrationRequests.values()]
        .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt))
        .map(safeRegistrationRequest);
      sendJson(response, 200, { requests });
      return true;
    }

    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      sendJson(response, 403, { error: "Request verification failed" });
      return true;
    }

    const [, requestId, decision] = registrationReview;
    const registration = registrationRequests.get(requestId);
    if (!registration || registration.status !== "pending") {
      sendJson(response, 404, { error: "Registration request not found" });
      return true;
    }

    if (decision === "approve") {
      const verification = await readJsonBody(request);
      if (verification.error || Object.keys(verification.value).length !== 2 ||
          verification.value.verifiedAgainstHrRecord !== true ||
          typeof verification.value.roleId !== "string" || !access.getRole(verification.value.roleId)) {
        sendJson(response, 400, { error: "HR record verification and a valid role are required" });
        return true;
      }
      if (!auth.addApprovedEmployee(registration, verification.value.roleId)) {
        sendJson(response, 409, { error: "Registration request cannot be approved" });
        return true;
      }
      registration.status = "approved";
      registration.roleId = verification.value.roleId;
      delete registration.salt;
      delete registration.hash;
    } else {
      const details = await readJsonBody(request);
      const reason = details.value?.reason;
      if (details.error || Object.keys(details.value).length !== 1 ||
          typeof reason !== "string" || reason !== reason.trim() ||
          [...reason].length < 5 || [...reason].length > 500 ||
          /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(reason)) {
        sendJson(response, 400, { error: "A rejection reason is required" });
        return true;
      }
      registration.status = "rejected";
      registration.rejectionReason = reason;
    }

    auth.logAuthEvent(`registration_request_${decision === "approve" ? "approved" : "rejected"}`, request, {
      requestId,
      ...(decision === "approve" ? { assignedRoleId: registration.roleId } : {}),
      role: current.session.user.role,
      actorId: current.session.user.id
    });
    sendJson(response, 200, { requestId, status: registration.status });
    return true;
  }

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of registrationAttempts) {
      if (record.startedAt + REGISTRATION_WINDOW_MS <= now) registrationAttempts.delete(ip);
    }
  }, 60 * 1000);
  cleanup.unref();

  return {
    handle,
    loginCandidate: username => {
      const registration = registrationRequests.get(latestRequestByEmail.get(username));
      return registration && ["pending", "rejected"].includes(registration.status) ? registration : null;
    },
    dispose: () => clearInterval(cleanup)
  };
}
