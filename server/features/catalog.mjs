import { randomUUID } from "node:crypto";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { normalizedFrenchName, validLocalizedNames } from "../lib/catalog-validation.mjs";

const INITIAL_TYPES = [
  { id: "workCertificate", kind: "attestation", names: { fr: "Attestation de travail", en: "Employment certificate", ar: "شهادة عمل" } },
  { id: "salaryCertificate", kind: "attestation", names: { fr: "Attestation de salaire", en: "Salary certificate", ar: "شهادة راتب" } },
  { id: "employmentCertificate", kind: "certificat", names: { fr: "Certificat d'emploi", en: "Employment record", ar: "إثبات التوظيف" } }
];
const KINDS = new Set(["attestation", "certificat", "autre"]);
const publicType = type => ({ id: type.id, kind: type.kind, names: { ...type.names }, active: type.active !== false });

export function createCatalogFeature(auth) {
  const types = new Map(INITIAL_TYPES.map(type => [type.id, type]));

  async function handle(request, response, pathname) {
    const isList = pathname === "/api/document-types";
    const isCreate = pathname === "/api/admin/document-types";
    const retireId = /^\/api\/admin\/document-types\/([a-zA-Z0-9-]+)$/.exec(pathname)?.[1];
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
    if (!auth.hasPermission(current, "catalog.manage")) {
      sendJson(response, 403, { error: "Forbidden" });
      return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      sendJson(response, 403, { error: "Request verification failed" });
      return true;
    }
    if (retireId) {
      const type = types.get(retireId);
      if (!type) {
        sendJson(response, 404, { error: "Document type not found" });
      } else if (type.active === false) {
        sendJson(response, 409, { error: "Document type already retired" });
      } else {
        type.active = false;
        auth.logAuthEvent("document_type_retired", request, { actorId: current.session.user.id, typeId: type.id });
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
    if (Object.keys(value).length !== 2 || !Object.hasOwn(value, "kind") || !Object.hasOwn(value, "names") ||
        !KINDS.has(value.kind) || !validLocalizedNames(value.names)) {
      sendJson(response, 400, { error: "Invalid document type" });
      return true;
    }
    const normalizedName = normalizedFrenchName(value.names);
    if ([...types.values()].some(type => normalizedFrenchName(type.names) === normalizedName)) {
      sendJson(response, 409, { error: "Document type already exists" });
      return true;
    }
    if (types.size >= 100) {
      sendJson(response, 503, { error: "Document type limit reached" });
      return true;
    }
    const type = { id: `type-${randomUUID()}`, kind: value.kind, names: { ...value.names } };
    types.set(type.id, type);
    auth.logAuthEvent("document_type_created", request, { actorId: current.session.user.id, typeId: type.id, kind: type.kind });
    sendJson(response, 201, { type: publicType(type) });
    return true;
  }

  return { handle };
}
