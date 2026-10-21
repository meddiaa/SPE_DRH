import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { getCareerHistory, getCareerHistoryRevisions, saveCareerHistory } from "../db/career-history.mjs";
import { careerHistoryKinds } from "../../src/shared/career-history.js";

const kinds = new Set(careerHistoryKinds);
const idFrom = text => /^\d{1,10}$/u.test(text || "") && Number.isSafeInteger(Number(text)) && Number(text) > 0 ? Number(text) : null;
const positive = value => Number.isSafeInteger(value) && value > 0;
const sendResult = (response, result) => {
  const { status, ...body } = result;
  sendJson(response, status, body);
};

export function createCareerHistoryFeature(auth, pool, protection) {
  async function handle(request, response, pathname) {
    const match = /^\/api\/hr\/employees\/(\d+)\/career-history(?:\/(rank|senior-position|senior-function)(?:\/(\d+)(\/revisions)?)?)?$/u.exec(pathname);
    if (!match) return false;
    const listing = !match[2];
    const revisions = Boolean(match[4]);
    const method = listing || revisions ? "GET" : "POST";
    if (request.method !== method) { sendJson(response, 405, { error: "Method not allowed" }, { Allow: method }); return true; }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user.role !== "hr" || !auth.hasPermission(current, method === "GET" ? "employees.view" : "employees.manage") ||
        (revisions && !auth.hasPermission(current, "history.view"))) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    if (method === "POST" && (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"]))) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    if (!protection) { sendJson(response, 503, { error: "Career record protection unavailable" }); return true; }
    try {
      const employeeId = idFrom(match[1]);
      const entryId = match[3] ? idFrom(match[3]) : null;
      if (!employeeId || (match[3] && !entryId)) { sendJson(response, 404, { error: "Not found" }); return true; }
      const params = new URL(request.url, "http://localhost").searchParams;
      const kind = listing ? params.get("kind") : match[2];
      const page = params.get("page") || "1";
      if (!kinds.has(kind) || [...params.keys()].some(key => !(listing ? ["kind", "page"] : revisions ? ["page"] : []).includes(key)) ||
          [...new Set(params.keys())].some(key => params.getAll(key).length !== 1) ||
          !/^[1-9]\d{0,5}$/u.test(page) || Number(page) > 100000) {
        sendJson(response, 400, { error: "Invalid career history" }); return true;
      }
      const common = { employeeId, kind, userId: current.session.userId, ip: request.socket.remoteAddress || null };
      if (method === "GET") {
        const result = revisions ? await getCareerHistoryRevisions(pool, { ...common, entryId, page: Number(page) }, protection) :
          await getCareerHistory(pool, { ...common, page: Number(page) }, protection);
        sendResult(response, result); return true;
      }
      const parsed = await readJsonBody(request);
      const body = parsed.value;
      const allowed = new Set(["data", "expectedCivilVersion", "referenceVersion", ...(entryId ? ["expectedVersion", "reason"] : [])]);
      if (parsed.error || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !allowed.has(key)) ||
          !body.data || typeof body.data !== "object" || Array.isArray(body.data) || !positive(body.expectedCivilVersion) ||
          (body.referenceVersion !== undefined && !positive(body.referenceVersion)) ||
          (entryId && (!positive(body.expectedVersion) || typeof body.reason !== "string" || body.reason.length < 5 || body.reason.length > 500 ||
            body.reason !== body.reason.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(body.reason)))) {
        sendJson(response, parsed.error || 400, { error: "Invalid career history" }); return true;
      }
      sendResult(response, await saveCareerHistory(pool, { ...common, entryId, ...body,
        authorize: mutationAuthorizer(auth, request, current, "employees.manage") }, protection));
      return true;
    } catch (error) {
      sendServiceFailure(response, error); return true;
    }
  }
  return { handle };
}
