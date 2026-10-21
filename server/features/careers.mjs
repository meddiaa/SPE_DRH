import { denyRequest } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { appendAudit } from "../db/audit.mjs";
import { careerOptions, recordCareerDecision } from "../db/careers.mjs";

const eventTypes = new Set(["APPOINTMENT", "PROMOTION", "GRADE_CHANGE", "POSITION_CHANGE", "TRANSFER"]);
const permittedFields = new Set(["type", "effectiveDate", "decisionNumber", "decisionDate", "description",
  "directionId", "positionId", "gradeId", "expectedVersion"]);
const validText = (value, minimum, maximum) => typeof value === "string" && value === value.trim() &&
  [...value].length >= minimum && [...value].length <= maximum &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(value);
const validDescription = value => typeof value === "string" && value === value.trim() &&
  [...value].length <= 2000 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(value.replace(/\r?\n/gu, ""));
const validDate = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1900 && year <= 2100 && date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
const validId = value => value === null || Number.isSafeInteger(value) && value > 0;
const todayInAlgiers = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit"
}).format(new Date());

function validDecision(value) {
  const today = todayInAlgiers();
  return value && Object.keys(value).every(key => permittedFields.has(key)) &&
    eventTypes.has(value.type) && validDate(value.effectiveDate) && validDate(value.decisionDate) &&
    value.effectiveDate <= today && value.decisionDate <= today &&
    validText(value.decisionNumber, 1, 100) &&
    (value.description === undefined || validDescription(value.description)) &&
    ["directionId", "positionId", "gradeId"].every(key => Object.hasOwn(value, key) && validId(value[key])) &&
    Number.isSafeInteger(value.expectedVersion) && value.expectedVersion >= 0;
}

export function createCareerFeature(auth, pool) {
  async function handle(request, response, pathname) {
    const options = pathname === "/api/hr/careers/options";
    const event = /^\/api\/hr\/employees\/(\d+)\/career-events$/u.exec(pathname);
    if (!options && !event) return false;
    const method = options ? "GET" : "POST";
    if (request.method !== method) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: method }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user.role !== "hr" ||
        !auth.hasPermission(current, options ? "employees.view" : "employees.manage")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const userId = current.session.userId;
    const ip = request.socket.remoteAddress || null;
    if (options) {
      const result = await inTransaction(pool, async db => {
        const references = await careerOptions(db);
        await appendAudit(db, { userId, action: "READ", entityType: "CAREER_OPTIONS", ip,
          description: "RH career reference lists read" });
        return references;
      });
      sendJson(response, 200, result); return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    const employeeId = Number(event[1]);
    if (!Number.isSafeInteger(employeeId) || employeeId < 1) {
      sendJson(response, 404, { error: "Not found" }); return true;
    }
    const parsed = await readJsonBody(request);
    if (parsed.error || !validDecision(parsed.value)) {
      sendJson(response, parsed.error || 400, { error: "Invalid career decision" }); return true;
    }
    const result = await recordCareerDecision(pool, { employeeId, decision: parsed.value, userId, ip,
      authorize: mutationAuthorizer(auth, request, current, "employees.manage") });
    sendJson(response, result.status, result.employee ? { employee: result.employee } : { error: result.error });
    return true;
  }
  return { handle };
}
