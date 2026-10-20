import { hasPermission } from "../../app/access.js";
import { algeriaToday } from "../../shared/career-dates.js";
import {
  supplementFields, validateCareerSupplement
} from "../../shared/career-supplements.js";
import { listCareerRecords } from "./career-record-api.js";
import {
  careerSupplementPages, careerSupplementReferencePages, getCareerSupplements,
  getCareerSupplementReferences, saveCareerSupplement
} from "./career-supplement-api.js";

export function emptyCareerSupplements() {
  return {
    employees: [], search: "", employeePage: 1, employeePageSize: 25, employeeTotal: 0,
    employee: null, entries: [], page: 1, pageSize: 25, total: 0, civilVersion: 0,
    references: null, referenceVersionId: null, referenceError: "", referenceLoading: false,
    loading: false, busy: false, error: "", saved: false, selectingEmployeeId: null,
    modal: "", entryId: null, entryVersion: 0, draft: {}, baseline: {}, errors: {}, reason: "", confirm: false,
    actionConfirmation: "", directoryContext: null
  };
}

const pageKind = page => careerSupplementPages[page] || "";
const allowed = state => state.signedIn && state.role === "hr" && !state.presentationMode &&
  hasPermission(state, "employees.manage") && (pageKind(state.page) || careerSupplementReferencePages[state.page]);
const referencePage = state => !!careerSupplementReferencePages[state.page];
const safePage = value => Math.max(1, Math.min(100000, Math.floor(Number(value) || 1)));
const safeSearch = value => String(value ?? "").trim().slice(0, 100);
const validId = value => /^\d{1,20}$/u.test(String(value ?? ""));
const invalidCorrectionCharacters = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

function correctionReasonError(value) {
  if (typeof value !== "string") return "required";
  const reason = value.trim();
  if (reason.length < 5 || reason.length > 500) return "required";
  return invalidCorrectionCharacters.test(reason) ? "invalid" : "";
}

function clearInvalidDraft(data, errors, fields) {
  const names = new Set(fields.map(field => field.name));
  for (const name of Object.keys(errors || {})) {
    if (name === "correctionReason") data.reason = "";
    else if (names.has(name)) data.draft[name] = "";
  }
}

function referenceContext(body) {
  const source = body?.references ?? null;
  const active = source?.active ?? source;
  const referenceVersionId = Number(body?.referenceVersionId ?? active?.id ?? active?.versionId ?? source?.referenceVersionId);
  return { references: source, referenceVersionId: Number.isSafeInteger(referenceVersionId) && referenceVersionId > 0 ? referenceVersionId : null };
}

export function createCareerSupplementController({
  state, draw,
  api = { listCareerRecords, getCareerSupplements, getCareerSupplementReferences, saveCareerSupplement }
}) {
  let generation = 0;
  let saveGeneration = 0;
  const current = () => {
    if (!state.careerSupplements) state.careerSupplements = emptyCareerSupplements();
    return state.careerSupplements;
  };
  const kind = () => pageKind(state.page);

  function reset() {
    generation += 1;
    saveGeneration += 1;
    state.careerSupplements = emptyCareerSupplements();
    state.careerSupplementReferences = null;
  }

  function requestContext() {
    return { generation: ++generation, epoch: state.authEpoch, page: state.page, kind: kind(), data: current() };
  }

  function active(request) {
    return allowed(state) && generation === request.generation && state.authEpoch === request.epoch &&
      state.page === request.page && current() === request.data;
  }

  function normalizedReferenceData(data, entry = null) {
    const source = data?.references;
    const entryVersionId = Number(entry?.referenceVersionId ?? entry?.referenceVersion ?? 0);
    const snapshot = entryVersionId && Array.isArray(source?.snapshots)
      ? source.snapshots.find(item => Number(item.id ?? item.versionId) === entryVersionId)
      : null;
    return snapshot ?? source?.active ?? source;
  }

  function validationContext(data = current(), entry = null) {
    return { references: normalizedReferenceData(data, entry), birthDate: data.employee?.birthDate, today: algeriaToday() };
  }

  async function loadEmployees(page = current().employeePage, search = current().search) {
    if (!allowed(state) || referencePage(state) || current().employee || current().busy) return false;
    const request = requestContext();
    const data = current();
    data.employeePage = safePage(page);
    data.search = safeSearch(search);
    data.loading = true;
    data.error = "";
    draw();
    try {
      const result = await api.listCareerRecords("civil", { q: data.search, page: data.employeePage });
      if (!active(request)) return false;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw new Error("unavailable");
      data.employees = result.body.employees;
      data.employeePage = Number(result.body.page) || data.employeePage;
      data.employeePageSize = Number(result.body.pageSize) || 25;
      data.employeeTotal = Number(result.body.total) || 0;
      return true;
    } catch {
      if (active(request)) data.error = "careerSupplementEmployeeListUnavailable";
      return false;
    } finally {
      if (active(request)) { data.loading = false; draw(); }
    }
  }

  async function loadEmployee(employeeId, page = current().page) {
    if (!allowed(state) || referencePage(state) || current().busy || !validId(employeeId)) return false;
    const request = requestContext();
    const data = current();
    const supplementKind = request.kind;
    const id = String(employeeId);
    if (!data.employee && !data.directoryContext) {
      data.directoryContext = { search: data.search, page: data.employeePage, pageSize: data.employeePageSize, total: data.employeeTotal, employees: data.employees };
    }
    if (data.employee && String(data.employee.id) !== id) {
      data.employee = null;
      data.entries = [];
      data.references = null;
      data.referenceVersionId = null;
      data.civilVersion = 0;
      data.draft = {};
      data.baseline = {};
      data.errors = {};
      data.reason = "";
      data.entryId = null;
      data.entryVersion = 0;
    }
    data.selectingEmployeeId = id;
    data.loading = true;
    data.error = "";
    data.saved = false;
    data.modal = "";
    data.confirm = false;
    data.actionConfirmation = "";
    data.entries = data.employee && String(data.employee.id) !== id ? [] : data.entries;
    draw();
    try {
      const result = await api.getCareerSupplements(id, supplementKind, safePage(page));
      if (!active(request)) return false;
      const body = result.body;
      const ref = referenceContext(body);
      if (!result.ok || String(body?.employee?.id) !== id || !Number.isSafeInteger(Number(body?.civilVersion)) ||
          Number(body.civilVersion) < 1 || !Array.isArray(body.entries) || !ref.references || !ref.referenceVersionId) throw new Error("unavailable");
      Object.assign(data, {
        employee: body.employee, entries: body.entries, civilVersion: Number(body.civilVersion),
        references: ref.references, referenceVersionId: ref.referenceVersionId,
        page: Number(body.page) || safePage(page), pageSize: Number(body.pageSize) || 25, total: Number(body.total) || 0,
        referenceError: ""
      });
      return true;
    } catch {
      if (active(request)) data.error = "careerSupplementUnavailable";
      return false;
    } finally {
      if (active(request)) { data.loading = false; data.selectingEmployeeId = null; draw(true); }
    }
  }

  async function loadReferences() {
    if (!allowed(state) || !referencePage(state) || current().loading || current().referenceLoading) return false;
    const request = requestContext();
    const data = current();
    data.referenceLoading = true;
    data.referenceError = "";
    draw();
    try {
      const result = await api.getCareerSupplementReferences();
      if (!active(request)) return false;
      const ref = referenceContext(result.body);
      if (!result.ok || !ref.references || !ref.referenceVersionId) throw new Error("unavailable");
      data.references = ref.references;
      data.referenceVersionId = ref.referenceVersionId;
      state.careerSupplementReferences = { references: ref.references, referenceVersionId: ref.referenceVersionId };
      return true;
    } catch {
      if (active(request)) data.referenceError = "careerSupplementReferencesUnavailable";
      return false;
    } finally {
      if (active(request)) { data.referenceLoading = false; draw(); }
    }
  }

  function fields() { return supplementFields(kind()); }

  function open(entryId = null, edit = false) {
    if (!allowed(state) || referencePage(state) || current().busy || current().loading || !current().employee) return false;
    const data = current();
    const entry = entryId === null ? null : data.entries.find(item => String(item.id) === String(entryId));
    if (entryId !== null && !entry) return false;
    if (!data.references || !data.referenceVersionId) { data.error = "careerSupplementReferencesUnavailable"; draw(); return false; }
    Object.assign(data, {
      modal: entry && !edit ? "view" : "edit", entryId: entry?.id ?? null, entryVersion: Number(entry?.version) || 0,
      referenceVersionId: Number(entry?.referenceVersionId ?? entry?.referenceVersion ?? data.referenceVersionId),
      draft: structuredClone(entry?.data ?? Object.fromEntries(fields().map(field => [field.name, ""]))),
      baseline: {}, errors: {}, reason: "", error: "", confirm: false, saved: false, actionConfirmation: ""
    });
    data.baseline = structuredClone(data.draft);
    draw();
    return true;
  }

  function capture(form) {
    if (!allowed(state) || current().modal !== "edit" || current().busy || !form) return;
    const data = current();
    for (const field of fields()) {
      const control = form.elements?.namedItem?.(field.name) ?? form.elements?.[field.name];
      if (control && !control.disabled) data.draft[field.name] = control.value;
    }
    const reason = form.elements?.namedItem?.("correctionReason") ?? form.elements?.correctionReason;
    if (reason) data.reason = reason.value;
  }

  function review(form) {
    if (!allowed(state) || current().modal !== "edit" || current().busy) return false;
    capture(form);
    const data = current();
    const entry = data.entryId ? data.entries.find(item => String(item.id) === String(data.entryId)) : null;
    const validation = validateCareerSupplement(kind(), data.draft, validationContext(data, entry));
    data.errors = { ...validation.errors };
    const correctionError = data.entryId ? correctionReasonError(data.reason) : "";
    if (correctionError) data.errors.correctionReason = correctionError;
    clearInvalidDraft(data, data.errors, fields());
    if (!validation.valid || Object.keys(data.errors).length) {
      data.confirm = false;
      draw();
      return false;
    }
    data.draft = { ...validation.data };
    data.confirm = true;
    data.error = "";
    draw();
    return true;
  }

  async function save() {
    if (!allowed(state) || current().modal !== "edit" || !current().confirm || current().busy || !current().employee) return false;
    const data = current();
    const entry = data.entryId ? data.entries.find(item => String(item.id) === String(data.entryId)) : null;
    if (data.entryId && (!entry || !Number.isSafeInteger(data.entryVersion) || data.entryVersion < 1)) return false;
    const validation = validateCareerSupplement(kind(), data.draft, validationContext(data, entry));
    const correctionError = data.entryId ? correctionReasonError(data.reason) : "";
    if (!validation.valid || correctionError) {
      data.errors = { ...validation.errors, ...(correctionError ? { correctionReason: correctionError } : {}) };
      clearInvalidDraft(data, data.errors, fields());
      data.confirm = false;
      draw();
      return false;
    }
    const request = requestContext();
    const saveId = ++saveGeneration;
    const employeeId = String(data.employee.id);
    const entryId = data.entryId;
    const payload = {
      data: validation.data,
      expectedCivilVersion: data.civilVersion,
      referenceVersion: data.referenceVersionId,
      ...(entryId ? { expectedVersion: data.entryVersion, reason: data.reason.trim() } : {})
    };
    data.busy = true;
    data.error = "";
    draw();
    const ownsSave = () => saveId === saveGeneration && active(request) && String(data.employee?.id) === employeeId;
    try {
      const result = await api.saveCareerSupplement(employeeId, request.kind, entryId, payload, state.csrfToken);
      if (!ownsSave()) return false;
      if (!result.ok) {
        data.confirm = false;
        if (result.status === 400 && result.body?.errors && typeof result.body.errors === "object") {
          data.errors = { ...result.body.errors };
          clearInvalidDraft(data, data.errors, fields());
        }
        const conflict = result.status === 409 ? ({
          CAREER_SUPPLEMENT_CIVIL_VERSION_CONFLICT: "careerSupplementCivilConflict",
          CAREER_SUPPLEMENT_ENTRY_VERSION_CONFLICT: "careerSupplementEntryConflict",
          CAREER_SUPPLEMENT_REFERENCE_CONFLICT: "careerSupplementReferenceConflict"
        })[result.body?.error] || "careerSupplementConflict" : "";
        if (conflict) {
          const savedDraft = structuredClone(data.draft);
          const savedBaseline = structuredClone(data.baseline);
          const savedReason = data.reason;
          const savedErrors = { ...data.errors };
          const wasEditing = data.modal === "edit";
          data.busy = false;
          await loadEmployee(employeeId, data.page);
          if (saveId === saveGeneration && allowed(state) && state.authEpoch === request.epoch &&
              state.page === request.page && state.careerSupplements === data) {
            const refreshedEntry = entryId ? data.entries.find(item => String(item.id) === String(entryId)) : null;
            data.modal = wasEditing ? "edit" : "";
            data.confirm = false;
            data.draft = savedDraft;
            data.baseline = savedBaseline;
            data.reason = savedReason;
            data.errors = savedErrors;
            if (refreshedEntry) {
              data.entryVersion = Number(refreshedEntry.version) || data.entryVersion;
              data.referenceVersionId = Number(refreshedEntry.referenceVersionId ?? refreshedEntry.referenceVersion ?? data.referenceVersionId);
            } else data.referenceVersionId = Number(data.references?.active?.id ?? data.references?.id ?? data.referenceVersionId);
            data.error = conflict;
            draw();
          }
          return false;
        }
        data.error = result.status === 400 ? "careerSupplementInvalid" : "careerSupplementSaveFailed";
        return false;
      }
      data.modal = "";
      data.confirm = false;
      data.actionConfirmation = "";
      data.busy = false;
      await loadEmployee(employeeId, 1);
      if (saveId === saveGeneration && allowed(state) && state.authEpoch === request.epoch && state.page === request.page && state.careerSupplements === data) {
        data.saved = true;
        draw();
      }
      return true;
    } catch {
      if (ownsSave()) { data.confirm = false; data.error = "careerSupplementSaveFailed"; }
      return false;
    } finally {
      if (saveId === saveGeneration && allowed(state) && state.authEpoch === request.epoch && state.page === request.page && state.careerSupplements === data) {
        data.busy = false;
        draw();
      }
    }
  }

  function dirty() {
    const data = current();
    return data.modal === "edit" && (data.reason.trim() !== "" || fields().some(field =>
      String(data.draft[field.name] ?? "").trim() !== String(data.baseline[field.name] ?? "").trim()));
  }

  function close() {
    if (!allowed(state) || current().busy) return;
    const data = current();
    if (data.actionConfirmation) data.actionConfirmation = "";
    else if (dirty()) data.actionConfirmation = "discard";
    else { data.modal = ""; data.confirm = false; data.error = ""; data.errors = {}; }
    draw();
  }

  function backToList() {
    if (!allowed(state) || referencePage(state) || current().busy || current().modal) return;
    const data = current();
    const directory = data.directoryContext || { search: data.search, page: data.employeePage, pageSize: data.employeePageSize, total: data.employeeTotal, employees: data.employees };
    data.employee = null;
    data.entries = [];
    data.references = null;
    data.referenceVersionId = null;
    data.civilVersion = 0;
    data.page = 1;
    data.total = 0;
    data.modal = "";
    data.entryId = null;
    data.entryVersion = 0;
    data.draft = {};
    data.baseline = {};
    data.errors = {};
    data.reason = "";
    data.directoryContext = null;
    data.search = directory.search || "";
    data.employeePage = Number(directory.page) || 1;
    data.employeePageSize = Number(directory.pageSize) || 25;
    data.employeeTotal = Number(directory.total) || 0;
    data.employees = Array.isArray(directory.employees) ? directory.employees : [];
    data.error = "";
    data.saved = false;
    draw(true);
    void loadEmployees(data.employeePage, data.search);
  }

  async function openLinked(page, employeeId) {
    if (!careerSupplementPages[page] || !state.signedIn || state.role !== "hr" || state.presentationMode ||
        !hasPermission(state, "employees.manage") || !validId(employeeId) || current().busy || current().modal) return false;
    generation += 1;
    state.page = page;
    state.careerSupplements = emptyCareerSupplements();
    await loadEmployee(String(employeeId), 1);
    return String(current().employee?.id) === String(employeeId);
  }

  function handleAction(action, target, form) {
    if (!action.startsWith("career-supplement-")) return false;
    if (!allowed(state)) return true;
    const data = current();
    if (data.actionConfirmation && !["career-supplement-action-confirm", "career-supplement-close"].includes(action)) return true;
    if (action === "career-supplement-choose") void loadEmployee(target.dataset.employeeId, 1);
    else if (action === "career-supplement-page") {
      if (data.employee) void loadEmployee(data.employee.id, Number(target.dataset.page));
      else void loadEmployees(Number(target.dataset.page));
    } else if (action === "career-supplement-back") backToList();
    else if (action === "career-supplement-search") void loadEmployees(1, (form || target.closest?.("form"))?.elements?.search?.value);
    else if (action === "career-supplement-new") open();
    else if (action === "career-supplement-view") open(target.dataset.id);
    else if (action === "career-supplement-edit" && data.modal === "view") { data.actionConfirmation = "edit"; draw(); }
    else if (action === "career-supplement-action-confirm" && !data.busy) {
      if (data.actionConfirmation === "edit") open(data.entryId, true);
      else if (data.actionConfirmation === "discard") { data.actionConfirmation = ""; data.modal = ""; data.confirm = false; data.error = ""; draw(); }
    } else if (action === "career-supplement-close") { capture(form); close(); }
    else if (action === "career-supplement-review") review(form);
    else if (action === "career-supplement-confirm") void save();
    else if (action === "career-supplement-revise" && !data.busy) { data.confirm = false; draw(); }
    else if (action === "career-supplement-retry") {
      if (referencePage(state)) void loadReferences();
      else if (data.employee) void loadEmployee(data.employee.id, data.page);
      else void loadEmployees(data.employeePage, data.search);
    }
    return true;
  }

  if (!state.careerSupplements) state.careerSupplements = emptyCareerSupplements();
  return { reset, loadEmployees, loadEmployee, loadReferences, capture, review, save, close, handleAction, openLinked, backToList, open };
}
