import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { recordManualSignature } from "../db/manual-signature.mjs";

export function createManualSignatureFeature(auth, db) {
  return { async handle(request, response, pathname) {
    const match = /^\/api\/(document-requests|leave-requests)\/(\d+)\/manual-signature$/u.exec(pathname);
    if (!match) return false;
    if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }); return true; }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(db, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user.role !== "hr" || !auth.hasPermission(current, "documents.issue")) {
      await denyRequest(db, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(db, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const id = Number(match[2]);
    if (!Number.isSafeInteger(id) || id < 1) { sendJson(response, 404, { error: "Not found" }); return true; }
    const parsed = await readJsonBody(request);
    if (parsed.error || Object.keys(parsed.value).length !== 1 || parsed.value.confirmed !== true) {
      sendJson(response, 400, { error: "Confirm the physical signature and DRH stamp" }); return true;
    }
    const result = await recordManualSignature(db, { entityType: match[1] === "document-requests" ? "DOCUMENT_REQUEST" : "LEAVE_REQUEST",
      id, userId: current.session.userId, ip: request.socket.remoteAddress || null,
      authorize: mutationAuthorizer(auth, request, current, "documents.issue") });
    sendJson(response, result.status, result.status === 200 ? { recorded: true } : { error: "Paper unavailable or already confirmed" });
    return true;
  } };
}
