import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { listDocumentRequests, getDocumentRequest, submitDocumentRequest, changeDocumentRequest, downloadDocument } from "../db/documents.mjs";
import { auditedRead } from "../db/read-audit.mjs";

export function createDocumentFeature(auth, db, protection, paperConverter) {
  async function handle(request, response, pathname) {
    const list = pathname === "/api/document-requests";
    const match = /^\/api\/document-requests\/(\d+)(?:\/(take|approve|reject|issue|download))?$/u.exec(pathname);
    if (!list && !match) return false;
    const action = match?.[2];
    const method = list ? (request.method === "GET" || request.method === "POST") : action === "download" || !action ? request.method === "GET" : request.method === "POST";
    if (!method) { sendJson(response, 405, { error: "Method not allowed" }); return true; }
    const current = await auth.getSession(request);
    if (!current) { sendJson(response, 401, { error: "Authentication required" }); return true; }
    const viewer = { role: current.session.user.role, employeeId: current.session.employeeId };
    if (!["employee", "hr"].includes(viewer.role) || (action && action !== "download" && viewer.role !== "hr")) {
      sendJson(response, 403, { error: "Forbidden" }); return true;
    }
    const permission = list && request.method === "POST" ? "requests.create" :
      action === "download" ? (viewer.role === "employee" ? "documents.view_own" : "documents.issue") :
      action === "issue" ? "documents.issue" : action ? "requests.process" :
      viewer.role === "employee" ? "requests.view_own" : "requests.view";
    if (!auth.hasPermission(current, permission)) { sendJson(response, 403, { error: "Forbidden" }); return true; }
    if (request.method !== "GET" && (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"]))) {
      sendJson(response, 403, { error: "Request verification failed" }); return true;
    }
    const userId = current.session.userId;
    const ip = request.socket.remoteAddress || null;
    if (list && request.method === "GET") {
      const requests = await auditedRead(db, { userId, ip, entityType: "DOCUMENT_REQUEST_LIST" },
        connection => listDocumentRequests(connection, viewer, protection));
      sendJson(response, 200, { requests }); return true;
    }
    if (list) {
      if (viewer.role !== "employee" || !viewer.employeeId) { sendJson(response, 403, { error: "Forbidden" }); return true; }
      const parsed = await readJsonBody(request);
      const typeId = parsed.value?.typeId;
      if (parsed.error || Object.keys(parsed.value).some(key => !["typeId", "details"].includes(key)) || typeof typeId !== "string" ||
          !/^[a-zA-Z0-9-]{1,100}$/u.test(typeId)) { sendJson(response, 400, { error: "Invalid document type" }); return true; }
      const result = await submitDocumentRequest(db, { typeId, details: parsed.value.details ?? {},
        userId, employeeId: viewer.employeeId, ip, viewer }, protection);
      sendJson(response, result.status, result.request ? { request: result.request } : { error: result.error }); return true;
    }
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id < 1) { sendJson(response, 404, { error: "Not found" }); return true; }
    if (!action) {
      const result = await auditedRead(db, { userId, ip, entityType: "DOCUMENT_REQUEST", entityId: id },
        connection => getDocumentRequest(connection, id, viewer, protection));
      sendJson(response, result ? 200 : 404, result ? { request: result } : { error: "Not found" }); return true;
    }
    if (action === "download") {
      const file = await downloadDocument(db, { id, viewer, userId, ip }, protection);
      if (!file) { sendJson(response, 404, { error: "Not found" }); return true; }
      response.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": file.content.length,
        "Content-Disposition": `attachment; filename="${file.fileName}"`, "Cache-Control": "no-store" });
      response.end(file.content);
      return true;
    }
    const parsed = await readJsonBody(request);
    if (parsed.error || (action === "issue" ?
        Object.keys(parsed.value).some(key => !["paperData", "templateReviewConfirmed"].includes(key)) ||
        (parsed.value.paperData !== undefined && (!parsed.value.paperData || typeof parsed.value.paperData !== "object" || Array.isArray(parsed.value.paperData))) ||
        (parsed.value.templateReviewConfirmed !== undefined && parsed.value.templateReviewConfirmed !== true) :
        action !== "reject" && Object.keys(parsed.value).length !== 0) ||
        (action === "reject" && (Object.keys(parsed.value).length !== 1 || typeof parsed.value.reason !== "string" ||
        parsed.value.reason !== parsed.value.reason.trim() || parsed.value.reason.length < 5 ||
        parsed.value.reason.length > 500 || /[\p{Cc}\p{Cf}<>]/u.test(parsed.value.reason)))) {
      sendJson(response, 400, { error: "Invalid transition details" }); return true;
    }
    const result = await changeDocumentRequest(db, { id, action, reason: parsed.value.reason,
      paperData: parsed.value.paperData ?? {}, templateReviewConfirmed: parsed.value.templateReviewConfirmed,
      userId, ip, viewer }, protection, paperConverter);
    sendJson(response, result.status, result.request ? { request: result.request } : { error: result.error || "Not found" });
    return true;
  }
  return { handle };
}
