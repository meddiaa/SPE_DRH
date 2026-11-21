import { canPage, hasPermission } from "../../app/access.js";
import { careerRecordSections, getCareerFormReferences, getEmployeeCareerRecords, listCareerRecords, saveCivilCareerRecord, saveEmployeeCareerRecord } from "./career-record-api.js";
import { civilStatusFields } from "./civil-status-fields.js";
import { civilRegistryLegacyGeography, civilRegistryRequired } from "./civil-status-controller.js";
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

function referenceContext(body, record) {
  const snapshots = body.references?.snapshots;
  const snapshot = record?.referenceVersionId && Array.isArray(snapshots)
    ? snapshots.find(item => item.id === record.referenceVersionId) : body.references?.active;
  return { references: snapshot?.data ?? null, referenceVersionId: snapshot?.id ?? null };
}

function formReferenceContext(body, record) {
  const context = body.formReferences;
  const snapshots = context?.snapshots;
  const snapshot = record?.formReferenceVersionId && Array.isArray(snapshots)
    ? snapshots.find(item => item.versionId === record.formReferenceVersionId) : context?.active;
  return { formReferences: snapshot ?? null, formReferenceVersionId: snapshot?.versionId ?? null };
}

export function createCareerRecordController({ state, civilStatus, administrativeStatus, draw }) {
  let listVersion = 0;
  let detailVersion = 0;
  let saveVersion = 0;
  let enteredFromChoices = false;
  let choiceReturnContext = null;
  const currentForm = () => state.page === "careerCivilStatus" ? civilStatus : administrativeStatus;
  const draftKey = () => state.page === "careerCivilStatus" ? "civilStatusDraft" : "careerAdministrativeDraft";
  const phaseKey = () => state.page === "careerCivilStatus" ? "civilStatusPhase" : "careerAdministrativePhase";
  const errorKey = () => state.page === "careerCivilStatus" ? "civilStatusError" : "careerAdministrativeError";

  function captureBaseline() {
    state.careerActionBaseline = {
      page: state.page,
      employeeId: state.careerSelectedEmployeeId ?? null,
      recordVersion: Number(state.careerRecordVersion) || 0,
      data: editableData(state.page, state[draftKey()])
    };
  }

  function clearFlow() {
    enteredFromChoices = false;
    choiceReturnContext = null;
    detailVersion += 1;
    saveVersion += 1;
    state.careerRecordMode = "list";
    state.careerRecordConfirm = false;
    state.careerActionBaseline = null;
    state.careerActionConfirmation = null;
    state.careerRecordBusy = false;
    state.careerRecordReason = "";
    state.careerRecordError = "";
    state.careerWorkbookContext = {};
    state.careerCalculationErrors = {};
    state.careerChooseSearch = "";
    state.careerChoosePage = 1;
    state.careerChooseTotal = 0;
    state.careerRecordVersion = 0;
    state.careerRecordCivilVersion = 0;
    state.careerRecords = null;
    state.careerRecordChoosingEmployee = false;
    state.careerRecordSelectingEmployeeId = null;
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

  async function beginNew(page = state.page) {
    if (!allowed(state) || page !== state.page || state.careerSectionMode !== "list") return;
    clearFlow();
    const version = ++detailVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    state.careerRecordSaved = false;
    state.careerRecordSavedVersion = null;
    state.careerSectionMode = "form";
    state.careerRecordMode = "loading";
    state.careerRecordBusy = true;
    state.careerRecordError = "";
    draw(true);
    try {
      const result = await getCareerFormReferences();
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || state.careerSectionMode !== "form") return;
      const catalog = result.body?.catalog;
      if (!result.ok || !catalog?.versionId || !catalog.options || !catalog.geography) throw new Error("Form reference catalog unavailable");
      state.careerWorkbookContext = { formReferences: catalog, formReferenceVersionId: catalog.versionId,
        civilRegistryRequired: result.body.civilRegistryRequired === true };
      state.careerRecordBusy = false;
      if (page === "careerCivilStatus") {
        state.careerRecordMode = "create";
        state.civilStatusDraft = emptyDraft(page);
        state.civilStatusPhase = "edit";
        state.careerRecordVersion = 0;
        currentForm().refreshComputed();
        captureBaseline();
      } else {
        state.careerRecordMode = "choose-employee";
        state.careerRecordChoosingEmployee = true;
        enteredFromChoices = true;
        state.careerEmployees = [];
        void loadCivilChoices(1);
      }
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordMode = "unavailable";
        state.careerRecordError = "careerRecordUnavailable";
      }
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordBusy = false;
        draw(true);
      }
    }
  }

  async function chooseCivilEmployee(id) {
    if (!allowed(state) || !state.careerRecordChoosingEmployee || state.careerRecordBusy || !/^\d+$/u.test(String(id))) return;
    if (enteredFromChoices) choiceReturnContext = {
      employees: state.careerEmployees, search: state.careerChooseSearch, page: state.careerChoosePage,
      total: state.careerChooseTotal, pageSize: state.careerChoosePageSize
    };
    const employeeId = String(id);
    const version = ++detailVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    state.careerRecordBusy = true;
    state.careerRecordSelectingEmployeeId = employeeId;
    state.careerRecordError = "";
    draw();
    try {
      const result = await getEmployeeCareerRecords(employeeId);
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || !state.careerRecordChoosingEmployee) return;
      if (!result.ok || String(result.body?.employee?.id) !== employeeId || !result.body?.records?.civil) {
        state.careerRecordError = "careerRecordCivilRequired";
        return;
      }
      const section = sectionFor(state.page);
      const record = result.body.records[section];
      const civilData = result.body.records.civil.data || {};
      const links = result.body.links || {};
      const formCatalogContext = formReferenceContext(result.body, record);
      if (!formCatalogContext.formReferences) throw new Error("Form reference catalog unavailable");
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
        employeeNumber: result.body.employee?.employeeNumber, internalCode: draft.internalCode, firstName: draft.firstName, familyName: draft.familyName,
        dateOfBirth: civilData.birthDate,
        ...referenceContext(result.body, record), ...formCatalogContext };
      currentForm().refreshComputed();
      captureBaseline();
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) state.careerRecordError = "careerRecordUnavailable";
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordBusy = false;
        state.careerRecordSelectingEmployeeId = null;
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
    clearFlow();
    const employeeId = String(id);
    const version = ++detailVersion;
    const epoch = state.authEpoch;
    const pageAtStart = state.page;
    state.careerSectionMode = "form";
    state.careerRecordMode = "loading";
    state.careerRecordBusy = true;
    state.careerRecordError = "";
    state.careerSelectedEmployeeId = employeeId;
    state.careerRecordSavingEmployeeId = employeeId;
    draw(true);
    try {
      const result = await getEmployeeCareerRecords(employeeId);
      if (version !== detailVersion || epoch !== state.authEpoch || state.page !== pageAtStart || !allowed(state) || state.careerSelectedEmployeeId !== employeeId) return;
      const record = result.body?.records?.civil;
      if (!result.ok || String(result.body?.employee?.id) !== employeeId || !record) throw new Error("civil record unavailable");
      const formCatalogContext = formReferenceContext(result.body, record);
      if (!formCatalogContext.formReferences) throw new Error("Form reference catalog unavailable");
      state.careerRecords = result.body.records;
      state.careerRecordMode = "edit";
      state.careerRecordVersion = Number(record.version) || 0;
      state.careerRecordCivilVersion = Number(record.version) || 0;
      state.civilStatusDraft = { ...emptyDraft(state.page), ...(record.data || {}) };
      state.careerWorkbookContext = { employeeId: result.body.employee?.id ?? employeeId,
        employeeNumber: result.body.employee?.employeeNumber,
        civilRegistryRequired: result.body.civilRegistryRequired === true,
        internalCode: result.body.links?.internalCode || result.body.employee?.internalCode || "", ...formCatalogContext };
      state.civilStatusPhase = "edit";
      state.civilStatusStep = 1;
      civilStatus.refreshComputed();
      captureBaseline();
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordMode = "unavailable";
        state.careerRecordError = "careerRecordUnavailable";
      }
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && state.page === pageAtStart && allowed(state)) {
        state.careerRecordBusy = false;
        draw();
      }
    }
  }

  async function openLinked(page, id) {
    if (!state.signedIn || state.role !== "hr" || state.presentationMode || !hasPermission(state, "employees.manage") ||
        !canPage(state, page) || !Object.hasOwn(careerRecordSections, page) || !/^\d+$/u.test(String(id)) || state.careerRecordBusy) return;
    invalidate();
    clearFlow();
    state.page = page;
    state.careerSectionMode = "list";
    state.careerEmployees = [{ id: String(id) }];
    state.careerMenuOpen = true;
    await open(id);
  }

  function requestSave() {
    if (!allowed(state) || state.careerRecordBusy || state.careerRecordError === "careerRecordRefresh" || state[phaseKey()] !== "review") return;
    if (state.careerRecordMode === "choose-employee") return;
    if (currentForm().validate && !currentForm().validate()) { draw(true); return; }
    state.careerRecordConfirm = true;
    state.careerRecordError = "";
    draw();
  }

  async function confirmSave() {
    if (!allowed(state) || state.careerRecordBusy || !state.careerRecordConfirm) return;
    const page = state.page;
    const section = sectionFor(page);
    const registry = section === "civil" && civilRegistryRequired(state);
    const lookupProof = registry ? civilStatus.lookupProof() : null;
    if (registry && !lookupProof) {
      state.careerRecordConfirm = false;
      civilStatus.requireRegistryLookup();
      draw(true);
      return;
    }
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
    if (registry) for (const name of civilRegistryLegacyGeography) delete data[name];
    else if (section === "civil") delete data.birthRegistryCommuneCode;
    let verifyAgain = false;
    state.careerRecordBusy = true;
    state.careerRecordError = "";
    draw();
    try {
      const result = page === "careerCivilStatus" && !employeeId
        ? await saveCivilCareerRecord(data, state.csrfToken, lookupProof)
        : await saveEmployeeCareerRecord(employeeId, section, {
          data, expectedVersion: recordVersion,
          ...(lookupProof ? { lookupProof } : {}),
          ...(section !== "civil" ? { expectedCivilVersion: Number(state.careerRecordCivilVersion) } : {}),
          ...(updating ? { reason } : {})
        }, state.csrfToken);
      if (!ownsSave()) return;
      if (section === "civil" && result.status === 422 && result.body?.error === "CIVIL_REGISTRY_VERIFICATION_REQUIRED") {
        if (!registry) state.careerWorkbookContext = { ...state.careerWorkbookContext, civilRegistryRequired: true };
        state.careerRecordConfirm = false;
        civilStatus.requireRegistryLookup();
        verifyAgain = true;
        return;
      }
      if (result.status === 400 && result.body?.error === "INVALID_FIELDS") {
        const allowedFields = new Set((page === "careerCivilStatus" ? civilStatusFields : administrativeStatusForms[page].fields)
          .filter(field => !field.readonly && !field.disabled).map(field => field.name));
        const failedFields = (Array.isArray(result.body.fields) ? result.body.fields : []).filter(name => allowedFields.has(name));
        const applied = currentForm().applyFieldErrors?.(failedFields);
        state.careerRecordConfirm = false;
        if (!applied) {
          state[errorKey()] = "civilStatusInvalid";
          state[phaseKey()] = "edit";
          state[page === "careerCivilStatus" ? "civilStatusStep" : "careerAdministrativeStep"] = 1;
        }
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
      await loadList(1);
    } catch {
      if (ownsSave()) state.careerRecordError = "careerRecordUnavailable";
    } finally {
      if (ownsSave()) {
        state.careerRecordBusy = false;
        draw(verifyAgain);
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
    void loadList(state.careerPage);
  }

  function backToList() {
    if (!allowed(state) || state.careerRecordBusy) return;
    const previous = choiceReturnContext;
    if (!previous) { close(); return; }
    clearFlow();
    enteredFromChoices = true;
    state.careerSectionMode = "form";
    state.careerRecordMode = "choose-employee";
    state.careerRecordChoosingEmployee = true;
    state.careerEmployees = previous.employees;
    state.careerChooseSearch = previous.search;
    state.careerChoosePage = previous.page;
    state.careerChooseTotal = previous.total;
    state.careerChoosePageSize = previous.pageSize;
    draw(true);
    void loadCivilChoices(previous.page);
  }

  function invalidate() { listVersion += 1; detailVersion += 1; saveVersion += 1; }
  function reset() { invalidate(); clearFlow(); }

  return { loadList, loadCivilChoices, beginNew, open, openLinked, chooseCivilEmployee, requestSave, confirmSave, cancelConfirmation, close, backToList, invalidate, reset };
}
