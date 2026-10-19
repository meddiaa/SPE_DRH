import { sendJson } from "../lib/http.mjs";
import { denyRequest } from "../lib/security-events.mjs";
import { auditedRead } from "../db/read-audit.mjs";

export function createHealthFeature(db, protection, { auth, metrics } = {}) {
  let cached, checkedAt = 0, checking;
  return { async handle(request, response, pathname) {
    const operational = pathname === "/api/admin/health";
    if (!operational && pathname !== "/health/live" && pathname !== "/health/ready") return false;
    if (request.method !== "GET") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" }); return true; }
    if (operational) {
      const current = await auth?.getSession(request);
      if (!current || current.session.user.role !== "admin" || !auth.hasPermission(current, "audit.view")) {
        await denyRequest(db, request, response, current ? 403 : 401, { error: "Access denied" }, current); return true;
      }
      const result = await auditedRead(db, { userId: current.session.userId, ip: request.socket.remoteAddress || null,
        entityType: "SERVICE_HEALTH" }, async () => metrics());
      sendJson(response, 200, result); return true;
    }
    if (pathname === "/health/live") { sendJson(response, 200, { status: "live" }); return true; }
    if (!cached || Date.now() - checkedAt >= 1000) {
      checking ??= (async () => {
        let ready = false;
        try { if (protection) { await db.query("SELECT 1"); ready = true; } }
        catch { /* Public health never returns keys, DB details or configuration. */ }
        cached = ready ? { code: 200, status: "ready" } : { code: 503, status: "unavailable" };
        checkedAt = Date.now();
      })().finally(() => { checking = null; });
      await checking;
    }
    sendJson(response, cached.code, { status: cached.status }, cached.code === 503 ? { "Retry-After": "1" } : {});
    return true;
  } };
}
