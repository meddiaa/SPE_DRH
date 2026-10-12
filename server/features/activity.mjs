import { sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { listActivity } from "../db/activity.mjs";

export function createActivityFeature(auth, pool) {
  async function handle(request, response, pathname) {
    if (pathname !== "/api/activity") return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      sendJson(response, 401, { error: "Authentication required" });
      return true;
    }
    const role = current.session.user?.role;
    const permission = role === "admin" ? "audit.view" : role === "hr" ? "history.view" : null;
    if (!permission || !auth.hasPermission(current, permission)) {
      sendJson(response, 403, { error: "Forbidden" });
      return true;
    }

    const params = new URL(request.url, "http://localhost").searchParams;
    const pageText = params.get("page") || "1";
    if (!/^[1-9]\d{0,4}$/u.test(pageText) || params.getAll("page").length > 1 ||
        [...params.keys()].some(key => key !== "page")) {
      sendJson(response, 400, { error: "Invalid page" });
      return true;
    }
    const activity = await inTransaction(pool, db => listActivity(db, {
      role, page: Number(pageText), userId: current.session.userId,
      ip: request.socket.remoteAddress || null
    }));
    sendJson(response, 200, activity);
    return true;
  }
  return { handle };
}
