import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";

const allowed = state => state.signedIn && state.role === "hr" && state.page === "payroll" &&
  hasPermission(state, "payroll.view") && !state.presentationMode;
const periodIdPattern = /^\d{4}-(0[1-9]|1[0-2])$/u;
const recordIdPattern = /^[1-9]\d{0,18}$/u;

export function createPayrollController({ state, draw }) {
  let periodsVersion = 0;
  let recordsVersion = 0;
  let detailVersion = 0;
  const clear = () => {
    periodsVersion += 1;
    recordsVersion += 1;
    detailVersion += 1;
    state.payrollPeriods = [];
    state.payrollPeriod = "";
    state.payrollSearch = "";
    state.payrollPeriodLoading = false;
    state.payrollRecords = [];
    state.payrollRecordsLoading = false;
    state.payrollPage = 1;
    state.payrollPageSize = 25;
    state.payrollTotal = 0;
    state.payrollSelectedRecordId = null;
    state.payrollDetail = null;
    state.payrollDetailLoading = false;
    state.payrollError = "";
  };

  async function loadPeriods() {
    if (!allowed(state)) return;
    const version = ++periodsVersion;
    const epoch = state.authEpoch;
    state.payrollPeriodLoading = true;
    state.payrollError = "";
    draw();
    try {
      const result = await apiRequest("/api/hr/payroll/periods");
      if (version !== periodsVersion || epoch !== state.authEpoch || !allowed(state)) return;
      if (!result.ok || !Array.isArray(result.body?.periods)) throw new Error("payroll periods unavailable");
      state.payrollPeriods = result.body.periods.filter(period => period && periodIdPattern.test(period.id) &&
        Number.isInteger(period.year) && Number.isInteger(period.month) && typeof period.status === "string");
      if (!state.payrollPeriods.some(period => period.id === state.payrollPeriod)) {
        state.payrollPeriod = state.payrollPeriods[0]?.id || "";
      }
      if (state.payrollPeriod) await loadRecords(1);
    } catch {
      if (version === periodsVersion && epoch === state.authEpoch && allowed(state)) state.payrollError = "payrollUnavailable";
    } finally {
      if (version === periodsVersion && epoch === state.authEpoch && allowed(state)) { state.payrollPeriodLoading = false; draw(); }
    }
  }

  async function loadRecords(page = 1) {
    if (!allowed(state) || !periodIdPattern.test(state.payrollPeriod || "")) return;
    const version = ++recordsVersion;
    const epoch = state.authEpoch;
    const period = state.payrollPeriod;
    state.payrollPage = Math.max(1, Number(page) || 1);
    state.payrollRecordsLoading = true;
    state.payrollRecords = [];
    state.payrollTotal = 0;
    state.payrollSelectedRecordId = null;
    state.payrollDetail = null;
    state.payrollDetailLoading = false;
    detailVersion += 1;
    state.payrollError = "";
    draw();
    try {
      const params = new URLSearchParams({ q: String(state.payrollSearch || "").trim(), page: String(state.payrollPage) });
      const result = await apiRequest(`/api/hr/payroll/periods/${encodeURIComponent(period)}/records?${params}`);
      if (version !== recordsVersion || epoch !== state.authEpoch || state.page !== "payroll" || state.payrollPeriod !== period || !allowed(state)) return;
      if (!result.ok || !Array.isArray(result.body?.records)) throw new Error("payroll records unavailable");
      state.payrollRecords = result.body.records.filter(record => record && recordIdPattern.test(String(record.id)) &&
        typeof record.employeeNumber === "string" && typeof record.name === "string" && typeof record.status === "string");
      state.payrollPage = Number(result.body.page) || state.payrollPage;
      state.payrollPageSize = Number(result.body.pageSize) || 25;
      state.payrollTotal = Number(result.body.total) || 0;
    } catch {
      if (version === recordsVersion && epoch === state.authEpoch && allowed(state)) state.payrollError = "payrollUnavailable";
    } finally {
      if (version === recordsVersion && epoch === state.authEpoch && allowed(state)) { state.payrollRecordsLoading = false; draw(); }
    }
  }

  async function openRecord(id) {
    if (!allowed(state) || !recordIdPattern.test(String(id || "")) ||
        !state.payrollRecords.some(record => String(record.id) === String(id))) return;
    const version = ++detailVersion;
    const epoch = state.authEpoch;
    state.payrollSelectedRecordId = String(id);
    state.payrollDetail = null;
    state.payrollDetailLoading = true;
    state.payrollError = "";
    draw(true);
    try {
      const result = await apiRequest(`/api/hr/payroll/records/${encodeURIComponent(id)}`);
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== "payroll" ||
          state.payrollSelectedRecordId !== String(id) || !allowed(state)) return;
      if (!result.ok || result.body?.record?.id !== String(id)) throw new Error("payroll detail unavailable");
      state.payrollDetail = result.body.record;
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && allowed(state)) state.payrollError = "payrollUnavailable";
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && allowed(state)) { state.payrollDetailLoading = false; draw(true); }
    }
  }

  function backToList() {
    if (!allowed(state)) return;
    detailVersion += 1;
    state.payrollSelectedRecordId = null;
    state.payrollDetail = null;
    state.payrollDetailLoading = false;
    state.payrollError = "";
    draw(true);
  }

  return { loadPeriods, loadRecords, openRecord, backToList, clear };
}
