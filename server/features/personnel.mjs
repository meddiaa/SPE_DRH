import { denyRequest, sendServiceFailure } from "../lib/security-events.mjs";
import { sendJson } from "../lib/http.mjs";
import { inTransaction } from "../db/mysql.mjs";
import { appendAudit } from "../db/audit.mjs";
import { getPersonnelDossier, listPersonnel } from "../db/personnel.mjs";
import { readCareerRecords } from "../db/career-records.mjs";
import { readCareerHistoryPage } from "../db/career-history.mjs";
import { careerHistoryKinds } from "../../src/shared/career-history.js";

const EMPLOYMENT_STATUSES = new Set(["ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"]);
const hasInvalidText = (value, maximum) => value.length > maximum || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);

export function createPersonnelFeature(auth, pool, protection) {
  async function handle(request, response, pathname) {
    const list = pathname === "/api/hr/employees";
    const detail = /^\/api\/hr\/employees\/(\d+)$/u.exec(pathname);
    if (!list && !detail) return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" }); return true;
    }
    const current = await auth.getSession(request);
    if (!current) { await denyRequest(pool, request, response, 401, { error: "Authentication required" }, current); return true; }
    if (current.session.user.role !== "hr" || !auth.hasPermission(current, "employees.view")) {
      await denyRequest(pool, request, response, 403, { error: "Forbidden" }, current); return true;
    }
    const ip = request.socket.remoteAddress || null;
    const userId = current.session.userId;
    if (list) {
      const params = new URL(request.url, "http://localhost").searchParams;
      const query = (params.get("q") || "").trim();
      const name = (params.get("name") || "").trim();
      const internalCode = (params.get("internalCode") || "").trim();
      const status = (params.get("status") || "").trim();
      const pageText = params.get("page") || "1";
      if (hasInvalidText(query, 100) || hasInvalidText(name, 100) || hasInvalidText(internalCode, 64) ||
          (status && !EMPLOYMENT_STATUSES.has(status)) ||
          !/^[1-9]\d{0,5}$/u.test(pageText)) {
        sendJson(response, 400, { error: "Invalid search" }); return true;
      }
      const result = await inTransaction(pool, async db => {
        const page = await listPersonnel(db, { query, name, internalCode, status, page: Number(pageText) });
        await appendAudit(db, { userId, action: "READ", entityType: "EMPLOYEE_LIST", ip,
          description: "RH personnel list read", newValues: { page: page.page, results: page.employees.length } });
        return page;
      });
      sendJson(response, 200, result); return true;
    }
    const id = Number(detail[1]);
    if (!Number.isSafeInteger(id) || id < 1) { sendJson(response, 404, { error: "Not found" }); return true; }
    if (!protection) { sendJson(response, 503, { error: "Employee dossier unavailable" }); return true; }
    try {
      const result = await inTransaction(pool, async db => {
        const fresh = await auth.getSession(request, db, { lock: true });
        if (!fresh || fresh.key !== current.key || fresh.session.userId !== userId ||
            fresh.session.user.role !== "hr" || !auth.hasPermission(fresh, "employees.view")) {
          return { status: 403, error: "Forbidden" };
        }
        const employee = await getPersonnelDossier(db, id);
        if (!employee) return { status: 404, error: "Not found" };
        const career = await readCareerRecords(db, id, protection);
        if (career.status !== 200) return { status: career.status, error: "Employee dossier unavailable" };
        employee.career = { records: career.records, links: career.links,
          references: career.references, formReferences: career.formReferences };
        const history = { references: career.references };
        for (const kind of careerHistoryKinds) {
          const page = await readCareerHistoryPage(db, { employeeId: id, kind }, protection, history.references);
          if (page.status !== 200) return { status: page.status, error: "Employee dossier unavailable" };
          history.references = page.references;
          history[kind] = { entries: page.entries, page: page.page, pageSize: page.pageSize, total: page.total };
        }
        employee.careerHistory = history;
        await appendAudit(db, { userId, action: "READ", entityType: "EMPLOYEE",
          entityId: id, ip, description: "RH personnel dossier and linked career records/history read",
          newValues: { civilVersion: career.links.civilVersion, initialVersion: career.links.initialVersion,
            currentVersion: career.links.currentVersion, history: Object.fromEntries(careerHistoryKinds.map(kind =>
              [kind, { page: history[kind].page, total: history[kind].total,
                entries: history[kind].entries.map(entry => ({ id: entry.id, version: entry.version })) }])) } });
        return { status: 200, employee };
      });
      sendJson(response, result.status, result.employee ? { employee: result.employee } : { error: result.error });
    } catch (error) { sendServiceFailure(response, error, "Employee dossier unavailable"); }
    return true;
  }
  return { handle };
}
