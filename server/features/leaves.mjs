import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { randomUUID } from "node:crypto";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { validLocalizedNames } from "../lib/catalog-validation.mjs";
import { listLeaveTypes, createLeaveType, retireLeaveType, updateLeaveType } from "../db/catalog.mjs";

export function createLeaveFeature(auth, db) {
  async function handle(request, response, pathname) {
    const isList = pathname === "/api/leave-types";
    const isCreate = pathname === "/api/admin/leave-types";
    const retireId = /^\/api\/admin\/leave-types\/([A-Za-z0-9-]{1,100})$/u.exec(pathname)?.[1];
    if (!isList && !isCreate && !retireId) return false;
    const expectedMethod = isList ? "GET" : isCreate ? "POST" : "DELETE, PUT";
    if (!(retireId ? ["DELETE", "PUT"].includes(request.method) : request.method === expectedMethod)) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(db, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (isList) { sendJson(response, 200, { types: await listLeaveTypes(db) }); return true; }
    if (current.session.user.role !== "admin" || !auth.hasPermission(current, "leave_types.manage")) { await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true; }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const actorId = current.session.userId;
    const ip = request.socket.remoteAddress || null;
    const authorize = mutationAuthorizer(auth, request, current, "leave_types.manage");
    if (retireId && request.method === "DELETE") {
      const result = await retireLeaveType(db, { id: retireId, actorId, ip, authorize });
      if (result.status === 200) auth.logAuthEvent("leave_type_retired", request, { actorId: current.session.user.id, typeId: retireId });
      sendJson(response, result.status, result.type ? { type: result.type } : { error: "Leave type unavailable" }); return true;
    }
    const parsed = await readJsonBody(request);
    if (parsed.error) { sendJson(response, parsed.error, { error: "Invalid JSON body" }); return true; }
    const value = parsed.value;
    if (retireId) {
      if (Object.keys(value).length !== 5 || Object.keys(value).some(key =>
        !["names", "maxDays", "requiresBalance", "expectedVersion", "reason"].includes(key))) {
        sendJson(response, 400, { error: "Verify leave type fields", code: "LEAVE_INVALID_FIELDS" }); return true;
      }
      const result = await updateLeaveType(db, { ...value, id: retireId, actorId, ip, authorize });
      sendJson(response, result.status, result.type ? { type: result.type } : { error: result.error || "Leave type unavailable",
        ...(result.code ? { code: result.code } : {}), ...(result.fields ? { fields: result.fields } : {}) });
      return true;
    }
    if (![2, 3].includes(Object.keys(value).length) || !Object.hasOwn(value, "names") || !Object.hasOwn(value, "defaultDays") ||
        Object.keys(value).some(key => !["names", "defaultDays", "requiresBalance"].includes(key)) ||
        (value.requiresBalance !== undefined && typeof value.requiresBalance !== "boolean") ||
        !validLocalizedNames(value.names) || !Number.isInteger(value.defaultDays) || value.defaultDays < 1 || value.defaultDays > 3650) {
      sendJson(response, 400, { error: "Invalid leave type" }); return true;
    }
    const result = await createLeaveType(db, { id: `leave-${randomUUID()}`, names: value.names,
      defaultDays: value.defaultDays, requiresBalance: value.requiresBalance ?? true, actorId, ip, authorize });
    if (result.status === 201) auth.logAuthEvent("leave_type_created", request, { actorId: current.session.user.id, typeId: result.type.id });
    sendJson(response, result.status, result.type ? { type: result.type } :
      { error: result.status === 409 ? "Leave type already exists" : "Leave type limit reached" });
    return true;
  }
  return { handle };
}
