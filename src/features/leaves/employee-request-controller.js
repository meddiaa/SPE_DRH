import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { paperFieldValues, updatePaperDetail, validatePaperDetails } from "../documents/paper-fields.js";

const emptyDraft = () => ({ typeId: "", startDate: "", endDate: "", reason: "" });
const REASON_LIMIT = 1000;

export function isStrictIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidLeaveDateRange(startDate, endDate) {
  return isStrictIsoDate(startDate) && isStrictIsoDate(endDate) && endDate >= startDate &&
    (Date.parse(endDate) - Date.parse(startDate)) / 86400000 < 3650;
}

export function createEmployeeLeaveController({ state, draw }) {
  const canRequest = () => state.signedIn && state.role === "employee" && hasPermission(state, "requests.create");
  const currentFlow = (epoch, version) => state.authEpoch === epoch && state.employeeLeaveFlowVersion === version;

  async function readActiveTypes() {
    const result = await apiRequest("/api/leave-types");
    if (!result.ok || !Array.isArray(result.body?.types)) throw new Error("leave types unavailable");
    return result.body.types.filter(type => type?.active === true && typeof type.id === "string");
  }

  async function loadCatalog() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveCatalogLoading) return;
    const epoch = state.authEpoch;
    const version = state.employeeLeaveFlowVersion;
    state.employeeLeaveCatalogLoading = true;
    state.employeeLeaveCatalogError = "";
    state.employeeLeaveError = "";
    draw();
    try {
      const activeTypes = await readActiveTypes();
      if (!currentFlow(epoch, version) || !canRequest() || state.page !== "leaveRequest") return;
      state.employeeLeaveCatalog = activeTypes;
    } catch {
      if (currentFlow(epoch, version)) state.employeeLeaveCatalogError = "leaveCatalogUnavailable";
    } finally {
      if (currentFlow(epoch, version)) {
        state.employeeLeaveCatalogLoading = false;
        draw();
      }
    }
  }

  function chooseType(id) {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
    if (id && !state.employeeLeaveCatalog.some(type => type.id === id && type.active === true)) return;
    if (state.employeeLeaveDraft.typeId === id) return;
    state.employeeLeaveDraft.typeId = id;
    state.employeeLeaveDraft.details = {};
    state.employeeLeaveError = "";
    draw();
  }

  function updateDetail(key, value) {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
    const type = state.employeeLeaveCatalog.find(item => item.id === state.employeeLeaveDraft.typeId && item.active === true);
    if (!type?.templateKey) return;
    state.employeeLeaveDraft.details = updatePaperDetail(type.requestFields, state.employeeLeaveDraft.details || {}, key, value);
    state.employeeLeaveError = "";
  }

  function updateField(field, value) {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
    if (!["startDate", "endDate", "reason"].includes(field)) return;
    state.employeeLeaveDraft[field] = String(value ?? "");
    state.employeeLeaveError = "";
  }

  function validateDraft() {
    if (!state.employeeLeaveCatalog.some(type => type.id === state.employeeLeaveDraft.typeId && type.active === true)) {
      state.employeeLeaveError = "leaveTypeRequired";
      return false;
    }
    if (!isValidLeaveDateRange(state.employeeLeaveDraft.startDate, state.employeeLeaveDraft.endDate)) {
      state.employeeLeaveError = "leaveDatesInvalid";
      return false;
    }
    if (state.employeeLeaveDraft.reason.length > REASON_LIMIT) {
      state.employeeLeaveError = "leaveReasonTooLong";
      return false;
    }
    const type = state.employeeLeaveCatalog.find(item => item.id === state.employeeLeaveDraft.typeId && item.active === true);
    if (type?.templateKey) {
      const today = new Date().toISOString().slice(0, 10);
      const detailsError = validatePaperDetails(type.requestFields, state.employeeLeaveDraft.details || {}, { today, rejectFuture: true });
      if (detailsError) { state.employeeLeaveError = detailsError; return false; }
    }
    state.employeeLeaveError = "";
    return true;
  }

  function next() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1 ||
        state.employeeLeaveCatalogLoading || state.employeeLeaveCatalogError) return;
    if (!validateDraft()) { draw(); return; }
    state.employeeLeaveDraft.reason = state.employeeLeaveDraft.reason.trim();
    state.employeeLeaveStep = 2;
    draw(true);
  }

  function back() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 2 || state.employeeLeaveSubmitBusy) return;
    state.employeeLeaveStep = 1;
    state.employeeLeaveError = "";
    draw(true);
  }

  async function submit() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 2 || state.employeeLeaveSubmitBusy) return;
    if (!validateDraft()) {
      state.employeeLeaveStep = 1;
      draw(true);
      return;
    }
    const epoch = state.authEpoch;
    const version = state.employeeLeaveFlowVersion;
    state.employeeLeaveSubmitBusy = true;
    state.employeeLeaveError = "";
    draw();
    try {
      const activeTypes = await readActiveTypes();
      if (!currentFlow(epoch, version) || !canRequest() || state.page !== "leaveRequest") return;
      state.employeeLeaveCatalog = activeTypes;
      if (!state.employeeLeaveCatalog.some(type => type.id === state.employeeLeaveDraft.typeId && type.active === true)) {
        state.employeeLeaveDraft.typeId = "";
        state.employeeLeaveStep = 1;
        state.employeeLeaveError = "leaveTypeUnavailable";
        return;
      }
      const selectedType = state.employeeLeaveCatalog.find(type => type.id === state.employeeLeaveDraft.typeId);
      if (!isValidLeaveDateRange(state.employeeLeaveDraft.startDate, state.employeeLeaveDraft.endDate)) {
        state.employeeLeaveStep = 1;
        state.employeeLeaveError = "leaveDatesInvalid";
        return;
      }
      if (selectedType?.templateKey) {
        const detailsError = validatePaperDetails(selectedType.requestFields, state.employeeLeaveDraft.details || {},
          { today: new Date().toISOString().slice(0, 10), rejectFuture: true });
        if (detailsError) { state.employeeLeaveStep = 1; state.employeeLeaveError = detailsError; return; }
      }
      const requestBody = { ...state.employeeLeaveDraft, reason: state.employeeLeaveDraft.reason.trim() };
      if (selectedType?.templateKey) requestBody.details = paperFieldValues(selectedType.requestFields, state.employeeLeaveDraft.details || {});
      else delete requestBody.details;
      const result = await apiRequest("/api/leave-requests", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify(requestBody) });
      if (!currentFlow(epoch, version) || !canRequest() || state.page !== "leaveRequest") return;
      if (!result.ok || !result.body?.request) {
        state.employeeLeaveStep = 1;
        state.employeeLeaveError = result.status === 400 ? "leaveDatesInvalid" : "leaveRequestUnavailable";
        return;
      }
      const request = result.body.request;
      state.employeeLeaveRequests.unshift(request);
      state.employeeLeaveCreatedId = request.reference;
      state.employeeLeaveDraft.reason = request.reason;
      state.employeeLeaveStep = 3;
    } catch {
      if (currentFlow(epoch, version)) {
        state.employeeLeaveCatalogError = "leaveCatalogUnavailable";
        state.employeeLeaveStep = 1;
        state.employeeLeaveError = "leaveCatalogUnavailable";
      }
    } finally {
      if (currentFlow(epoch, version)) {
        state.employeeLeaveSubmitBusy = false;
        draw(true);
      }
    }
  }

  function startNewRequest() {
    if (!canRequest() || state.page !== "leaveRequest") return;
    state.employeeLeaveFlowVersion += 1;
    state.employeeLeaveDraft = { ...emptyDraft(), details: {} };
    state.employeeLeaveStep = 1;
    state.employeeLeaveCreatedId = null;
    state.employeeLeaveSubmitBusy = false;
    state.employeeLeaveError = "";
    state.employeeLeaveCatalogError = "";
    state.employeeLeaveCatalog = [];
    void loadCatalog();
  }

  return { loadCatalog, chooseType, updateField, updateDetail, next, back, submit, startNewRequest };
}
