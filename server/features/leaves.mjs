import { randomUUID } from "node:crypto";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { normalizedFrenchName, validLocalizedNames } from "../lib/catalog-validation.mjs";

const publicType = type => ({ id: type.id, names: { ...type.names }, defaultDays: type.defaultDays, active: type.active });

export function createLeaveFeature(auth) {
  const types = new Map();

  async function handle(request, response, pathname) {
    const isList = pathname === "/api/leave-types";
    const isCreate = pathname === "/api/admin/leave-types";
    const retireId = /^\/api\/admin\/leave-types\/(leave-[a-f0-9-]+)$/.exec(pathname)?.[1];
    if (!isList && !isCreate && !retireId) return false;
    const expectedMethod = isList ? "GET" : isCreate ? "POST" : "DELETE";
    if (request.method !== expectedMethod) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod });
      return true;
    }
    const current = auth.getSession(request);
    if (!current) {
      sendJson(response, 401, { error: "Authentication required" });
      return true;
    }
    if (isList) {
      sendJson(response, 200, { types: [...types.values()].map(publicType) });
      return true;
    }
    if (!auth.hasPermission(current, "leave_types.manage")) {
      sendJson(response, 403, { error: "Forbidden" });
      return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      sendJson(response, 403, { error: "Request verification failed" });
      return true;
    }
    if (retireId) {
      const type = types.get(retireId);
      if (!type) sendJson(response, 404, { error: "Leave type not found" });
      else if (!type.active) sendJson(response, 409, { error: "Leave type already retired" });
      else {
        type.active = false;
        auth.logAuthEvent("leave_type_retired", request, { actorId: current.session.user.id, typeId: type.id });
        sendJson(response, 200, { type: publicType(type) });
      }
      return true;
    }

    const parsed = await readJsonBody(request);
    if (parsed.error) {
      sendJson(response, parsed.error, { error: "Invalid JSON body" });
      return true;
    }
    const value = parsed.value;
    if (Object.keys(value).length !== 2 || !Object.hasOwn(value, "names") || !Object.hasOwn(value, "defaultDays") ||
        !validLocalizedNames(value.names) || !Number.isInteger(value.defaultDays) ||
        value.defaultDays < 1 || value.defaultDays > 3650) {
      sendJson(response, 400, { error: "Invalid leave type" });
      return true;
    }
    if ([...types.values()].some(type => normalizedFrenchName(type.names) === normalizedFrenchName(value.names))) {
      sendJson(response, 409, { error: "Leave type already exists" });
      return true;
    }
    if (types.size >= 100) {
      sendJson(response, 503, { error: "Leave type limit reached" });
      return true;
    }
    const type = { id: `leave-${randomUUID()}`, names: { ...value.names }, defaultDays: value.defaultDays, active: true };
    types.set(type.id, type);
    auth.logAuthEvent("leave_type_created", request, { actorId: current.session.user.id, typeId: type.id });
    sendJson(response, 201, { type: publicType(type) });
    return true;
  }

  return { handle };
}
