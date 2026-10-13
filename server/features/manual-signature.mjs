import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { recordManualSignature } from "../db/manual-signature.mjs";

export function createManualSignatureFeature(auth, db) {
  return { async handle(request, response, pathname) {
    const match = /^\/api\/(document-requests|leave-requests)\/(\d+)\/manual-signature$/u.exec(pathname);
    if (!match) return false;
    if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }); return true; }
    const current = await auth.getSession(request);
    if (!current) { sendJson(response, 401, { error: "Authentication required" }); return true; }
    if (current.session.user.role !== "hr" || !auth.hasPermission(current, "documents.issue")) {
      sendJson(response, 403, { error: "Forbidden" }); return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      sendJson(response, 403, { error: "Request verification failed" }); return true;
    }
    const id = Number(match[2]);
    if (!Number.isSafeInteger(id) || id < 1) { sendJson(response, 404, { error: "Not found" }); return true; }
    const parsed = await readJsonBody(request);
    if (parsed.error || Object.keys(parsed.value).length !== 1 || parsed.value.confirmed !== true) {
      sendJson(response, 400, { error: "Confirm the physical signature and DRH stamp" }); return true;
    }
    const result = await recordManualSignature(db, { entityType: match[1] === "document-requests" ? "DOCUMENT_REQUEST" : "LEAVE_REQUEST",
      id, userId: current.session.userId, ip: request.socket.remoteAddress || null });
    sendJson(response, result.status, result.status === 200 ? { recorded: true } : { error: "Paper unavailable or already confirmed" });
    return true;
  } };
}
