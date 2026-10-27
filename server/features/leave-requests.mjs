import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { auditedRead } from "../db/read-audit.mjs";
import { pageLeaveRequests, getLeaveRequest, submitLeaveRequest, listLeaveBalances, setLeaveBalance, decideLeaveRequest } from "../db/leave-requests.mjs";
import { requestListQuery } from "../lib/request-list-query.mjs";
import { issueLeavePaper, downloadLeavePaper } from "../db/leave-papers.mjs";
import { normalizeLeaveReason, validLeaveReason } from "../../src/shared/leave-rules.js";

const typeIdPattern = /^[a-zA-Z0-9-]{1,100}$/u;
const normalizedReason = value => normalizeLeaveReason(value);
const validReason = (value, min = 0, max = 1000) => typeof value === "string" &&
  validLeaveReason(normalizedReason(value), min, max);

export function createLeaveRequestFeature(auth, db, protection, paperConverter, paperJobs = null) {
  async function handle(request, response, pathname) {
    const list = pathname === "/api/leave-requests";
    const balance = pathname === "/api/leave-balances";
    const allocation = pathname === "/api/hr/leave-balances";
    const match = /^\/api\/leave-requests\/(\d+)(?:\/(approve|reject|issue|download))?$/u.exec(pathname);
    if (!list && !balance && !allocation && !match) return false;
    const action = match?.[2];
    const expected = allocation || (action && action !== "download") ? "POST" : balance || match ? "GET" : "GET, POST";
    if (!(expected === "GET, POST" ? ["GET", "POST"].includes(request.method) : request.method === expected)) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: expected }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(db, request, response, 401, { error: "Authentication required" }, current); return true; }
    const viewer = { role: current.session.user.role, employeeId: current.session.employeeId };
    if (!["employee", "hr"].includes(viewer.role) ||
        (viewer.role === "employee" && (!Number.isSafeInteger(viewer.employeeId) || viewer.employeeId < 1)) ||
        ((allocation || (action && action !== "download")) && viewer.role !== "hr")) {
      await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const permission = allocation ? "employees.manage" : action === "download" ?
      (viewer.role === "employee" ? "documents.view_own" : "documents.issue") : action === "issue" ? "documents.issue" : action ? "requests.process" :
      list && request.method === "POST" ? "requests.create" :
      viewer.role === "employee" ? "requests.view_own" : "requests.view";
    if (!auth.hasPermission(current, permission)) { await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true; }
    if (request.method !== "GET" && (!hasSameOrigin(request) ||
        !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"]))) {
      await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const userId = current.session.userId;
    const ip = request.socket.remoteAddress || null;
    const authorize = mutationAuthorizer(auth, request, current, permission);
    if (list && request.method === "GET") {
      const query = requestListQuery(request.url, "leave");
      if (!query) { sendJson(response, 400, { error: "Invalid list filters" }); return true; }
      const result = await auditedRead(db, { userId, ip, entityType: "LEAVE_REQUEST_LIST" },
        connection => pageLeaveRequests(connection, viewer, protection, query));
      sendJson(response, 200, result); return true;
    }
    if (balance) {
      const params = new URL(request.url, "http://localhost").searchParams;
      if ([...params.keys()].some(key => viewer.role !== "hr" || key !== "employeeNumber") ||
          params.getAll("employeeNumber").length > 1) {
        sendJson(response, 400, { error: "Invalid balance query" }); return true;
      }
      let employeeId = viewer.employeeId;
      if (viewer.role === "hr") {
        const employeeNumber = params.get("employeeNumber");
        if (!employeeNumber || employeeNumber.length > 50) { sendJson(response, 400, { error: "Employee number required" }); return true; }
        const [rows] = await db.execute("SELECT employee_id FROM employees WHERE employee_number = ?", [employeeNumber]);
        if (!rows.length) { sendJson(response, 404, { error: "Employee not found" }); return true; }
        employeeId = rows[0].employee_id;
      }
      const balances = await auditedRead(db, { userId, ip, entityType: "LEAVE_BALANCE", entityId: employeeId },
        connection => listLeaveBalances(connection, employeeId));
      sendJson(response, 200, { balances }); return true;
    }
    if (allocation) {
      const parsed = await readJsonBody(request);
      const value = parsed.value;
      if (parsed.error || Object.keys(value).length !== 5 ||
          typeof value.employeeNumber !== "string" || !value.employeeNumber || value.employeeNumber.length > 50 ||
          typeof value.typeId !== "string" || !typeIdPattern.test(value.typeId) ||
          !Number.isInteger(value.year) || value.year < 1900 || value.year > 2100 ||
          !Number.isInteger(value.allocatedDays) || value.allocatedDays < 0 || value.allocatedDays > 3650 ||
          !validReason(value.reason, 5, 500)) {
        sendJson(response, 400, { code: "LEAVE_INVALID_FIELDS", error: "Invalid leave allocation" }); return true;
      }
      const result = await setLeaveBalance(db, { ...value, reason: normalizedReason(value.reason), userId, ip, authorize });
      sendJson(response, result.status, result.balance ? { balance: result.balance } :
        { error: result.error, ...(result.code ? { code: result.code } : {}) }); return true;
    }
    if (list) {
      if (viewer.role !== "employee" || !viewer.employeeId) { await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true; }
      const parsed = await readJsonBody(request);
      const value = parsed.value;
      const idempotencyKey = request.headers["idempotency-key"];
      if (parsed.error || Object.keys(value).some(key => !["typeId", "startDate", "endDate", "reason", "details"].includes(key)) ||
          typeof value.typeId !== "string" || !typeIdPattern.test(value.typeId) ||
          typeof value.startDate !== "string" || typeof value.endDate !== "string" ||
          (value.details !== undefined && (!value.details || typeof value.details !== "object" || Array.isArray(value.details))) ||
          (value.reason !== undefined && !validReason(value.reason)) || typeof idempotencyKey !== "string" ||
          !/^[a-zA-Z0-9_-]{16,100}$/u.test(idempotencyKey)) {
        sendJson(response, 400, { code: "LEAVE_INVALID_FIELDS", error: "Invalid leave request" }); return true;
      }
      const result = await submitLeaveRequest(db, { ...value, reason: normalizedReason(value.reason || ""), userId,
        idempotencyKey, employeeId: viewer.employeeId, ip, viewer, authorize }, protection);
      sendJson(response, result.status, result.request ? { request: result.request } : {
        error: result.error, ...(result.code ? { code: result.code } : {}), ...(result.fields ? { fields: result.fields } : {}),
        ...(result.shortages ? { shortages: result.shortages } : {}),
        ...(result.rulesReviewRequired ? { rulesReviewRequired: true } : {}) }); return true;
    }
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id < 1) { sendJson(response, 404, { error: "Not found" }); return true; }
    if (!match[2]) {
      const result = await auditedRead(db, { userId, ip, entityType: "LEAVE_REQUEST", entityId: id },
        connection => getLeaveRequest(connection, id, viewer, protection));
      sendJson(response, result ? 200 : 404, result ? { request: result } : { error: "Not found" }); return true;
    }
    if (action === "download") {
      const file = await downloadLeavePaper(db, { id, viewer, userId, ip }, protection);
      if (!file) { sendJson(response, 404, { error: "Not found" }); return true; }
      response.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": file.content.length,
        "Content-Disposition": `attachment; filename="${file.fileName}"`, "Cache-Control": "no-store" });
      response.end(file.content); return true;
    }
    const parsed = await readJsonBody(request);
    const value = parsed.value;
    if (action === "issue") {
      if (parsed.error || Object.keys(value).some(key => !["paperData", "templateReviewConfirmed"].includes(key)) ||
          (value.paperData !== undefined && (!value.paperData || typeof value.paperData !== "object" || Array.isArray(value.paperData))) ||
          (value.templateReviewConfirmed !== undefined && value.templateReviewConfirmed !== true)) {
        sendJson(response, 400, { error: "Invalid paper details" }); return true;
      }
      if (paperJobs) {
        const result = await paperJobs.enqueue({ kind: "leave", id, paperData: value.paperData ?? {},
          templateReviewConfirmed: value.templateReviewConfirmed, userId, ip, viewer, authorize,
          sessionHash: current.key });
        sendJson(response, result.status, result.job ? { job: result.job } : { error: result.error || "Not found",
          ...(result.code ? { code: result.code } : {}) },
          result.status === 503 ? { "Retry-After": "1" } : {});
        return true;
      }
      const result = await issueLeavePaper(db, { id, ...value, userId, ip, viewer, authorize }, protection, paperConverter);
      sendJson(response, result.status, result.request ? { request: result.request } : { error: result.error || "Not found",
        ...(result.code ? { code: result.code } : {}) });
      return true;
    }
    if (parsed.error || (match[2] === "reject" ?
      Object.keys(value).length !== 1 || !validReason(value.reason, 5, 1000) :
      Object.keys(value).some(key => !["overrideBalance", "reason"].includes(key)) ||
      (value.overrideBalance !== undefined && value.overrideBalance !== true) ||
      (value.overrideBalance === true && !validReason(value.reason, 5, 1000)) ||
      (value.overrideBalance !== true && value.reason !== undefined))) {
      sendJson(response, 400, { error: "Invalid decision details" }); return true;
    }
    const result = await decideLeaveRequest(db, { id, decision: match[2], reason: value.reason ? normalizedReason(value.reason) : null,
      overrideBalance: value.overrideBalance === true, userId, ip, viewer, authorize }, protection);
    sendJson(response, result.status, result.request ? { request: result.request } :
      { error: result.error || "Not found", ...(result.code ? { code: result.code } : {}),
        ...(result.shortages ? { shortages: result.shortages } : {}),
        ...(result.rulesReviewRequired ? { rulesReviewRequired: true } : {}) });
    return true;
  }
  return { handle };
}
