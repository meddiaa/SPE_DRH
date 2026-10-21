import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { appendAudit } from "../db/audit.mjs";
import { getActiveCareerReferences, getCareerReferenceSnapshot, getCareerReferenceVersions,
  publishCareerReferenceSnapshot } from "../db/career-references.mjs";

const ROOT = "/api/admin/career-references";
const POST_FIELDS = ["data", "source", "reason", "expectedVersion", "effectiveFrom"];
const exactBody = value => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === POST_FIELDS.length && POST_FIELDS.every(key => Object.hasOwn(value, key));

export async function getCareerReferences(pool, actor) {
  return inTransaction(pool, async db => {
    const active = await getActiveCareerReferences(db);
    const versions = await getCareerReferenceVersions(db);
    await appendAudit(db, { userId: actor.userId, action: "READ", entityType: "CAREER_REFERENCE_SNAPSHOTS",
      ip: actor.ip || null, description: "Admin career reference snapshots read",
      newValues: { activeVersion: active?.version ?? 0, versions: versions.length } });
    return { active, versions };
  });
}

export async function publishCareerReferences(pool, actor, body) {
  if (!exactBody(body)) return { status: 400, error: "Invalid career reference publication" };
  return publishCareerReferenceSnapshot(pool, { ...body, actorUserId: actor.userId, ip: actor.ip, authorize: actor.authorize });
}

export function createCareerReferencesFeature(auth, pool) {
  async function handle(request, response, pathname) {
    const historicalId = pathname.startsWith(`${ROOT}/`) ? pathname.slice(ROOT.length + 1) : null;
    const numericHistoricalId = historicalId && /^\d{1,10}$/u.test(historicalId) ? Number(historicalId) : null;
    const isCollection = pathname === ROOT;
    if (!isCollection && !(historicalId && numericHistoricalId && Number.isSafeInteger(numericHistoricalId))) return false;
    const expectedMethod = isCollection ? (request.method === "POST" ? "POST" : "GET") : "GET";
    if (request.method !== expectedMethod) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user?.role !== "admin" || !auth.hasPermission(current, "career_references.manage")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const actor = { userId: current.session.userId, ip: request.socket.remoteAddress || null };
    if (request.method === "GET") {
      if (historicalId) {
        let snapshot;
        try { snapshot = await inTransaction(pool, async db => {
          const value = await getCareerReferenceSnapshot(db, numericHistoricalId);
          await appendAudit(db, { userId: actor.userId, action: "READ", entityType: "CAREER_REFERENCE_SNAPSHOT",
            entityId: numericHistoricalId, ip: actor.ip, description: "Admin career reference snapshot read",
            newValues: { found: Boolean(value) } });
          return value;
        }); } catch (error) { sendServiceFailure(response, error, "Career references unavailable"); return true; }
        if (!snapshot) { sendJson(response, 404, { error: "Career reference snapshot unavailable" }); return true; }
        sendJson(response, 200, { snapshot }); return true;
      }
      try { sendJson(response, 200, await getCareerReferences(pool, actor)); }
      catch (error) { sendServiceFailure(response, error, "Career references unavailable"); }
      return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const parsed = await readJsonBody(request, 64 * 1024);
    if (parsed.error) { sendJson(response, parsed.error, { error: "Invalid JSON body" }); return true; }
    let result;
    try { result = await publishCareerReferences(pool, { ...actor,
      authorize: mutationAuthorizer(auth, request, current, "career_references.manage") }, parsed.value); }
    catch (error) { sendServiceFailure(response, error, "Career reference publication failed"); return true; }
    if (result.snapshot) sendJson(response, result.status, { snapshot: result.snapshot });
    else sendJson(response, result.status, result);
    return true;
  }
  return { handle };
}
