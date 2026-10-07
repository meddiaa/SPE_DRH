import { hasPermission } from "../../app/access.js";
import { careerRecordSections, getEmployeeCareerRecordHistory, getEmployeeCareerRecords, listCareerRecords, saveCivilCareerRecord, saveEmployeeCareerRecord } from "./career-record-api.js";
import { civilStatusFields, civilStatusGroups } from "./civil-status-fields.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";

const sectionFor = page => careerRecordSections[page];
const allowed = state => state.signedIn && state.role === "hr" && hasPermission(state, "employees.manage") &&
  !state.presentationMode && sectionFor(state.page);

function editableData(page, draft) {
  const fields = page === "careerCivilStatus" ? civilStatusFields : administrativeStatusForms[page].fields;
  return Object.fromEntries(fields.filter(field => !field.readonly && !field.disabled)
    .map(field => [field.name, String(draft?.[field.name] ?? "")]));
}

function emptyDraft(page) {
  const fields = page === "careerCivilStatus" ? civilStatusFields : administrativeStatusForms[page].fields;
  return Object.fromEntries(fields.map(field => [field.name, ""]));
}

export function createCareerRecordController({ state, civilStatus, administrativeStatus, draw }) {
  let listVersion = 0;
  let detailVersion = 0;
  let saveVersion = 0;
  const currentForm = () => state.page === "careerCivilStatus" ? civilStatus : administrativeStatus;
  const draftKey = () => state.page === "careerCivilStatus" ? "civilStatusDraft" : "careerAdministrativeDraft";
  const phaseKey = () => state.page === "careerCivilStatus" ? "civilStatusPhase" : "careerAdministrativePhase";
  const errorKey = () => state.page === "careerCivilStatus" ? "civilStatusError" : "careerAdministrativeError";
  const fieldErrorsKey = () => state.page === "careerCivilStatus" ? "civilStatusFieldErrors" : "careerAdministrativeFieldErrors";

  function clearFlow() {
    detailVersion += 1;
    saveVersion += 1;
    state.careerRecordMode = "list";
    state.careerRecordConfirm = false;
    state.careerRecordBusy = false;
    state.careerRecordReason = "";
    state.careerRecordError = "";
    state.careerRecordHistory = [];
    state.careerRecordHistoryLoading = false;
    state.careerRecordHistoryError = "";
    state.careerRecordHistoryOpen = false;
    state.careerRecordHistoryPage = 1;
    state.careerRecordHistoryTotal = 0;
    state.careerWorkbookContext = {};
    state.careerCalculationErrors = {};
    state.careerChooseSearch = "";
    state.careerChoosePage = 1;
    state.careerChooseTotal = 0;
    state.careerRecordVersion = 0;
    state.careerRecordCivilVersion = 0;
    state.careerRecords = null;
    state.careerRecordChoosingEmployee = false;
    state.careerRecordSavingEmployeeId = null;
    state.careerSelectedEmployeeId = null;
    state.careerRecordSaved = false;
    state.careerRecordSavedVersion = null;
    state.careerLoading = false;
    state.careerError = "";
    civilStatus.clear();
    administrativeStatus.clear();
  }

  async function loadList(page = state.careerPage) {
    if (!allowed(state) || state.careerSectionMode !== "list") return;
    const version = ++listVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    const section = sectionFor(state.page);
    state.careerPage = Math.max(1, Number(page) || 1);
    state.careerLoading = true;
    state.careerError = "";
    draw();
    try {
      const result = await listCareerRecords(section, {
        q: state.careerSearch, name: state.careerNameFilter, internalCode: state.careerCodeFilter,
        status: state.careerStatusFilter, page: state.careerPage
      });
      if (version !== listVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || state.careerSectionMode !== "list") return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw new Error("career records unavailable");
      state.careerEmployees = result.body.employees;
      state.careerPage = Number(result.body.page) || state.careerPage;
      state.careerPageSize = Number(result.body.pageSize) || 25;
      state.careerTotal = Number(result.body.total) || 0;
    } catch {
      if (version === listVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) state.careerError = "careerListUnavailable";
    } finally {
      if (version === listVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state) && state.careerSectionMode === "list") {
        state.careerLoading = false;
        draw();
      }
    }
  }

  async function loadCivilChoices(page = state.careerChoosePage) {
    if (!allowed(state) || !state.careerRecordChoosingEmployee) return;
    const version = ++listVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    state.careerChoosePage = Math.max(1, Number(page) || 1);
    state.careerLoading = true;
    draw();
    try {
      const result = await listCareerRecords("civil", { q: state.careerChooseSearch, page: state.careerChoosePage });
      if (version !== listVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || !state.careerRecordChoosingEmployee) return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw new Error("civil choices unavailable");
      state.careerEmployees = result.body.employees;
      state.careerChoosePage = Number(result.body.page) || state.careerChoosePage;
      state.careerChoosePageSize = Number(result.body.pageSize) || 25;
      state.careerChooseTotal = Number(result.body.total) || 0;
    } catch {
      if (version === listVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) state.careerRecordError = "careerRecordUnavailable";
    } finally {
      if (version === listVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state) && state.careerRecordChoosingEmployee) {
        state.careerLoading = false;
        draw();
      }
    }
  }

  function beginNew(page = state.page) {
    if (!allowed(state) || page !== state.page || state.careerSectionMode !== "list") return;
    clearFlow();
    state.careerRecordSaved = false;
    state.careerRecordSavedVersion = null;
    state.careerSectionMode = "form";
    state.careerRecordMode = page === "careerCivilStatus" ? "create" : "choose-employee";
    state.careerRecordChoosingEmployee = page !== "careerCivilStatus";
    if (page === "careerCivilStatus") {
      state.civilStatusDraft = emptyDraft(page);
      state.civilStatusPhase = "edit";
      state.careerRecordVersion = 0;
      currentForm().refreshComputed();
    } else {
      state.careerEmployees = [];
      void loadCivilChoices(1);
    }
    draw(true);
  }

  async function chooseCivilEmployee(id) {
    if (!allowed(state) || !state.careerRecordChoosingEmployee || state.careerRecordBusy || !/^\d+$/u.test(String(id))) return;
    const employeeId = String(id);
    const version = ++detailVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    state.careerRecordBusy = true;
    state.careerRecordError = "";
    draw();
    try {
      const result = await getEmployeeCareerRecords(employeeId);
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || !state.careerRecordChoosingEmployee) return;
      if (!result.ok || !result.body?.records?.civil) {
        state.careerRecordError = "careerRecordCivilRequired";
        return;
      }
      const section = sectionFor(state.page);
      const record = result.body.records[section];
      const civilData = result.body.records.civil.data || {};
      const links = result.body.links || {};
      state.careerRecords = result.body.records;
      state.careerSelectedEmployeeId = employeeId;
      state.careerRecordSavingEmployeeId = employeeId;
      state.careerRecordCivilVersion = Number(links.civilVersion || result.body.records.civil.version) || 0;
      state.careerRecordVersion = Number(record?.version) || 0;
      state.careerRecordMode = record ? "edit" : "create";
      state.careerRecordChoosingEmployee = false;
      state.careerRecordBusy = false;
      const draft = { ...emptyDraft(state.page), ...(record?.data || {}) };
      draft.internalCode = links.internalCode || result.body.employee?.internalCode || "";
      draft.firstName = civilData.firstNameLatin || civilData.firstNameAr || result.body.employee?.firstName || "";
      draft.familyName = civilData.familyNameLatin || civilData.familyNameAr || result.body.employee?.lastName || "";
      state.careerAdministrativeDraft = draft;
      state.careerAdministrativePhase = "edit";
      state.careerAdministrativeStep = 1;
      state.careerWorkbookContext = { employeeId: result.body.employee?.id ?? employeeId,
        internalCode: draft.internalCode, firstName: draft.firstName, familyName: draft.familyName };
      currentForm().refreshComputed();
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) state.careerRecordError = "careerRecordUnavailable";
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordBusy = false;
        draw(true);
      }
    }
  }

  async function open(id) {
    if (!allowed(state) || state.careerSectionMode !== "list" || !state.careerEmployees.some(row => String(row.id) === String(id))) return;
    if (state.page !== "careerCivilStatus") {
      state.careerRecordMode = "choose-employee";
      state.careerRecordChoosingEmployee = true;
      state.careerSectionMode = "form";
      draw();
      await chooseCivilEmployee(id);
      return;
    }
    const employeeId = String(id);
    const version = ++detailVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    state.careerSectionMode = "form";
    state.careerRecordBusy = true;
    state.careerRecordError = "";
    state.careerSelectedEmployeeId = employeeId;
    state.careerRecordSavingEmployeeId = employeeId;
    draw(true);
    try {
      const result = await getEmployeeCareerRecords(employeeId);
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || state.careerSelectedEmployeeId !== employeeId) return;
      const record = result.body?.records?.civil;
      if (!result.ok || !record) throw new Error("civil record unavailable");
      state.careerRecords = result.body.records;
      state.careerRecordMode = "edit";
      state.careerRecordVersion = Number(record.version) || 0;
      state.careerRecordCivilVersion = Number(record.version) || 0;
      state.civilStatusDraft = { ...emptyDraft(state.page), ...(record.data || {}) };
      state.careerWorkbookContext = { employeeId: result.body.employee?.id ?? employeeId,
        internalCode: result.body.links?.internalCode || result.body.employee?.internalCode || "" };
      state.civilStatusPhase = "edit";
      state.civilStatusStep = 1;
      civilStatus.refreshComputed();
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) state.careerRecordError = "careerRecordUnavailable";
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordBusy = false;
        draw();
      }
    }
  }

  async function openLinked(page, id) {
    if (!allowed(state) || !careerRecordSections[page] || !/^\d+$/u.test(String(id))) return;
    invalidate();
    clearFlow();
    state.page = page;
    state.careerSectionMode = "list";
    state.careerEmployees = [{ id: String(id) }];
    state.careerMenuOpen = true;
    await open(id);
  }

  async function loadHistory(historyPage = state.careerRecordHistoryPage) {
    if (!allowed(state) || !hasPermission(state, "history.view") || !state.careerSelectedEmployeeId) return;
    const employeeId = String(state.careerSelectedEmployeeId);
    const pageAtStart = state.page;
    const epoch = state.authEpoch;
    const version = ++detailVersion;
    state.careerRecordHistoryPage = Math.max(1, Number(historyPage) || 1);
    state.careerRecordHistoryLoading = true;
    state.careerRecordHistoryError = "";
    state.careerRecordHistory = [];
    draw();
    try {
      const result = await getEmployeeCareerRecordHistory(employeeId, state.careerRecordHistoryPage);
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== pageAtStart || String(state.careerSelectedEmployeeId) !== employeeId || !allowed(state)) return;
      if (!result.ok || !Array.isArray(result.body?.history)) throw new Error("history unavailable");
      state.careerRecordHistory = result.body.history;
      state.careerRecordHistoryPage = Number(result.body.page) || state.careerRecordHistoryPage;
      state.careerRecordHistoryPageSize = Number(result.body.pageSize) || 100;
      state.careerRecordHistoryTotal = Number(result.body.total) || 0;
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) state.careerRecordHistoryError = "careerRecordUnavailable";
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordHistoryLoading = false;
        draw();
      }
    }
  }

  function toggleHistory() {
    if (!allowed(state) || !hasPermission(state, "history.view") || !state.careerSelectedEmployeeId) return;
    state.careerRecordHistoryOpen = !state.careerRecordHistoryOpen;
    if (state.careerRecordHistoryOpen) void loadHistory();
    else {
      detailVersion += 1;
      state.careerRecordHistoryLoading = false;
      state.careerRecordHistory = [];
      state.careerRecordHistoryError = "";
    }
    draw();
  }

  function requestSave() {
    if (!allowed(state) || state.careerRecordBusy || state.careerInspectionMode || state.careerRecordError === "careerRecordRefresh" || state[phaseKey()] !== "review") return;
    if (state.careerRecordMode === "choose-employee") return;
    state.careerRecordConfirm = true;
    state.careerRecordError = "";
    draw();
  }

  async function confirmSave() {
    if (!allowed(state) || state.careerRecordBusy || !state.careerRecordConfirm || state.careerInspectionMode) return;
    const page = state.page;
    const employeeId = state.careerSelectedEmployeeId;
    const epoch = state.authEpoch;
    const version = ++saveVersion;
    const recordVersion = Number(state.careerRecordVersion);
    const updating = recordVersion > 0;
    const reason = String(state.careerRecordReason || "").trim();
    if (updating && reason.length < 5) {
      state.careerRecordError = "careerRecordReasonRequired";
      draw();
      return;
    }
    const ownsSave = () => version === saveVersion && epoch === state.authEpoch && allowed(state) && state.page === page &&
      String(state.careerSelectedEmployeeId ?? "") === String(employeeId ?? "");
    const data = editableData(page, state[draftKey()]);
    const section = sectionFor(page);
    state.careerRecordBusy = true;
    state.careerRecordError = "";
    draw();
    try {
      const result = page === "careerCivilStatus" && !employeeId
        ? await saveCivilCareerRecord(data, state.csrfToken)
        : await saveEmployeeCareerRecord(employeeId, section, {
          data, expectedVersion: recordVersion,
          ...(section !== "civil" ? { expectedCivilVersion: Number(state.careerRecordCivilVersion) } : {}),
          ...(updating ? { reason } : {})
        }, state.csrfToken);
      if (!ownsSave()) return;
      if (result.status === 400 && result.body?.error === "INVALID_FIELDS") {
        const allowedFields = new Set((page === "careerCivilStatus" ? civilStatusFields : administrativeStatusForms[page].fields)
          .filter(field => !field.readonly && !field.disabled).map(field => field.name));
        state[fieldErrorsKey()] = Object.fromEntries((result.body.fields || []).filter(name => allowedFields.has(name)).map(name => [name, "careerFormCheckField"]));
        state[errorKey()] = "careerRecordInvalid";
        state.careerRecordConfirm = false;
        const form = page === "careerCivilStatus" ? null : administrativeStatusForms[page];
        const groups = page === "careerCivilStatus" ? civilStatusGroups.filter(group => group.id !== "code") : form.groups.filter(group =>
          group.fields.some(name => form.fields.some(field => field.name === name && !field.readonly && !field.disabled)));
        const failedFields = Object.keys(state[fieldErrorsKey()]);
        const failedStep = groups.findIndex(group => group.fields.some(name => failedFields.includes(name)));
        state[phaseKey()] = "edit";
        state[page === "careerCivilStatus" ? "civilStatusStep" : "careerAdministrativeStep"] = failedStep >= 0 ? failedStep + 1 : 1;
        return;
      }
      if (result.status === 409) {
        state.careerRecordError = "careerRecordRefresh";
        state.careerRecordConfirm = false;
        return;
      }
      if (!result.ok || !result.body?.record) throw new Error("career record could not be saved");
      state.careerRecordConfirm = false;
      clearFlow();
      state.careerRecordSaved = true;
      state.careerRecordSavedVersion = result.body.record.version;
      state.careerSectionMode = "list";
      state.careerPage = 1;
      state.careerSearch = "";
      state.careerNameFilter = String(result.body.employee?.firstName || result.body.employee?.lastName || "");
      state.careerCodeFilter = String(result.body.employee?.internalCode || "");
      state.careerStatusFilter = "";
      await loadList(1);
    } catch {
      if (ownsSave()) state.careerRecordError = "careerRecordUnavailable";
    } finally {
      if (ownsSave()) {
        state.careerRecordBusy = false;
        draw();
      }
    }
  }

  function cancelConfirmation() {
    if (!allowed(state) || state.careerRecordBusy) return;
    state.careerRecordConfirm = false;
    state.careerRecordReason = "";
    state.careerRecordError = "";
    draw();
  }

  function close() {
    if (!allowed(state) || state.careerRecordBusy) return;
    clearFlow();
    state.careerSectionMode = "list";
    draw(true);
    void loadList(1);
  }

  function invalidate() { listVersion += 1; detailVersion += 1; saveVersion += 1; }
  function reset() { invalidate(); clearFlow(); }

  return { loadList, loadCivilChoices, beginNew, open, openLinked, chooseCivilEmployee, loadHistory, toggleHistory, requestSave, confirmSave, cancelConfirmation, close, invalidate, reset };
}
