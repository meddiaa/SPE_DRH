import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { mutationAuthorizer } from "../lib/authorization.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { exportCareerRegister, printCareerDossier } from "../db/career-exports.mjs";

const badText = (value, max) => typeof value !== "string" || value.length > max || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const statuses = new Set(["", "ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"]);

export function createCareerExportsFeature(auth, pool, protection, { exportRegister = exportCareerRegister, printDossier = printCareerDossier } = {}) {
  return { async handle(request, response, pathname) {
    const excel = pathname === "/api/hr/career-records/export";
    const print = /^\/api\/hr\/employees\/(\d+)\/career-records\/print$/u.exec(pathname);
    if (!excel && !print) return false;
    if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }, { Allow: "POST" }); return true; }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user.role !== "hr" || !auth.hasPermission(current, "employees.view") || !auth.hasPermission(current, "employees.export")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      await denyRequest(pool, request, response, 403, { error: "Request verification failed" }, current); return true;
    }
    if (!protection) { sendJson(response, 503, { error: "Career record protection unavailable" }); return true; }
    try {
      const params = new URL(request.url, "http://localhost").searchParams;
      const parsed = await readJsonBody(request);
      const body = parsed.value;
      const allowed = excel ? ["section", "lang", "q", "name", "internalCode", "status"] : ["lang"];
      if (parsed.error || !body || typeof body !== "object" || Array.isArray(body) ||
          [...params.keys()].length || Object.keys(body).some(key => !allowed.includes(key)) || !["fr", "en", "ar"].includes(body.lang)) {
        sendJson(response, parsed.error || 400, { error: "Invalid export request" }); return true;
      }
      const actor = { userId: current.session.userId, ip: request.socket.remoteAddress || null, lang: body.lang,
        authorize: mutationAuthorizer(auth, request, current, ["employees.view", "employees.export"]) };
      let result;
      if (excel) {
        const filters = { section: body.section, q: body.q ?? "", name: body.name ?? "", internalCode: body.internalCode ?? "", status: body.status ?? "" };
        if (!["civil", "initial", "current"].includes(filters.section) || badText(filters.q, 100) || badText(filters.name, 100) ||
            badText(filters.internalCode, 64) || badText(filters.status, 100) || !statuses.has(filters.status)) {
          sendJson(response, 400, { error: "Invalid export filters" }); return true;
        }
        result = await exportRegister(pool, { ...actor, ...filters }, protection);
      } else {
        const id = print[1];
        const employeeId = Number(id);
        if (!/^\d{1,10}$/u.test(id) || !Number.isSafeInteger(employeeId) || employeeId < 1) {
          sendJson(response, 404, { error: "Not found" }); return true;
        }
        const origin = `${request.socket.encrypted ? "https" : "http"}://${request.headers.host}`;
        result = await printDossier(pool, { ...actor, employeeId,
          stylesheetHref: `${origin}/src/features/hr/career-print.css` }, protection);
      }
      if (result.status !== 200) {
        sendJson(response, result.status, { error: result.error || "Output unavailable", ...(result.limit ? { limit: result.limit } : {}) }); return true;
      }
      const bytes = Buffer.isBuffer(result.body) ? result.body : Buffer.from(result.body, "utf8");
      response.writeHead(200, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
        "Content-Length": bytes.length,
        ...(excel ? { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="career-register-${body.section}.xlsx"` } : {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'; script-src 'none'; style-src 'self'; font-src 'self'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }) });
      response.end(bytes);
    } catch (error) { sendServiceFailure(response, error, "Output unavailable"); }
    return true;
  } };
}
