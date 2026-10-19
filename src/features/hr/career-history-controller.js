import { hasPermission } from "../../app/access.js";
import { algeriaToday } from "../../shared/career-dates.js";
import { calculateHistoryFields, historyFields, validateCareerHistory } from "../../shared/career-history.js";
import { listCareerRecords } from "./career-record-api.js";
import { careerHistoryPages, getCareerHistory, saveCareerHistory } from "./career-history-api.js";
import { normalizeSeniorFunctionCategory } from "./career-workbook-logic.js";

export function emptyCareerHistory() {
  return { employees: [], employee: null, entries: [], search: "", page: 1, pageSize: 25, total: 0,
    loading: false, busy: false, error: "", saved: false, civilVersion: 0, references: null,
    modal: "", entryId: null, entryVersion: 0, referenceVersion: null, draft: {}, baseline: {}, errors: {}, reason: "", confirm: false, actionConfirmation: "",
    directoryContext: null, selectingEmployeeId: null };
}

export function createCareerHistoryController({ state, draw, api = { listCareerRecords, getCareerHistory, saveCareerHistory } }) {
  let generation = 0;
  const allowed = () => state.signedIn && state.role === "hr" && hasPermission(state, "employees.manage") &&
    !state.presentationMode && !!careerHistoryPages[state.page];
  const current = () => state.careerHistory;
  function reset() { generation += 1; state.careerHistory = emptyCareerHistory(); }
  function context() {
    const h = current();
    const snapshot = h.referenceVersion ? h.references?.snapshots?.find(item => String(item.id) === String(h.referenceVersion)) ??
      (String(h.references?.active?.id) === String(h.referenceVersion) ? h.references.active : null) : h.references?.active;
    return { references: snapshot?.data ?? null, birthDate: h.employee?.birthDate, today: algeriaToday() };
  }
  function requestContext() { return { generation: ++generation, epoch: state.authEpoch, page: state.page, history: current() }; }
  function active(request) { return allowed() && generation === request.generation && state.authEpoch === request.epoch && state.page === request.page && current() === request.history; }

  async function loadEmployees(page = 1) {
    if (!allowed() || current().employee || current().busy) return;
    const request = requestContext();
    const h = current();
    h.page = Math.max(1, Number(page) || 1); h.loading = true; h.error = "";
    draw();
    try {
      const result = await api.listCareerRecords("civil", { q: h.search, page: h.page });
      if (!active(request)) return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw new Error("unavailable");
      h.employees = result.body.employees; h.total = Number(result.body.total) || 0;
      h.pageSize = Number(result.body.pageSize) || 25; h.page = Number(result.body.page) || h.page;
    } catch { if (active(request)) h.error = "careerHistoryUnavailable"; }
    finally { if (active(request)) { h.loading = false; draw(); } }
  }

  async function loadEmployee(id, page = 1) {
    if (!allowed() || current().busy || !/^\d+$/u.test(String(id))) return;
    const request = requestContext();
    const h = current();
    if (!h.employee && !h.directoryContext) h.directoryContext = {
      search: h.search, page: h.page, pageSize: h.pageSize, total: h.total
    };
    h.selectingEmployeeId = String(id);
    if (h.employee && String(h.employee.id) !== String(id)) {
      h.employee = null; h.entries = []; h.references = null; h.civilVersion = 0;
    }
    h.loading = true; h.error = ""; h.modal = ""; h.confirm = false; h.saved = false;
    h.draft = {}; h.baseline = {}; h.errors = {}; h.reason = ""; h.actionConfirmation = "";
    draw();
    try {
      const result = await api.getCareerHistory(id, careerHistoryPages[state.page], page);
      if (!active(request)) return;
      if (!result.ok || String(result.body?.employee?.id) !== String(id) ||
          !Number.isSafeInteger(result.body?.civilVersion) || result.body.civilVersion < 1 ||
          !Array.isArray(result.body.entries)) throw new Error("unavailable");
      Object.assign(h, { employee: result.body.employee, entries: result.body.entries, civilVersion: result.body.civilVersion,
        references: result.body.references, page: Number(result.body.page) || page,
        pageSize: Number(result.body.pageSize) || 50, total: Number(result.body.total) || 0 });
    } catch { if (active(request)) h.error = "careerHistoryUnavailable"; }
    finally { if (active(request)) { h.loading = false; h.selectingEmployeeId = null; draw(true); } }
  }

  function open(entryId = null, edit = false) {
    if (!allowed() || current().busy || current().loading || !current().employee) return;
    const h = current();
    const entry = entryId ? h.entries.find(item => String(item.id) === String(entryId)) : null;
    if (entryId && !entry) return;
    Object.assign(h, { modal: entry && !edit ? "view" : "edit", entryId: entry?.id ?? null, entryVersion: entry?.version ?? 0,
      referenceVersion: entry?.referenceVersionId ?? h.references?.active?.id ?? null,
      draft: structuredClone(entry?.data ?? {}), errors: {}, reason: "", error: "", confirm: false, saved: false, actionConfirmation: "" });
    refreshComputed(); h.baseline = structuredClone(h.draft); draw();
  }
  function refreshComputed() {
    if (!allowed() || current().modal !== "edit") return;
    const h = current();
    if (careerHistoryPages[state.page] === "senior-function" && h.draft.category) {
      h.draft.category = normalizeSeniorFunctionCategory(h.draft.category);
    }
    const computed = calculateHistoryFields(careerHistoryPages[state.page], h.draft, context());
    for (const field of historyFields(careerHistoryPages[state.page])) if (field.calculated) h.draft[field.name] = "";
    Object.assign(h.draft, computed.values);
  }
  function capture(form) {
    if (!allowed() || current().modal !== "edit" || current().busy || !form) return;
    const h = current();
    for (const field of historyFields(careerHistoryPages[state.page])) {
      if (field.readonly || field.calculated) continue;
      const control = form.elements?.namedItem?.(field.name) ?? form.elements?.[field.name];
      if (control) h.draft[field.name] = control.value;
    }
    if (form.elements?.reason) h.reason = form.elements.reason.value;
    refreshComputed();
  }
  function review(form) {
    if (!allowed() || current().modal !== "edit" || current().busy) return;
    capture(form);
    const h = current();
    const validation = validateCareerHistory(careerHistoryPages[state.page], h.draft, context());
    h.errors = { ...validation.errors };
    if (h.entryId && (h.reason.trim().length < 5 || h.reason.trim().length > 500)) h.errors.reason = "required";
    if (Object.keys(h.errors).length) { h.confirm = false; draw(); return; }
    h.draft = { ...h.draft, ...validation.data }; h.confirm = true; h.error = ""; draw();
  }
  async function save() {
    if (!allowed() || current().modal !== "edit" || !current().confirm || current().busy) return;
    const h = current();
    const validation = validateCareerHistory(careerHistoryPages[state.page], h.draft, context());
    if (!validation.valid || (h.entryId && (h.reason.trim().length < 5 || h.reason.trim().length > 500))) {
      h.errors = { ...validation.errors, ...(h.entryId && h.reason.trim().length < 5 ? { reason: "required" } : {}) };
      h.confirm = false; draw(); return;
    }
    const request = requestContext();
    h.busy = true; h.error = ""; draw();
    try {
      const payload = { data: validation.data, expectedCivilVersion: h.civilVersion, referenceVersion: h.referenceVersion,
        ...(h.entryId ? { expectedVersion: h.entryVersion, reason: h.reason.trim() } : {}) };
      const result = await api.saveCareerHistory(h.employee.id, careerHistoryPages[state.page], h.entryId, payload, state.csrfToken);
      if (!active(request)) return;
      if (!result.ok) {
        h.confirm = false;
        if (result.status === 400 && result.body?.errors) h.errors = { ...result.body.errors };
        h.error = result.body?.error === "Career history duplicate" ? "careerHistoryDuplicate" :
          result.status === 409 ? "careerHistoryConflict" : "careerHistorySaveFailed";
        return;
      }
      h.busy = false; h.modal = "";
      await loadEmployee(h.employee.id, 1);
      if (current() === h && allowed() && state.authEpoch === request.epoch && state.page === request.page) { h.saved = true; draw(); }
    } catch { if (active(request)) { h.confirm = false; h.error = "careerHistorySaveFailed"; } }
    finally { if (active(request)) { h.busy = false; draw(); } }
  }
  function dirty() {
    const h = current();
    return h.modal === "edit" && (h.reason.trim() !== "" || historyFields(careerHistoryPages[state.page])
      .filter(field => !field.readonly && !field.calculated)
      .some(field => String(h.draft[field.name] ?? "").trim() !== String(h.baseline[field.name] ?? "").trim()));
  }
  function close() {
    if (!allowed() || current().busy) return;
    const h = current();
    if (h.actionConfirmation) h.actionConfirmation = "";
    else if (dirty()) h.actionConfirmation = "discard";
    else { h.modal = ""; h.confirm = false; h.error = ""; }
    draw();
  }
  function backToList() {
    if (!allowed() || current().busy || current().modal) return;
    const prior = current();
    const directory = prior.directoryContext || { search: prior.search, page: 1, pageSize: 25, total: 0 };
    reset();
    Object.assign(current(), directory, { employees: prior.employees });
    draw(true);
    void loadEmployees(directory.page);
  }

  async function openLinked(page, id) {
    if (!allowed() || !Object.hasOwn(careerHistoryPages, page) || current().busy || current().modal ||
        String(current().employee?.id) !== String(id)) return;
    state.page = page;
    current().entries = [];
    await loadEmployee(id, 1);
  }
  function handleAction(action, target, form) {
    if (!action.startsWith("career-history-")) return false;
    if (!allowed()) return true;
    const h = current();
    if (h.actionConfirmation && !["career-history-action-confirm", "career-history-close"].includes(action)) return true;
    if (action === "career-history-choose") void loadEmployee(target.dataset.employeeId);
    else if (action === "career-history-page") {
      if (h.employee) void loadEmployee(h.employee.id, Number(target.dataset.page));
      else void loadEmployees(Number(target.dataset.page));
    } else if (action === "career-history-back") backToList();
    else if (action === "career-history-new") open();
    else if (action === "career-history-view") open(target.dataset.id);
    else if (action === "career-history-edit" && h.modal === "view") { h.actionConfirmation = "edit"; draw(); }
    else if (action === "career-history-action-confirm" && !h.busy) {
      if (h.actionConfirmation === "edit") open(h.entryId, true);
      else if (h.actionConfirmation === "discard") { h.actionConfirmation = ""; h.modal = ""; h.confirm = false; h.error = ""; draw(); }
    }
    else if (action === "career-history-close") { capture(form); close(); }
    else if (action === "career-history-review") review(form);
    else if (action === "career-history-confirm") void save();
    else if (action === "career-history-revise" && !h.busy) { h.confirm = false; draw(); }
    else if (action === "career-history-retry") { if (h.employee) void loadEmployee(h.employee.id, h.page); else void loadEmployees(h.page); }
    return true;
  }
  if (!state.careerHistory) state.careerHistory = emptyCareerHistory();
  return { reset, loadEmployees, loadEmployee, openLinked, backToList, open, capture, review, save, close, handleAction, context };
}
