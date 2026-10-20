import { appendAudit } from "../db/audit.mjs";
import { sendJson } from "./http.mjs";
import { createHash } from "node:crypto";
import { requestId } from "./request-context.mjs";

const denialLimits = new WeakMap();
const resources = new Set(["admin", "hr", "employee", "employees", "users", "auth", "document-requests", "leave-requests",
  "documents", "notifications", "catalog", "leave-types", "activity", "career-records", "career-history", "career-references",
  "personnel", "payroll", "profile", "form-references", "career-supplements"]);

function admitDenial(db, key) {
  const now = Date.now();
  let state = denialLimits.get(db);
  if (!state || state.until <= now) {
    const suppressed = state?.suppressed || 0;
    state = { until: now + 60000, count: 0, keys: new Map(), suppressed };
    denialLimits.set(db, state);
  }
  const count = state.keys.get(key) || 0;
  if (state.count >= 120 || count >= 4) { state.suppressed++; return null; }
  state.count++; state.keys.set(key, count + 1);
  const suppressed = state.suppressed; state.suppressed = 0;
  return { suppressed };
}

// Never store bodies, query strings, credentials, cookies or decrypted records.
// Successful business mutations retain their own mandatory transactional audits.
export async function denyRequest(db, request, response, status, body, current = null) {
  const pathname = new URL(request.url || "/", "http://localhost").pathname;
  const segments = pathname.split("/").filter(Boolean);
  const routeSegments = ["api", resources.has(segments[1]) ? segments[1] : "unknown"];
  if (["admin", "hr", "employee"].includes(segments[1]) && resources.has(segments[2])) routeSegments.push(segments[2]);
  const resource = `/${routeSegments.join("/")}`;
  const quotaKey = createHash("sha256").update(JSON.stringify([current?.session?.userId ?? null,
    request.socket.remoteAddress || null, request.method, status, resource])).digest("hex");
  const admission = admitDenial(db, quotaKey);
  if (!admission) { sendJson(response, status, body); return; }
  try {
    await appendAudit(db, {
      userId: current?.session?.userId ?? null,
      action: "OTHER", entityType: "SECURITY_EVENT", status: "FAILED",
      ip: request.socket.remoteAddress || null,
      description: status === 401 ? "Unauthenticated API access denied" : "API authorization or request verification denied",
      newValues: { httpStatus: status, method: request.method, resource,
        ...(admission.suppressed ? { coalescedDenials: admission.suppressed } : {}) }
    });
  } catch {
    // Failure to record a denied attempt never grants access. Keep a sanitized
    // operational signal even if the database itself is unavailable.
    console.error(JSON.stringify({ event: "security_denial_audit_unavailable", httpStatus: status }));
  }
  sendJson(response, status, body);
}

export function serviceError(error) {
  return error?.message === "Queue limit reached." ||
    ["DB_ACQUIRE_TIMEOUT", "DB_QUERY_TIMEOUT", "DB_TRANSACTION_TIMEOUT", "DB_CONNECTION_CLOSED",
      "ER_QUERY_TIMEOUT", "ER_STATEMENT_TIMEOUT", "ER_LOCK_WAIT_TIMEOUT", "ER_LOCK_DEADLOCK", "ETIMEDOUT", "ECONNREFUSED", "PROTOCOL_CONNECTION_LOST"].includes(error?.code);
}

export function sendServiceFailure(response, error, publicMessage = "Internal server error") {
  const busy = serviceError(error);
  console.error(JSON.stringify({ event: "service_operation_failed", requestId: requestId(),
    code: busy ? "SERVICE_BUSY" : "INTERNAL_ERROR" }));
  sendJson(response, busy ? 503 : 500, { error: busy ? "Service temporarily unavailable" : publicMessage },
    busy ? { "Retry-After": "1" } : {});
}
