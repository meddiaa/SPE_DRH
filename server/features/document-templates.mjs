import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { getDocumentTemplate, saveDocumentTemplate } from "../db/document-templates.mjs";

export function createDocumentTemplatesFeature(auth, db) {
  return { async handle(request, response, pathname) {
    const id = /^\/api\/admin\/document-types\/([a-zA-Z0-9-]{1,100})\/template$/u.exec(pathname)?.[1];
    if (!id) return false;
    if (!["GET", "PUT"].includes(request.method)) { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET, PUT" }); return true; }
    const current = await auth.getSession(request);
    if (!current || current.session.user.role !== "admin" || !auth.hasPermission(current, "catalog.manage")) {
      const status = current ? 403 : 401;
      await denyRequest(db, request, response, status, { error: status === 401 ? "Authentication required" : "Forbidden" }, current); return true;
    }
    if (request.method === "PUT" && (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"]))) {
      await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const actor = { id, userId: current.session.userId, ip: request.socket.remoteAddress || null };
    try {
      let result;
      if (request.method === "GET") result = await getDocumentTemplate(db, actor);
      else {
        const parsed = await readJsonBody(request, 32 * 1024);
        if (parsed.error || Object.keys(parsed.value).some(key => !["template", "expectedVersion", "reason"].includes(key)) ||
            !parsed.value.template || Object.keys(parsed.value.template).some(key => !["language", "title", "body"].includes(key))) {
          sendJson(response, parsed.error || 400, { error: "Invalid template" }); return true;
        }
        result = await saveDocumentTemplate(db, { ...actor, ...parsed.value }, async connection => {
          const fresh = await auth.getSession(request, connection);
          return fresh?.session.userId === actor.userId && fresh.session.user.role === "admin" && auth.hasPermission(fresh, "catalog.manage");
        });
      }
      const { status, ...body } = result; sendJson(response, status, body);
    } catch (error) { sendServiceFailure(response, error); }
    return true;
  } };
}
