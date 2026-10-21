import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { auditedRead } from "../db/read-audit.mjs";
import { listPaperNotifications, markPaperNotificationRead } from "../db/paper-notifications.mjs";

export function createNotificationFeature(auth, pool) {
  async function handle(request, response, pathname) {
    const readRoute = /^\/api\/notifications\/[^/]+\/read$/u.test(pathname);
    if (pathname !== "/api/notifications" && !readRoute) return false;
    const match = /^\/api\/notifications\/([^/]+)\/read$/u.exec(pathname);
    if (request.method !== (match ? "POST" : "GET")) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: match ? "POST" : "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user?.role !== "employee" || !current.session.employeeId ||
        !auth.hasPermission(current, "requests.view_own")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const userId = current.session.userId;
    const employeeId = current.session.employeeId;
    const ip = request.socket.remoteAddress || null;
    if (!match) {
      const inbox = await auditedRead(pool, { userId, ip, entityType: "PAPER_NOTIFICATION_LIST", entityId: employeeId },
        db => listPaperNotifications(db, employeeId));
      sendJson(response, 200, inbox);
      return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    if (!/^\d+$/u.test(match[1])) { sendJson(response, 404, { error: "Not found" }); return true; }
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id < 1) { sendJson(response, 404, { error: "Not found" }); return true; }
    const parsed = await readJsonBody(request);
    if (parsed.error || Object.keys(parsed.value).length !== 0) {
      sendJson(response, 400, { error: "Invalid notification update" }); return true;
    }
    const notification = await inTransaction(pool, db => markPaperNotificationRead(db, { id, employeeId, userId, ip,
      authorize: mutationAuthorizer(auth, request, current, "requests.view_own") }));
    if (notification?.status === 403) { sendJson(response, 403, { error: "Forbidden" }); return true; }
    sendJson(response, notification ? 200 : 404, notification ? { notification } : { error: "Not found" });
    return true;
  }
  return { handle };
}
