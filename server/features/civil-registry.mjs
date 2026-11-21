import { appendAudit } from "../db/audit.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { consumeRateLimit } from "../db/rate-limits.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { registryFields } from "../lib/civil-registry-proof.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { denyRequest } from "../lib/security-events.mjs";
import { isValidNin } from "../../src/features/hr/career-field-validation.js";

const lookupPath = "/api/hr/civil-registry/lookup";
const permission = "employees.manage";
const lookupWindowMs = 60_000;
const lookupLimit = 10;
const demoIds = new Set(["hr", "limited-hr"]);
const demoUsernames = new Set(["rh@example.com", "limited.rh@example.com"]);
const denied = { status: 403, outcome: "authorization_revoked" };
const unavailable = { status: 503, outcome: "unavailable" };
const errors = { 403: "Forbidden", 404: "CIVIL_REGISTRY_NOT_FOUND", 503: "Service temporarily unavailable" };

function namedHr(session) {
  const { user, userId, employeeId } = session;
  return user?.role === "hr" && Number.isSafeInteger(userId) && userId > 0 &&
    Number.isSafeInteger(employeeId) && employeeId > 0 && !demoIds.has(user.id) &&
    typeof user.username === "string" && user.username.trim() !== "" &&
    !demoUsernames.has(user.username.trim().toLowerCase());
}

async function lookupIdentity(registry, nin) {
  try {
    const record = await registry.lookup(nin);
    if (!record || !Object.hasOwn(record, "nin") || record.nin !== nin) {
      return { status: 503, outcome: "invalid_response" };
    }
    const identity = Object.fromEntries(registryFields.filter(field => Object.hasOwn(record, field))
      .map(field => [field, record[field]]));
    return { status: 200, outcome: "delivered", identity };
  } catch (error) {
    if (error?.code === "CIVIL_REGISTRY_NOT_FOUND") return { status: 404, outcome: "not_found" };
    if (error?.code === "CIVIL_REGISTRY_INVALID_RESPONSE") return { status: 503, outcome: "invalid_response" };
    return unavailable;
  }
}

export function createCivilRegistryFeature(auth, pool, registry, proof) {
  const lookupAuth = {
    getSession: (...args) => auth.getSession(...args),
    hasPermission: (current, code) => namedHr(current.session) && auth.hasPermission(current, code)
  };

  return { async handle(request, response, pathname) {
    if (pathname !== lookupPath) return false;
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      await denyRequest(pool, request, response, 401, { error: "Authentication required" }); return true;
    }
    if (!lookupAuth.hasPermission(current, permission)) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    if (!registry || !proof) {
      sendJson(response, 503, { error: errors[503] }); return true;
    }

    try {
      const { search, hash } = new URL(request.url, "http://localhost");
      const { value, error } = await readJsonBody(request, 1024);
      const nin = value?.nin;
      if (error || search || hash || Object.keys(value).length !== 1 || !Object.hasOwn(value, "nin") || !isValidNin(nin)) {
        sendJson(response, error || 400, { error: "Invalid lookup request" }); return true;
      }

      const { userId } = current.session;
      const limit = await consumeRateLimit(pool, "CIVIL_REGISTRY", `account:${userId}`, lookupWindowMs, lookupLimit);
      if (!limit.allowed) {
        sendJson(response, 429, { error: "Too many requests" }, { "Retry-After": String(limit.retryAfter) }); return true;
      }
      const authorize = mutationAuthorizer(lookupAuth, request, current, permission);
      const actor = { userId, ip: request.socket.remoteAddress || null, entityType: "CIVIL_REGISTRY_LOOKUP" };
      const admitted = await inTransaction(pool, async db => {
        if (!await authorize(db)) return false;
        await appendAudit(db, { ...actor, action: "OTHER", description: "Civil registry lookup attempted" });
        return true;
      });
      if (!admitted) {
        sendJson(response, 403, { error: errors[403] }); return true;
      }

      // The attempt commits before dispatch. Hold no database locks during the registry call.
      const lookup = await lookupIdentity(registry, nin);
      const result = await inTransaction(pool, async db => {
        let delivery = await authorize(db) ? lookup : denied;
        let token;
        if (delivery.identity) {
          try { token = proof.issue(current.key, delivery.identity); } catch { token = null; }
          if (typeof token !== "string" || token === "") delivery = unavailable;
        }
        await appendAudit(db, { ...actor, action: "READ", status: delivery.status === 200 ? "SUCCESS" : "FAILED",
          description: "Civil registry lookup completed", newValues: { outcome: delivery.outcome } });
        return { ...delivery, token };
      });
      if (result.status === 200) {
        sendJson(response, 200, { identity: result.identity, proof: result.token }, { "Cache-Control": "no-store" });
      } else {
        sendJson(response, result.status, { error: errors[result.status] });
      }
    } catch {
      sendJson(response, 503, { error: errors[503] });
    }
    return true;
  } };
}
