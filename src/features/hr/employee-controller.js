import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { careerHistoryKinds } from "../../shared/career-history.js";

export function createEmployeeController({ state, draw }) {
  let requestVersion = 0;
  const historyVersions = new Map();

  async function loadEmployees(page = state.employeePage) {
    if (!state.signedIn || state.role !== "hr" || state.page !== "employees" || !hasPermission(state, "employees.view")) return;
    const version = ++requestVersion;
    const epoch = state.authEpoch;
    state.employeePage = Math.max(1, Number(page) || 1);
    state.employeeLoading = true;
    state.employeeError = "";
    draw();
    try {
      const params = new URLSearchParams({ q: state.employeeSearch.trim(), page: String(state.employeePage) });
      const result = await apiRequest(`/api/hr/employees?${params}`);
      if (version !== requestVersion || state.authEpoch !== epoch) return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw new Error("employee list unavailable");
      state.hrEmployees = result.body.employees;
      state.employeePage = Number(result.body.page) || state.employeePage;
      state.employeePageSize = Number(result.body.pageSize) || 25;
      state.employeeTotal = Number(result.body.total) || 0;
    } catch {
      if (version === requestVersion && state.authEpoch === epoch) state.employeeError = "employeeListUnavailable";
    } finally {
      if (version === requestVersion && state.authEpoch === epoch) { state.employeeLoading = false; draw(); }
    }
  }

  async function openEmployee(id) {
    if (!state.signedIn || state.role !== "hr" || state.page !== "employees" || !hasPermission(state, "employees.view") ||
        !/^\d+$/u.test(String(id)) || !state.hrEmployees.some(employee => String(employee.id) === String(id))) return;
    const version = ++requestVersion;
    const epoch = state.authEpoch;
    state.employeeSelectedId = Number(id);
    state.employeeDetail = null;
    state.employeeDetailLoading = true;
    state.employeeError = "";
    draw(true);
    try {
      const result = await apiRequest(`/api/hr/employees/${encodeURIComponent(id)}`);
      if (version !== requestVersion || state.authEpoch !== epoch || state.employeeSelectedId !== Number(id)) return;
      if (!result.ok || Number(result.body?.employee?.id) !== Number(id) ||
          (result.body.employee.career && Number(result.body.employee.career.links?.employeeId) !== Number(id)))
        throw new Error("employee dossier unavailable");
      state.employeeDetail = result.body.employee;
    } catch {
      if (version === requestVersion && state.authEpoch === epoch) state.employeeError = "employeeDossierUnavailable";
    } finally {
      if (version === requestVersion && state.authEpoch === epoch) { state.employeeDetailLoading = false; draw(true); }
    }
  }

  function backToList() {
    if (!state.signedIn || state.role !== "hr" || state.page !== "employees" || !hasPermission(state, "employees.view")) return;
    requestVersion += 1;
    state.employeeSelectedId = null;
    state.employeeDetail = null;
    state.employeeDetailLoading = false;
    state.employeeError = "";
    draw(true);
  }

  async function loadHistoryPage(kind, page) {
    const detail = state.employeeDetail;
    const previous = detail?.careerHistory?.[kind];
    if (!state.signedIn || state.role !== "hr" || state.page !== "employees" || !hasPermission(state, "employees.view") ||
        !careerHistoryKinds.includes(kind) || !previous || previous.loading || !Number.isSafeInteger(page) || page < 1 ||
        page > Math.max(1, Math.ceil(previous.total / previous.pageSize)) || Number(detail.id) !== state.employeeSelectedId) return;
    const epoch = state.authEpoch, version = (historyVersions.get(kind) || 0) + 1;
    historyVersions.set(kind, version);
    const current = () => state.signedIn && state.role === "hr" && state.page === "employees" &&
      state.authEpoch === epoch && state.employeeDetail === detail && state.employeeSelectedId === Number(detail.id) &&
      hasPermission(state, "employees.view") && historyVersions.get(kind) === version;
    previous.loading = true;
    previous.error = false;
    draw();
    try {
      const params = new URLSearchParams({ kind, page: String(page) });
      const result = await apiRequest(`/api/hr/employees/${encodeURIComponent(detail.id)}/career-history?${params}`);
      if (!current()) return;
      const body = result.body;
      if (!result.ok || Number(body?.employee?.id) !== Number(detail.id) || !Array.isArray(body.entries) ||
          body.entries.some(entry => entry.kind !== kind) || body.page !== page || !Number.isSafeInteger(body.total) || body.total < 0 ||
          !Number.isSafeInteger(body.pageSize) || body.pageSize < 1 || body.pageSize > 100)
        throw new Error("Employee history unavailable");
      detail.careerHistory[kind] = { entries: body.entries, page, pageSize: body.pageSize, total: body.total };
      const oldReferences = detail.careerHistory.references;
      detail.careerHistory.references = { active: body.references?.active || oldReferences?.active,
        snapshots: [...new Map([...(oldReferences?.snapshots || []), ...(body.references?.snapshots || [])].map(item => [item.id, item])).values()] };
    } catch { if (current()) previous.error = true; }
    finally { if (current()) { previous.loading = false; draw(); } }
  }

  return { loadEmployees, openEmployee, backToList, loadHistoryPage };
}
