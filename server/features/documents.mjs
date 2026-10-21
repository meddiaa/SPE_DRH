import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { pageDocumentRequests, getDocumentRequest, submitDocumentRequest, changeDocumentRequest, downloadDocument } from "../db/documents.mjs";
import { requestListQuery } from "../lib/request-list-query.mjs";
import { auditedRead } from "../db/read-audit.mjs";

export function createDocumentFeature(auth, db, protection, paperConverter, paperJobs = null) {
  async function handle(request, response, pathname) {
    const list = pathname === "/api/document-requests";
    const jobMatch = /^\/api\/paper-jobs\/(\d+)$/u.exec(pathname);
    const match = /^\/api\/document-requests\/(\d+)(?:\/(take|approve|reject|issue|download))?$/u.exec(pathname);
    if (jobMatch) {
      if (request.method !== "GET") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" }); return true; }
      const current = await auth.getSession(request);
      if (!current) { await denyRequest(db, request, response, 401, { error: "Authentication required" }, current); return true; }
      const viewer = { role: current.session.user.role, employeeId: current.session.employeeId };
      if (viewer.role !== "hr" || !auth.hasPermission(current, "documents.issue")) {
        await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true;
      }
      const id = Number(jobMatch[1]);
      if (!Number.isSafeInteger(id) || id < 1 || !paperJobs) { sendJson(response, 404, { error: "Not found" }); return true; }
      const result = await auditedRead(db, { userId: current.session.userId, ip: request.socket.remoteAddress || null,
        entityType: "PAPER_JOB", entityId: id }, connection => paperJobs.get(connection, id));
      sendJson(response, result ? 200 : 404, result ? { job: result } : { error: "Not found" });
      return true;
    }
    if (!list && !match) return false;
    const action = match?.[2];
    const method = list ? (request.method === "GET" || request.method === "POST") : action === "download" || !action ? request.method === "GET" : request.method === "POST";
    if (!method) { sendJson(response, 405, { error: "Method not allowed" }); return true; }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(db, request, response, 401, { error: "Authentication required" }, current); return true; }
    const viewer = { role: current.session.user.role, employeeId: current.session.employeeId };
    if (!["employee", "hr"].includes(viewer.role) ||
        (viewer.role === "employee" && (!Number.isSafeInteger(viewer.employeeId) || viewer.employeeId < 1)) ||
        (action && action !== "download" && viewer.role !== "hr")) {
      await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const permission = list && request.method === "POST" ? "requests.create" :
      action === "download" ? (viewer.role === "employee" ? "documents.view_own" : "documents.issue") :
      action === "issue" ? "documents.issue" : action ? "requests.process" :
      viewer.role === "employee" ? "requests.view_own" : "requests.view";
    if (!auth.hasPermission(current, permission)) { await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true; }
    if (request.method !== "GET" && (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"]))) {
      await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const userId = current.session.userId;
    const ip = request.socket.remoteAddress || null;
    const authorize = mutationAuthorizer(auth, request, current, permission);
    if (list && request.method === "GET") {
      const query = requestListQuery(request.url, "document");
      if (!query) { sendJson(response, 400, { error: "Invalid list filters" }); return true; }
      const result = await auditedRead(db, { userId, ip, entityType: "DOCUMENT_REQUEST_LIST" },
        connection => pageDocumentRequests(connection, viewer, protection, query));
      sendJson(response, 200, result); return true;
    }
    if (list) {
      if (viewer.role !== "employee" || !viewer.employeeId) { await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true; }
      const parsed = await readJsonBody(request);
      const typeId = parsed.value?.typeId;
      const idempotencyKey = request.headers["idempotency-key"];
      if (parsed.error || Object.keys(parsed.value).some(key => !["typeId", "details"].includes(key)) || typeof typeId !== "string" ||
          !/^[a-zA-Z0-9-]{1,100}$/u.test(typeId) || (idempotencyKey !== undefined &&
          (typeof idempotencyKey !== "string" || !/^[a-zA-Z0-9_-]{16,100}$/u.test(idempotencyKey)))) {
        sendJson(response, 400, { error: "Invalid document request" }); return true;
      }
      const result = await submitDocumentRequest(db, { typeId, details: parsed.value.details ?? {},
        idempotencyKey, userId, employeeId: viewer.employeeId, ip, viewer, authorize }, protection);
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
    if (action === "issue" && paperJobs) {
      const result = await paperJobs.enqueue({ kind: "document", id, paperData: parsed.value.paperData ?? {},
        templateReviewConfirmed: parsed.value.templateReviewConfirmed, userId, ip, viewer, authorize,
        sessionHash: current.key });
      sendJson(response, result.status, result.job ? { job: result.job } : { error: result.error || "Not found" },
        result.status === 503 ? { "Retry-After": "1" } : {});
      return true;
    }
    const result = await changeDocumentRequest(db, { id, action, reason: parsed.value.reason,
      paperData: parsed.value.paperData ?? {}, templateReviewConfirmed: parsed.value.templateReviewConfirmed,
      userId, ip, viewer, authorize }, protection, paperConverter);
    sendJson(response, result.status, result.request ? { request: result.request } : { error: result.error || "Not found" });
    return true;
  }
  return { handle };
}
