import { denyRequest } from "../lib/security-events.mjs";
import { sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { appendAudit } from "../db/audit.mjs";

export function createEmployeeProfileFeature(auth, pool) {
  async function handle(request, response, pathname) {
    if (pathname !== "/api/employee/profile") return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    if (new URL(request.url, "http://localhost").search) {
      sendJson(response, 400, { error: "Invalid request" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current);
      return true;
    }
    const employeeId = Number(current.session.employeeId);
    if (current.session.user?.role !== "employee" || !Number.isSafeInteger(employeeId) || employeeId < 1) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current);
      return true;
    }

    const profile = await inTransaction(pool, async db => {
      const [rows] = await db.execute(`SELECT e.first_name, e.last_name, e.employee_number, d.name AS direction
        FROM employees e LEFT JOIN directions d ON d.direction_id = e.direction_id
        WHERE e.employee_id = ? LIMIT 1`, [employeeId]);
      if (!rows.length) return null;
      await appendAudit(db, { userId: current.session.userId, action: "READ", entityType: "EMPLOYEE_PROFILE",
        entityId: employeeId, ip: request.socket.remoteAddress || null,
        description: "Employee profile read" });
      const row = rows[0];
      return { name: [row.first_name, row.last_name].filter(Boolean).join(" "),
        number: row.employee_number, direction: row.direction || "—" };
    });
    sendJson(response, profile ? 200 : 404, profile ? { profile } : { error: "Not found" });
    return true;
  }
  return { handle };
}
