import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { getPayrollRecord, listPayrollPeriods, listPayrollRecords, parsePayrollPeriod } from "../db/payroll.mjs";
import { sendJson } from "../lib/http.mjs";

const PERIODS = "/api/hr/payroll/periods";
const RECORDS = "/api/hr/payroll/records";

export function createPayrollFeature(auth, pool) {
  async function handle(request, response, pathname) {
    const periods = pathname === PERIODS;
    const list = /^\/api\/hr\/payroll\/periods\/([^/]+)\/records$/u.exec(pathname);
    const detail = /^\/api\/hr\/payroll\/records\/([^/]+)$/u.exec(pathname);
    if (!periods && !list && !detail) return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user?.role !== "hr" || !auth.hasPermission(current, "payroll.view")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const actor = { userId: current.session.userId, ip: request.socket.remoteAddress || null };
    try {
      if (periods) {
        const params = new URL(request.url, "http://localhost").searchParams;
        if ([...params.keys()].length) { sendJson(response, 400, { error: "Invalid payroll query" }); return true; }
        sendJson(response, 200, await listPayrollPeriods(pool, actor));
        return true;
      }
      if (list) {
        let periodId;
        try { periodId = decodeURIComponent(list[1]); } catch { sendJson(response, 400, { error: "Invalid payroll period" }); return true; }
        if (!parsePayrollPeriod(periodId)) { sendJson(response, 400, { error: "Invalid payroll period" }); return true; }
        const params = new URL(request.url, "http://localhost").searchParams;
        if ([...params.keys()].some(key => !["q", "page"].includes(key)) || params.getAll("q").length > 1 || params.getAll("page").length > 1) {
          sendJson(response, 400, { error: "Invalid payroll query" }); return true;
        }
        const pageText = params.get("page") || "1";
        if (!/^[1-9]\d{0,5}$/u.test(pageText)) { sendJson(response, 400, { error: "Invalid payroll page" }); return true; }
        const result = await listPayrollRecords(pool, { period: periodId, query: params.get("q") || "", page: Number(pageText) }, actor);
        sendJson(response, result.status, result.status === 200 ? {
          records: result.records, page: result.page, pageSize: result.pageSize, total: result.total
        } : { error: result.error });
        return true;
      }
      const result = await getPayrollRecord(pool, { recordId: detail[1] }, actor);
      sendJson(response, result.status, result.status === 200 ? { record: result.record } : { error: result.error });
      return true;
    } catch (error) {
      sendServiceFailure(response, error, "Payroll data unavailable");
      return true;
    }
  }
  return { handle };
}
