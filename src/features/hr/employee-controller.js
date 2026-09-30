import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";

export function createEmployeeController({ state, draw }) {
  let requestVersion = 0;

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
      if (!result.ok || !result.body?.employee) throw new Error("employee dossier unavailable");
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

  return { loadEmployees, openEmployee, backToList };
}
