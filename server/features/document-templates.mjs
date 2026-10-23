import { documentTemplateLimits } from "../../src/shared/admin-management.js";
import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { getDocumentTemplate, saveDocumentTemplate } from "../db/document-templates.mjs";
import { getSharedLetterhead, getSharedLetterheadSource, saveSharedLetterhead, saveUploadedLetterhead } from "../db/document-letterhead.mjs";
import { readDocxUpload } from "../lib/letterhead-upload.mjs";

export function createDocumentTemplatesFeature(auth, db) {
  return { async handle(request, response, pathname) {
    const id = /^\/api\/admin\/document-types\/([a-zA-Z0-9-]{1,100})\/template$/u.exec(pathname)?.[1];
    const source = pathname === "/api/admin/document-letterhead/source";
    const shared = source || pathname === "/api/admin/document-letterhead";
    if (!id && !shared) return false;
    if (!(source ? ["GET"] : ["GET", "PUT"]).includes(request.method)) { sendJson(response, 405, { error: "Method not allowed" }, { Allow: source ? "GET" : "GET, PUT" }); return true; }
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
      if (request.method === "GET") {
        result = shared ? await (source ? getSharedLetterheadSource : getSharedLetterhead)(db, actor, async connection => {
          const fresh = await auth.getSession(request, connection, { lock: true });
          return Boolean(fresh && fresh.key === current.key && fresh.session.userId === current.session.userId &&
            fresh.session.user.role === "admin" && auth.hasPermission(fresh, "catalog.manage"));
        }) : await getDocumentTemplate(db, actor);
      }
      else if (shared && ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"].includes((request.headers["content-type"] || "").split(";", 1)[0])) {
        let fileName, reason;
        try { fileName = decodeURIComponent(request.headers["x-letterhead-name"] || ""); reason = decodeURIComponent(request.headers["x-letterhead-reason"] || ""); }
        catch { sendJson(response, 400, { error: "INVALID_LETTERHEAD_DOCX" }); return true; }
        const version = request.headers["x-letterhead-version"];
        if (typeof version !== "string" || !/^(0|[1-9]\d{0,8})$/u.test(version)) { sendJson(response, 400, { error: "INVALID_LETTERHEAD_DOCX" }); return true; }
        const uploaded = await readDocxUpload(request);
        if (uploaded.error) { sendJson(response, uploaded.error, { error: "INVALID_LETTERHEAD_DOCX" }); return true; }
        result = await saveUploadedLetterhead(db, { ...actor, docx: uploaded.value, fileName, reason, expectedVersion: Number(version) },
          mutationAuthorizer(auth, request, current, "catalog.manage"));
      }
      else {
        const parsed = await readJsonBody(request, documentTemplateLimits.requestBytes);
        const allowed = shared ? ["content", "expectedVersion", "reason"] : ["template", "expectedVersion", "reason"];
        if (parsed.error || Object.keys(parsed.value).some(key => !allowed.includes(key)) || (!shared &&
            (!parsed.value.template || Object.keys(parsed.value.template).some(key => !["language", "title", "body"].includes(key))))) {
          sendJson(response, parsed.error || 400, { error: "Invalid template" }); return true;
        }
        result = await (shared ? saveSharedLetterhead : saveDocumentTemplate)(db, { ...actor, ...parsed.value },
          mutationAuthorizer(auth, request, current, "catalog.manage"));
      }
      if (source && result.status === 200) {
        response.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Length": result.docx.length, "Content-Disposition": 'attachment; filename="ministry-letterhead.docx"' });
        response.end(result.docx);
      } else { const { status, ...body } = result; sendJson(response, status, body); }
    } catch (error) { sendServiceFailure(response, error); }
    return true;
  } };
}
