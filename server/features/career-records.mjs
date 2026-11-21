import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { getCareerRecordHistory, getCareerRecords, listCareerRecords, saveCareerRecord } from "../db/career-records.mjs";

const sections = new Set(["civil", "initial", "current"]);
const errorBody = result => result.fields ? { error: "INVALID_FIELDS", fields: result.fields } : { error: result.error || "Request failed" };
const idFrom = text => {
  if (!/^\d{1,10}$/u.test(text || "")) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
};
const badText = (value, max) => value.length > max || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);

export function createCareerRecordsFeature(auth, pool, protection, { civilRegistryRequired = false, registryProof } = {}) {
  async function handle(request, response, pathname) {
    const list = pathname === "/api/hr/career-records";
    const civilCreate = pathname === "/api/hr/career-records/civil";
    const detail = /^\/api\/hr\/employees\/(\d+)\/career-records$/u.exec(pathname);
    const history = /^\/api\/hr\/employees\/(\d+)\/career-records\/history$/u.exec(pathname);
    const save = /^\/api\/hr\/employees\/(\d+)\/career-records\/(civil|initial|current)$/u.exec(pathname);
    if (!list && !civilCreate && !detail && !history && !save) return false;

    const method = list || detail || history ? "GET" : "POST";
    if (request.method !== method) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: method }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    const permission = method === "GET" ? "employees.view" : "employees.manage";
    if (current.session.user.role !== "hr" || !auth.hasPermission(current, permission) ||
        (history && !auth.hasPermission(current, "history.view"))) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    if (method === "POST" && (!hasSameOrigin(request) ||
        !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"]))) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    if (!protection) { sendJson(response, 503, { error: "Career record protection unavailable" }); return true; }
    const common = { userId: current.session.userId, ip: request.socket.remoteAddress || null };
    try {
      if (list) {
        const params = new URL(request.url, "http://localhost").searchParams;
        const section = params.get("section") || "";
        const filters = { section, q: params.get("q") || "", name: params.get("name") || "",
          internalCode: params.get("internalCode") || "", status: params.get("status") || "" };
        const pageText = params.get("page") || "1";
        if (!sections.has(section) || Object.values(filters).some((value, index) => index > 0 && badText(value, index === 3 ? 64 : 100)) ||
            !/^[1-9]\d{0,5}$/u.test(pageText) || [...params.keys()].some(key => !["section", "q", "name", "internalCode", "status", "page"].includes(key))) {
          sendJson(response, 400, { error: "Invalid search" }); return true;
        }
        const result = await listCareerRecords(pool, { ...common, ...filters, page: Number(pageText) }, protection);
        sendJson(response, result.status, result.status === 200 ? {
          employees: result.employees, page: result.page, pageSize: result.pageSize, total: result.total
        } : errorBody(result));
        return true;
      }
      if (detail || history) {
        const employeeId = idFrom((detail || history)[1]);
        if (!employeeId) { sendJson(response, 404, { error: "Not found" }); return true; }
        const historyPage = history ? new URL(request.url, "http://localhost").searchParams.get("page") || "1" : "1";
        if (history && (!/^[1-9]\d{0,5}$/u.test(historyPage) ||
            [...new URL(request.url, "http://localhost").searchParams.keys()].some(key => key !== "page"))) {
          sendJson(response, 400, { error: "Invalid history page" }); return true;
        }
        const result = history ? await getCareerRecordHistory(pool, { ...common, employeeId, page: Number(historyPage) }, protection) :
          await getCareerRecords(pool, { ...common, employeeId }, protection);
        sendJson(response, result.status, result.status === 200 ? (history ? {
          history: result.history, page: result.page, pageSize: result.pageSize, total: result.total
        } : {
          employee: result.employee, records: result.records, links: result.links, references: result.references,
          formReferences: result.formReferences,
          ...(civilRegistryRequired || result.records?.civil?.data?.civilRegistryVerified ? { civilRegistryRequired: true } : {})
        }) : errorBody(result));
        return true;
      }

      const employeeId = save ? idFrom(save[1]) : null;
      if (save && !employeeId) { sendJson(response, 404, { error: "Not found" }); return true; }
      const section = save ? save[2] : "civil";
      const parsed = await readJsonBody(request);
      const body = parsed.value;
      const allowed = new Set(["data", "expectedVersion", "expectedCivilVersion", "reason"]);
      if (section === "civil") allowed.add("lookupProof");
      if (parsed.error || !body || Object.keys(body).some(key => !allowed.has(key)) ||
          !body.data || typeof body.data !== "object" || Array.isArray(body.data) ||
          !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0 ||
          (body.expectedCivilVersion !== undefined && (!Number.isSafeInteger(body.expectedCivilVersion) || body.expectedCivilVersion < 0)) ||
          (body.reason !== undefined && (typeof body.reason !== "string" || body.reason.length > 500 || badText(body.reason, 500))) ||
          (body.lookupProof !== undefined && (typeof body.lookupProof !== "string" || body.lookupProof.length > 100))) {
        sendJson(response, parsed.error || 400, { error: "Invalid career record" }); return true;
      }
      const result = await saveCareerRecord(pool, { ...common, section, employeeId, data: body.data,
        expectedVersion: body.expectedVersion, expectedCivilVersion: body.expectedCivilVersion, reason: body.reason,
        civilRegistryRequired,
        verifyCivilRegistry: data => registryProof?.verify(current.key, data, body.lookupProof) === true,
        authorize: mutationAuthorizer(auth, request, current, permission) }, protection);
      sendJson(response, result.status, result.status === 200 || result.status === 201 ? {
        employee: result.employee, record: result.record, links: result.links
      } : errorBody(result));
      return true;
    } catch (error) {
      sendServiceFailure(response, error);
      return true;
    }
  }
  return { handle };
}
