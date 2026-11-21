import { denyRequest } from "../lib/security-events.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { appendAudit } from "../db/audit.mjs";
import { getActiveFormReferenceCatalog } from "../db/form-references.mjs";
import { sendJson } from "../lib/http.mjs";

const ROOT = "/api/hr/form-references";

export function createFormReferencesFeature(auth, pool, { civilRegistryRequired = false } = {}) {
  async function handle(request, response, pathname) {
    if (pathname !== ROOT) return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user?.role !== "hr" || !auth.hasPermission(current, "employees.manage")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current);
      return true;
    }
    try {
      const catalog = await inTransaction(pool, async db => {
        const value = await getActiveFormReferenceCatalog(db);
        if (!value) throw new Error("Form reference catalog unavailable");
        await appendAudit(db, { userId: current.session.userId, action: "READ", entityType: "FORM_REFERENCE_CATALOG",
          ip: request.socket.remoteAddress || null, description: "HR form reference catalog read",
          newValues: { version: value.version, versionId: value.versionId } });
        return value;
      });
      sendJson(response, 200, { catalog, ...(civilRegistryRequired ? { civilRegistryRequired: true } : {}) });
    } catch {
      sendJson(response, 503, { error: "Form reference catalog unavailable" });
    }
    return true;
  }
  return { handle };
}
