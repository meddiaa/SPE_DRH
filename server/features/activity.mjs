import { denyRequest } from "../lib/security-events.mjs";
import { sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { listActivity } from "../db/activity.mjs";

const actions = new Set(["LOGIN", "LOGOUT", "CREATE", "READ", "UPDATE", "DELETE", "APPROVE", "REJECT", "GENERATE_DOCUMENT", "OTHER"]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/u;

function validDate(value) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function createActivityFeature(auth, pool) {
  async function handle(request, response, pathname) {
    if (pathname !== "/api/activity") return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current);
      return true;
    }
    const role = current.session.user?.role;
    const permission = role === "admin" ? "audit.view" : role === "hr" ? "history.view" : null;
    if (!permission || !auth.hasPermission(current, permission)) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current);
      return true;
    }

    const params = new URL(request.url, "http://localhost").searchParams;
    const allowed = new Set(["page", "q", "action", "from", "to", "status"]);
    const pageText = params.get("page") || "1";
    const single = key => params.getAll(key).length <= 1;
    const raw = Object.fromEntries(["q", "action", "from", "to", "status"].map(key => [key, params.get(key) || ""]));
    const filters = { q: raw.q.trim(), action: raw.action, from: raw.from, to: raw.to, status: raw.status };
    const badFilter = role !== "admin" && Object.values(filters).some(Boolean) ||
      filters.q.length > 100 || (filters.action && !actions.has(filters.action)) ||
      (filters.status && !["SUCCESS", "FAILED"].includes(filters.status)) ||
      (filters.from && !validDate(filters.from)) || (filters.to && !validDate(filters.to)) ||
      (filters.from && filters.to && filters.from > filters.to);
    if (!/^[1-9]\d{0,4}$/u.test(pageText) || [...params.keys()].some(key => !allowed.has(key)) ||
        [...allowed].some(key => !single(key)) || badFilter) {
      sendJson(response, 400, { error: "Invalid activity filters" });
      return true;
    }
    const activity = await inTransaction(pool, db => listActivity(db, {
      role, page: Number(pageText), filters, userId: current.session.userId,
      ip: request.socket.remoteAddress || null
    }));
    sendJson(response, 200, activity);
    return true;
  }
  return { handle };
}
