import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { randomUUID } from "node:crypto";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { validLocalizedNames } from "../lib/catalog-validation.mjs";
import { listDocumentTypes, createDocumentType, retireDocumentType } from "../db/catalog.mjs";
import { templateInputErrors, documentTemplateLimits } from "../../src/shared/admin-management.js";

const KINDS = new Set(["attestation", "certificat", "autre"]);

export function createCatalogFeature(auth, db) {
  async function handle(request, response, pathname) {
    const isList = pathname === "/api/document-types";
    const isCreate = pathname === "/api/admin/document-types";
    const retireId = /^\/api\/admin\/document-types\/([a-zA-Z0-9-]+)$/u.exec(pathname)?.[1];
    if (!isList && !isCreate && !retireId) return false;
    const expectedMethod = isList ? "GET" : isCreate ? "POST" : "DELETE";
    if (request.method !== expectedMethod) { sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod }); return true; }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(db, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (isList) { sendJson(response, 200, { types: await listDocumentTypes(db) }); return true; }
    if (current.session.user.role !== "admin" || !auth.hasPermission(current, "catalog.manage")) { await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true; }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const actorId = current.session.userId;
    const ip = request.socket.remoteAddress || null;
    const authorize = mutationAuthorizer(auth, request, current, "catalog.manage");
    if (retireId) {
      const result = await retireDocumentType(db, { id: retireId, actorId, ip, authorize });
      if (result.status === 200) auth.logAuthEvent("document_type_retired", request, { actorId: current.session.user.id, typeId: retireId });
      sendJson(response, result.status, result.type ? { type: result.type } : { error: "Document type unavailable" }); return true;
    }
    const parsed = await readJsonBody(request, documentTemplateLimits.requestBytes);
    if (parsed.error) { sendJson(response, parsed.error, { error: "Invalid JSON body" }); return true; }
    const value = parsed.value;
    if (Object.keys(value).some(key => !["kind", "names", "template"].includes(key)) || !Object.hasOwn(value, "kind") || !Object.hasOwn(value, "names") ||
        !KINDS.has(value.kind) || !validLocalizedNames(value.names) || (value.template !== undefined &&
          (templateInputErrors(value.template).length || Object.keys(value.template).some(key => !["language", "title", "body"].includes(key))))) {
      sendJson(response, 400, { error: "Invalid document type" }); return true;
    }
    const result = await createDocumentType(db, { id: `type-${randomUUID()}`, kind: value.kind,
      names: value.names, template: value.template, actorId, ip, authorize });
    if (result.status === 201) auth.logAuthEvent("document_type_created", request, { actorId: current.session.user.id, typeId: result.type.id, kind: value.kind });
    sendJson(response, result.status, result.type ? { type: result.type } :
      { error: result.status === 409 ? "Document type already exists" : "Document type limit reached",
        ...(result.existingType ? { existingType: result.existingType } : {}) });
    return true;
  }
  return { handle };
}
