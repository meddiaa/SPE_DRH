import { denyRequest } from "../lib/security-events.mjs";
import { sendJson } from "../lib/http.mjs";
import { requestListQuery } from "../lib/request-list-query.mjs";

export function createAccessHandler(auth, db) {
  return async (request, response, pathname) => {
    if (pathname !== "/api/admin/users") return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      await denyRequest(db, request, response, 401, { error: "Authentication required" }, current);
      return true;
    }
    if (current.session.user.role !== "admin" || !auth.hasPermission(current, "users.view")) {
      await denyRequest(db, request, response, 403, { error: "Forbidden" }, current);
      return true;
    }
    const query = requestListQuery(request.url, "account");
    if (!query) { sendJson(response, 400, { error: "Invalid list filters" }); return true; }
    sendJson(response, 200, await auth.listUsers({ userId: current.session.userId,
      ip: request.socket.remoteAddress || null, entityType: "USER_LIST" }, query));
    return true;
  };
}
