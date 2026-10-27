import { createSubmissionKey } from "../../api/submission-key.js";
import { apiRequest, updateRequestPageSummary } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { paperFieldValues, updatePaperDetail, validatePaperDetails } from "../documents/paper-fields.js";
import { algeriaToday } from "../../shared/career-dates.js";
import { calendarCharges, leaveDurationPolicy, normalizeLeaveReason, parseLeaveDate,
  validLeaveReason, validateLeavePeriod } from "../../shared/leave-rules.js";

const emptyDraft = () => ({ typeId: "", startDate: "", endDate: "", reason: "", details: {} });
const REASON_LIMIT = 1000;
const errorKeys = Object.freeze({
  LEAVE_DATES_INVALID: "leaveDatesInvalid",
  LEAVE_DURATION_EXCEEDED: "leaveDurationExceeded",
  LEAVE_TYPE_UNCONFIGURED: "leaveTypeNotRequestable",
  LEAVE_TEMPLATE_UNAVAILABLE: "leaveTemplateUnavailable",
  LEAVE_MEDICAL_DATE_REQUIRED: "leaveMedicalDateRequired",
  LEAVE_INVALID_FIELDS: "leaveRequestFieldsInvalid",
  LEAVE_BALANCE_INSUFFICIENT: "leaveBalanceInsufficient",
  LEAVE_OVERLAP: "leaveOverlap",
  LEAVE_REVIEW_REQUIRED: "leaveReviewRequired"
});
const allowedErrorFields = new Set(["typeId", "startDate", "endDate", "reason", "details", "medicalCertificateDate"]);

export function isStrictIsoDate(value) { return !!parseLeaveDate(value); }
export function isValidLeaveDateRange(startDate, endDate) { return !!calendarCharges(startDate, endDate); }

function addCalendarDays(value, days) {
  const date = parseLeaveDate(value);
  if (!date || !Number.isInteger(days)) return "";
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function safeShortages(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(item => Number.isSafeInteger(item?.year) && item.year >= 1900 && item.year <= 2100 &&
    Number.isSafeInteger(item?.missingDays) && item.missingDays > 0 && item.missingDays <= 3650)
    .map(item => ({ year: item.year, missingDays: item.missingDays }));
}

function validateBalanceRows(value) {
  if (!Array.isArray(value)) return null;
  const seen = new Set();
  const rows = [];
  for (const row of value) {
    if (!row || typeof row.typeId !== "string" || !row.typeId || !Number.isSafeInteger(row.year) ||
        row.year < 1900 || row.year > 2100 || !Number.isSafeInteger(row.allocatedDays) || row.allocatedDays < 0 ||
        !Number.isSafeInteger(row.usedDays) || row.usedDays < 0 || !Number.isSafeInteger(row.reservedDays) ||
        row.reservedDays < 0 || !Number.isSafeInteger(row.availableDays) ||
        row.availableDays !== row.allocatedDays - row.usedDays - row.reservedDays) return null;
    const key = `${row.typeId}:${row.year}`;
    if (seen.has(key)) return null;
    seen.add(key);
    rows.push({ typeId: row.typeId, year: row.year, allocatedDays: row.allocatedDays,
      usedDays: row.usedDays, reservedDays: row.reservedDays, availableDays: row.availableDays });
  }
  return rows;
}

export function createEmployeeLeaveController({ state, draw }) {
  const submissionKey = createSubmissionKey();
  const canRequest = () => state.signedIn && state.role === "employee" && hasPermission(state, "requests.create");
  const currentFlow = (epoch, version) => state.authEpoch === epoch && state.employeeLeaveFlowVersion === version;
  const currentRequestFlow = (epoch, version) => currentFlow(epoch, version) && canRequest() && state.page === "leaveRequest";

  function clearValidation() {
    state.employeeLeaveError = "";
    state.employeeLeaveErrorFields = [];
    state.employeeLeaveBalanceShortages = [];
  }

  function updateFixedEndDate() {
    const type = state.employeeLeaveCatalog.find(item => item.id === state.employeeLeaveDraft.typeId);
    const days = leaveDurationPolicy(type).fixedDays;
    if (days === null) return;
    if (!isStrictIsoDate(state.employeeLeaveDraft.startDate)) {
      state.employeeLeaveDraft.endDate = "";
      return;
    }
    state.employeeLeaveDraft.endDate = addCalendarDays(state.employeeLeaveDraft.startDate, days - 1);
  }

  async function readActiveTypes() {
    const result = await apiRequest("/api/leave-types");
    if (!result.ok || !Array.isArray(result.body?.types)) throw new Error("leave types unavailable");
    return result.body.types.filter(type => type?.active === true && typeof type.id === "string");
  }

  async function readBalances() {
    const result = await apiRequest("/api/leave-balances");
    const rows = validateBalanceRows(result.body?.balances);
    if (!result.ok || !rows) throw new Error("leave balances unavailable");
    return rows;
  }

  async function loadCatalog() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveCatalogLoading) return;
    const epoch = state.authEpoch;
    const version = state.employeeLeaveFlowVersion;
    state.employeeLeaveCatalogLoading = true;
    state.employeeLeaveBalanceLoading = true;
    state.employeeLeaveCatalogError = "";
    state.employeeLeaveBalanceError = "";
    clearValidation();
    draw();
    try {
      try {
        const activeTypes = await readActiveTypes();
        if (!currentRequestFlow(epoch, version)) return;
        state.employeeLeaveCatalog = activeTypes;
      } catch {
        if (currentRequestFlow(epoch, version)) state.employeeLeaveCatalogError = "leaveCatalogUnavailable";
      }
      try {
        const balances = await readBalances();
        if (!currentRequestFlow(epoch, version)) return;
        state.leaveBalances = balances;
        state.employeeLeaveBalanceError = "";
      } catch {
        if (currentRequestFlow(epoch, version)) {
          state.leaveBalances = [];
          state.employeeLeaveBalanceError = "leaveBalanceUnavailable";
        }
      }
    } finally {
      if (currentFlow(epoch, version)) {
        state.employeeLeaveCatalogLoading = false;
        state.employeeLeaveBalanceLoading = false;
        if (state.page === "leaveRequest") draw();
      }
    }
  }

  function chooseType(id) {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
    const type = state.employeeLeaveCatalog.find(item => item.id === id && item.active === true);
    if (id && !type) return;
    if (type && (type.requestable !== true || !leaveDurationPolicy(type).configured)) {
      clearValidation();
      state.employeeLeaveError = type.unavailableReason === "LEAVE_TEMPLATE_UNAVAILABLE" ? "leaveTemplateUnavailable" : "leaveTypeNotRequestable";
      draw();
      return;
    }
    if (state.employeeLeaveDraft.typeId === id) return;
    state.employeeLeaveDraft.typeId = id;
    state.employeeLeaveDraft.details = {};
    updateFixedEndDate();
    clearValidation();
    draw();
  }

  function updateDetail(key, value) {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
    const type = state.employeeLeaveCatalog.find(item => item.id === state.employeeLeaveDraft.typeId && item.active === true);
    if (!type?.templateKey) return;
    state.employeeLeaveDraft.details = updatePaperDetail(type.requestFields, state.employeeLeaveDraft.details || {}, key, value);
    clearValidation();
  }

  function updateField(field, value) {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1) return;
    if (!["startDate", "endDate", "reason"].includes(field)) return;
    state.employeeLeaveDraft[field] = String(value ?? "");
    if (field === "startDate") updateFixedEndDate();
    clearValidation();
    if (field !== "reason") {
      const focusedId = globalThis.document?.activeElement?.id;
      draw();
      if (focusedId) globalThis.document?.getElementById?.(focusedId)?.focus?.({ preventScroll: true });
    }
  }

  function setRuleError(result, type) {
    const today = algeriaToday();
    const beforeToday = result.code === "LEAVE_DATES_INVALID" && result.fields?.includes("startDate") &&
      parseLeaveDate(state.employeeLeaveDraft.startDate) && state.employeeLeaveDraft.startDate < today &&
      !["sick-leave", "maternity-leave"].includes(type?.templateKey);
    const fixedDuration = result.code === "LEAVE_DURATION_EXCEEDED" && leaveDurationPolicy(type).fixedDays !== null;
    state.employeeLeaveError = beforeToday ? "leaveStartDateBeforeToday" :
      fixedDuration ? "leaveDurationInvalid" : errorKeys[result.code] || "leaveDatesInvalid";
    state.employeeLeaveErrorFields = result.fields || [];
  }

  function validateDraft() {
    const type = state.employeeLeaveCatalog.find(item => item.id === state.employeeLeaveDraft.typeId && item.active === true);
    if (!type) {
      state.employeeLeaveError = state.employeeLeaveDraft.typeId ? "leaveTypeUnavailable" : "leaveTypeRequired";
      state.employeeLeaveErrorFields = ["typeId"];
      return null;
    }
    if (type.requestable !== true || !leaveDurationPolicy(type).configured) {
      state.employeeLeaveError = type.unavailableReason === "LEAVE_TEMPLATE_UNAVAILABLE" ? "leaveTemplateUnavailable" : "leaveTypeNotRequestable";
      state.employeeLeaveErrorFields = ["typeId"];
      return null;
    }
    const normalizedReason = normalizeLeaveReason(state.employeeLeaveDraft.reason);
    if ([...normalizedReason].length > REASON_LIMIT) {
      state.employeeLeaveError = "leaveReasonTooLong";
      state.employeeLeaveErrorFields = ["reason"];
      return null;
    }
    if (!validLeaveReason(normalizedReason)) {
      state.employeeLeaveError = "leaveReasonInvalid";
      state.employeeLeaveErrorFields = ["reason"];
      return null;
    }
    const period = validateLeavePeriod({ startDate: state.employeeLeaveDraft.startDate,
      endDate: state.employeeLeaveDraft.endDate, type, details: state.employeeLeaveDraft.details || {},
      submittedOn: algeriaToday() });
    if (!period.ok) {
      setRuleError(period, type);
      return null;
    }
    if (type.templateKey) {
      const detailsError = validatePaperDetails(type.requestFields, state.employeeLeaveDraft.details || {},
        { today: algeriaToday(), rejectFuture: true });
      if (detailsError) {
        state.employeeLeaveError = detailsError;
        state.employeeLeaveErrorFields = ["details"];
        return null;
      }
    }
    state.employeeLeaveDraft.reason = normalizedReason;
    state.employeeLeaveError = "";
    state.employeeLeaveErrorFields = [];
    return { type, period, reason: normalizedReason };
  }

  function balanceShortages(type, period) {
    if (!type.requiresBalance) return [];
    const groupId = type.balanceGroup || type.id;
    return period.charges.flatMap(charge => {
      const balance = state.leaveBalances.find(item => item.typeId === groupId && item.year === charge.year);
      const availableDays = balance?.availableDays ?? 0;
      return availableDays < charge.days ? [{ year: charge.year, missingDays: charge.days - availableDays }] : [];
    });
  }

  async function refreshBalances(epoch, version) {
    state.employeeLeaveBalanceLoading = true;
    state.employeeLeaveBalanceError = "";
    draw();
    try {
      const balances = await readBalances();
      if (!currentRequestFlow(epoch, version)) return false;
      state.leaveBalances = balances;
      state.employeeLeaveBalanceError = "";
      return true;
    } catch {
      if (currentRequestFlow(epoch, version)) {
        state.leaveBalances = [];
        state.employeeLeaveBalanceError = "leaveBalanceUnavailable";
      }
      return false;
    } finally {
      if (currentFlow(epoch, version)) {
        state.employeeLeaveBalanceLoading = false;
        if (state.page === "leaveRequest") draw();
      }
    }
  }

  async function next() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 1 ||
        state.employeeLeaveCatalogLoading || state.employeeLeaveBalanceLoading || state.employeeLeaveCatalogError) return;
    const validated = validateDraft();
    if (!validated) { draw(); return; }
    const epoch = state.authEpoch;
    const version = state.employeeLeaveFlowVersion;
    if (validated.type.requiresBalance) {
      if (!await refreshBalances(epoch, version) || !currentRequestFlow(epoch, version)) {
        if (currentRequestFlow(epoch, version)) draw();
        return;
      }
      const latest = validateDraft();
      if (!latest) { draw(); return; }
      const shortages = balanceShortages(latest.type, latest.period);
      if (shortages.length) {
        state.employeeLeaveError = "leaveBalanceInsufficient";
        state.employeeLeaveErrorFields = ["startDate", "endDate"];
        state.employeeLeaveBalanceShortages = shortages;
        draw();
        return;
      }
    }
    state.employeeLeaveStep = 2;
    draw(true);
  }

  function back() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 2 || state.employeeLeaveSubmitBusy) return;
    state.employeeLeaveStep = 1;
    clearValidation();
    draw(true);
  }

  function applyServerError(result, type) {
    const body = result.body || {};
    const code = body.code;
    const fields = Array.isArray(body.fields) ? body.fields.filter(field => typeof field === "string" &&
      (allowedErrorFields.has(field) || type?.requestFields?.some(item => item.key === field))) : [];
    const beforeToday = code === "LEAVE_DATES_INVALID" && fields.includes("startDate") &&
      parseLeaveDate(state.employeeLeaveDraft.startDate) && state.employeeLeaveDraft.startDate < algeriaToday() &&
      !["sick-leave", "maternity-leave"].includes(type?.templateKey);
    const fixedDuration = code === "LEAVE_DURATION_EXCEEDED" && leaveDurationPolicy(type).fixedDays !== null;
    const invalidReason = code === "LEAVE_INVALID_FIELDS" && fields.includes("reason");
    const employeeError = beforeToday ? "leaveStartDateBeforeToday" : fixedDuration ? "leaveDurationInvalid" :
      invalidReason ? "leaveReasonInvalid" : errorKeys[code] ||
      (result.status === 400 ? "leaveRequestFieldsInvalid" : "leaveRequestUnavailable");
    state.employeeLeaveError = employeeError;
    state.employeeLeaveErrorFields = fields;
    state.employeeLeaveBalanceShortages = safeShortages(body.shortages);
  }

  async function submit() {
    if (!canRequest() || state.page !== "leaveRequest" || state.employeeLeaveStep !== 2 ||
        state.employeeLeaveSubmitBusy || state.employeeLeaveBalanceLoading) return;
    const initial = validateDraft();
    if (!initial) {
      state.employeeLeaveStep = 1;
      draw(true);
      return;
    }
    const epoch = state.authEpoch;
    const version = state.employeeLeaveFlowVersion;
    let phase = "types";
    state.employeeLeaveSubmitBusy = true;
    state.employeeLeaveError = "";
    state.employeeLeaveErrorFields = [];
    state.employeeLeaveBalanceShortages = [];
    state.employeeLeaveBalanceError = "";
    draw();
    try {
      const activeTypes = await readActiveTypes();
      if (!currentRequestFlow(epoch, version)) return;
      state.employeeLeaveCatalog = activeTypes;
      let validated = validateDraft();
      if (!validated) { state.employeeLeaveStep = 1; return; }
      if (validated.type.requiresBalance) {
        phase = "balance";
        state.employeeLeaveBalanceLoading = true;
        const balances = await readBalances();
        if (!currentRequestFlow(epoch, version)) return;
        state.leaveBalances = balances;
        state.employeeLeaveBalanceError = "";
        state.employeeLeaveBalanceLoading = false;
        validated = validateDraft();
        if (!validated) { state.employeeLeaveStep = 1; return; }
        const shortages = balanceShortages(validated.type, validated.period);
        if (shortages.length) {
          state.employeeLeaveBalanceShortages = shortages;
          state.employeeLeaveError = "leaveBalanceInsufficient";
          state.employeeLeaveErrorFields = ["startDate", "endDate"];
          state.employeeLeaveStep = 1;
          return;
        }
      }
      const requestBody = { typeId: validated.type.id, startDate: state.employeeLeaveDraft.startDate,
        endDate: state.employeeLeaveDraft.endDate, reason: normalizeLeaveReason(state.employeeLeaveDraft.reason) };
      if (validated.type.templateKey) requestBody.details = paperFieldValues(validated.type.requestFields,
        state.employeeLeaveDraft.details || {});
      phase = "submit";
      const result = await apiRequest("/api/leave-requests", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken,
          "Idempotency-Key": submissionKey([epoch, version], requestBody) },
        body: JSON.stringify(requestBody) });
      if (!currentRequestFlow(epoch, version)) return;
      if (!result.ok || !result.body?.request) {
        state.employeeLeaveStep = 1;
        applyServerError(result, validated.type);
        return;
      }
      const request = result.body.request;
      state.leaveRequestPage = updateRequestPageSummary(state.leaveRequestPage,
        state.employeeLeaveRequests.find(item => item.id === request.id), request, "leave");
      state.employeeLeaveRequests = [request, ...state.employeeLeaveRequests.filter(item => item.id !== request.id)];
      state.employeeLeaveCreatedId = request.reference;
      state.employeeLeaveDraft.reason = request.reason ?? requestBody.reason;
      state.employeeLeaveStep = 3;
    } catch {
      if (currentFlow(epoch, version)) {
        if (phase === "types") {
          state.employeeLeaveCatalogError = "leaveCatalogUnavailable";
          state.employeeLeaveError = "leaveCatalogUnavailable";
        } else if (phase === "balance") {
          state.leaveBalances = [];
          state.employeeLeaveBalanceError = "leaveBalanceUnavailable";
          state.employeeLeaveError = "leaveBalanceUnavailable";
          state.employeeLeaveStep = 1;
        } else {
          state.employeeLeaveStep = 1;
          state.employeeLeaveError = "leaveRequestUnavailable";
        }
      }
    } finally {
      if (currentFlow(epoch, version)) {
        state.employeeLeaveSubmitBusy = false;
        state.employeeLeaveBalanceLoading = false;
        if (state.page === "leaveRequest") draw(true);
      }
    }
  }

  function startNewRequest() {
    if (!canRequest() || state.page !== "leaveRequest") return;
    state.employeeLeaveFlowVersion += 1;
    state.employeeLeaveDraft = emptyDraft();
    state.employeeLeaveStep = 1;
    state.employeeLeaveCreatedId = null;
    state.employeeLeaveSubmitBusy = false;
    state.employeeLeaveError = "";
    state.employeeLeaveErrorFields = [];
    state.employeeLeaveCatalogError = "";
    state.employeeLeaveBalanceError = "";
    state.employeeLeaveBalanceShortages = [];
    state.employeeLeaveCatalog = [];
    state.leaveBalances = [];
    state.employeeLeaveCatalogLoading = false;
    state.employeeLeaveBalanceLoading = false;
    void loadCatalog();
  }

  return { loadCatalog, chooseType, updateField, updateDetail, next, back, submit, startNewRequest };
}
