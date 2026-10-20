import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { sendJson, hasSameOrigin, readJsonBody } from "../lib/http.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { accountCandidates, createManagedAccount } from "../db/admin-accounts.mjs";
import { requestListQuery } from "../lib/request-list-query.mjs";

export function createAccessHandler(auth, db) {
  return async (request, response, pathname) => {
    const candidates = pathname === "/api/admin/users/employees";
    if (pathname !== "/api/admin/users" && !candidates) return false;
    if (!["GET", ...(candidates ? [] : ["POST"])].includes(request.method)) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: candidates ? "GET" : "GET, POST" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      await denyRequest(db, request, response, 401, { error: "Authentication required" }, current);
      return true;
    }
    if (current.session.user.role !== "admin" || !auth.hasPermission(current, candidates || request.method === "POST" ? "users.manage" : "users.view")) {
      await denyRequest(db, request, response, 403, { error: "Forbidden" }, current);
      return true;
    }
    const actor = { userId: current.session.userId, ip: request.socket.remoteAddress || null };
    if (request.method === "POST") {
      if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
        await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
      }
      const parsed = await readJsonBody(request);
      if (parsed.error || Object.keys(parsed.value).some(key => !["username", "password", "employeeId", "role", "expectedCivilVersion"].includes(key))) {
        sendJson(response, parsed.error || 400, { error: "Invalid account" }); return true;
      }
      try {
        const { status, ...body } = await createManagedAccount(db, parsed.value, { ...actor, passwordHash: auth.passwordHash,
          authorize: async connection => {
            const fresh = await auth.getSession(request, connection);
            return fresh?.session.userId === actor.userId && fresh.session.user.role === "admin" && auth.hasPermission(fresh, "users.manage");
          } });
        sendJson(response, status, body);
      } catch (error) { sendServiceFailure(response, error); }
      return true;
    }
    const query = requestListQuery(request.url, "account");
    if (!query) { sendJson(response, 400, { error: "Invalid list filters" }); return true; }
    if (candidates) {
      if (query.role) { sendJson(response, 400, { error: "Invalid list filters" }); return true; }
      sendJson(response, 200, await accountCandidates(db, { ...actor, q: query.q, page: query.page })); return true;
    }
    sendJson(response, 200, await auth.listUsers({ userId: current.session.userId,
      ip: request.socket.remoteAddress || null, entityType: "USER_LIST" }, query));
    return true;
  };
}
