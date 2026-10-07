import { apiRequest } from "../../api/request.js";
import { canUseCareer, isCareerList } from "./career-section-controller.js";

const eventTypes = new Set(["APPOINTMENT", "PROMOTION", "GRADE_CHANGE", "POSITION_CHANGE", "TRANSFER"]);
const idValue = value => {
  if (value === "" || value === null || value === undefined) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : NaN;
};

export function createCareerController({ state, draw }) {
  let listVersion = 0;
  let detailVersion = 0;
  let optionsVersion = 0;
  let saveVersion = 0;

  const canUse = () => canUseCareer(state) && state.careerSectionMode !== "form";

  function clearForm() {
    optionsVersion += 1;
    state.careerOptionsLoading = false;
    state.careerFormOpen = false;
    state.careerFormPhase = "edit";
    state.careerBusy = false;
    state.careerDraft = null;
  }

  async function loadEmployees(page = state.careerPage) {
    if (!isCareerList(state)) return;
    const version = ++listVersion;
    const epoch = state.authEpoch;
    state.careerPage = Math.max(1, Number(page) || 1);
    state.careerLoading = true;
    state.careerError = "";
    draw();
    try {
      const params = new URLSearchParams({ q: String(state.careerSearch || "").trim(), page: String(state.careerPage) });
      for (const [key, value] of [["name", state.careerNameFilter], ["internalCode", state.careerCodeFilter], ["status", state.careerStatusFilter]]) {
        const filter = String(value || "").trim();
        if (filter) params.set(key, filter);
      }
      const result = await apiRequest(`/api/hr/employees?${params}`);
      if (version !== listVersion || epoch !== state.authEpoch || !canUse()) return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw new Error("career directory unavailable");
      state.careerEmployees = result.body.employees;
      state.careerPage = Number(result.body.page) || state.careerPage;
      state.careerPageSize = Number(result.body.pageSize) || 25;
      state.careerTotal = Number(result.body.total) || 0;
    } catch {
      if (version === listVersion && epoch === state.authEpoch && canUse()) state.careerError = "careerListUnavailable";
    } finally {
      if (version === listVersion && epoch === state.authEpoch && canUse()) {
        state.careerLoading = false;
        draw();
      }
    }
  }

  async function openEmployee(id) {
    const employeeId = String(id ?? "");
    if (!canUse() || !/^\d+$/u.test(employeeId) ||
        !state.careerEmployees.some(employee => String(employee.id) === employeeId)) return;
    const version = ++detailVersion;
    listVersion += 1;
    state.careerLoading = false;
    state.careerSectionMode = "dossier";
    const epoch = state.authEpoch;
    state.careerWorkbookContext = null;
    state.careerSelectedEmployeeId = employeeId;
    state.careerDetail = null;
    state.careerDetailLoading = true;
    state.careerError = "";
    clearForm();
    draw(true);
    try {
      const result = await apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}`);
      if (version !== detailVersion || epoch !== state.authEpoch || !canUse() || state.careerSelectedEmployeeId !== employeeId) return;
      if (!result.ok || !result.body?.employee) throw new Error("career dossier unavailable");
      state.careerDetail = result.body.employee;
      state.careerWorkbookContext = { employeeId: result.body.employee.id, internalCode: result.body.employee.internalCode || "" };
    } catch {
      if (version === detailVersion && epoch === state.authEpoch && canUse()) state.careerError = "careerDossierUnavailable";
    } finally {
      if (version === detailVersion && epoch === state.authEpoch && canUse()) {
        state.careerDetailLoading = false;
        draw(true);
      }
    }
  }

  async function loadOptions() {
    if (!canUse() || !state.careerFormOpen) return;
    const version = ++optionsVersion;
    const epoch = state.authEpoch;
    const selectedId = String(state.careerSelectedEmployeeId);
    state.careerOptionsLoading = true;
    state.careerError = "";
    draw();
    try {
      const result = await apiRequest("/api/hr/careers/options");
      if (version !== optionsVersion || epoch !== state.authEpoch || !canUse() ||
          !state.careerFormOpen || String(state.careerSelectedEmployeeId) !== selectedId) return;
      if (!result.ok || !result.body || !Array.isArray(result.body.directions) ||
          !Array.isArray(result.body.positions) || !Array.isArray(result.body.grades)) throw new Error("career references unavailable");
      state.careerOptions = { directions: result.body.directions, positions: result.body.positions, grades: result.body.grades };
    } catch {
      if (version === optionsVersion && epoch === state.authEpoch && canUse() &&
          state.careerFormOpen && String(state.careerSelectedEmployeeId) === selectedId) state.careerError = "careerOptionsUnavailable";
    } finally {
      if (version === optionsVersion && epoch === state.authEpoch && canUse() && state.careerFormOpen) {
        state.careerOptionsLoading = false;
        draw();
      }
    }
  }

  function beginEvent() {
    if (!canUse() || !state.careerDetail || state.careerDetailLoading || state.careerBusy) return;
    state.careerError = "";
    state.careerFormOpen = true;
    state.careerFormPhase = "edit";
    state.careerDraft = {
      type: "APPOINTMENT",
      effectiveDate: "",
      decisionNumber: "",
      decisionDate: "",
      description: "",
      directionId: state.careerDetail.direction?.id ?? "",
      positionId: state.careerDetail.position?.id ?? "",
      gradeId: state.careerDetail.grade?.id ?? ""
    };
    draw();
    void loadOptions();
  }

  function updateDraft(name, value) {
    if (!canUse() || !state.careerFormOpen || state.careerFormPhase !== "edit" || !state.careerDraft ||
        !["type", "effectiveDate", "decisionNumber", "decisionDate", "description", "directionId", "positionId", "gradeId"].includes(name)) return;
    state.careerDraft[name] = value;
    if (name === "type") {
      state.careerError = "";
      draw();
    }
  }

  function prepareEvent(form) {
    if (!canUse() || !state.careerDetail || !state.careerFormOpen || state.careerFormPhase !== "edit" || state.careerBusy) return;
    const value = name => String(form.elements[name]?.value ?? "").trim();
    const draft = {
      type: value("type"), effectiveDate: value("effectiveDate"), decisionNumber: value("decisionNumber"),
      decisionDate: value("decisionDate"), description: value("description"),
      directionId: idValue(value("directionId")), positionId: idValue(value("positionId")), gradeId: idValue(value("gradeId"))
    };
    state.careerDraft = draft;
    if (!eventTypes.has(draft.type) || !draft.effectiveDate || !draft.decisionDate || !draft.decisionNumber ||
        [draft.directionId, draft.positionId, draft.gradeId].some(id => Number.isNaN(id))) {
      state.careerError = "careerRequired";
      draw();
      return;
    }
    const currentValues = {
      directionId: idValue(state.careerDetail.direction?.id),
      positionId: idValue(state.careerDetail.position?.id),
      gradeId: idValue(state.careerDetail.grade?.id)
    };
    if (["directionId", "positionId", "gradeId"].some(field => currentValues[field] !== null && draft[field] === null)) {
      state.careerError = "careerReferenceRequired";
      draw();
      return;
    }
    const latestEffectiveDate = state.careerDetail.careerEvents?.map(event => event.effectiveDate).filter(Boolean).sort().at(-1) || "";
    const earliestAllowedDate = [state.careerDetail.recruitmentDate, latestEffectiveDate].filter(Boolean).sort().at(-1) || "";
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const today = `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
    if (draft.effectiveDate > today || draft.decisionDate > today) {
      state.careerError = "careerFutureDate";
      draw();
      return;
    }
    if (state.careerDetail.recruitmentDate && draft.effectiveDate < state.careerDetail.recruitmentDate) {
      state.careerError = "careerDateBeforeRecruitment";
      draw();
      return;
    }
    if (earliestAllowedDate && draft.effectiveDate < earliestAllowedDate) {
      state.careerError = "careerDateBeforeLatest";
      draw();
      return;
    }
    const current = state.careerDetail;
    const changed = {
      direction: draft.directionId !== idValue(current.direction?.id),
      position: draft.positionId !== idValue(current.position?.id),
      grade: draft.gradeId !== idValue(current.grade?.id)
    };
    const matchingChange = {
      APPOINTMENT: changed.position,
      PROMOTION: changed.grade,
      GRADE_CHANGE: changed.grade,
      POSITION_CHANGE: changed.position,
      TRANSFER: changed.direction
    }[draft.type];
    if (!matchingChange) {
      state.careerError = "careerTypeChangeRequired";
      draw();
      return;
    }
    state.careerError = "";
    state.careerFormPhase = "confirm";
    draw();
  }

  function cancelEvent() {
    if (state.careerBusy) return;
    clearForm();
    state.careerError = "";
    draw();
  }

  function editEvent() {
    if (!canUse() || !state.careerFormOpen || state.careerFormPhase !== "confirm" || state.careerBusy) return;
    state.careerFormPhase = "edit";
    state.careerError = "";
    draw();
  }

  async function confirmEvent() {
    if (!canUse() || !state.careerDetail || !state.careerFormOpen || state.careerFormPhase !== "confirm" || state.careerBusy) return;
    const employeeId = String(state.careerSelectedEmployeeId);
    const epoch = state.authEpoch;
    const version = ++saveVersion;
    const ownsSave = () => version === saveVersion && epoch === state.authEpoch && canUse() &&
      String(state.careerSelectedEmployeeId) === employeeId;
    const expectedVersion = Number(state.careerDetail.careerVersion);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      state.careerError = "careerVersionUnavailable";
      draw();
      return;
    }
    const draft = state.careerDraft;
    const body = { type: draft.type, effectiveDate: draft.effectiveDate, decisionNumber: draft.decisionNumber,
      decisionDate: draft.decisionDate, description: draft.description, directionId: draft.directionId,
      positionId: draft.positionId, gradeId: draft.gradeId, expectedVersion };
    state.careerBusy = true;
    state.careerError = "";
    draw();
    try {
      const result = await apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-events`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken }, body: JSON.stringify(body)
      });
      if (!ownsSave()) return;
      if (result.status === 409) {
        clearForm();
        state.careerBusy = false;
        await openEmployee(employeeId);
        if (ownsSave()) {
          state.careerError = "careerConflict";
          draw();
        }
        return;
      }
      if (result.status === 400) {
        state.careerError = "careerValidationFailed";
        state.careerFormPhase = "edit";
        return;
      }
      if (!result.ok || !result.body?.employee) throw new Error("career event could not be saved");
      state.careerDetail = result.body.employee;
      state.careerEmployees = state.careerEmployees.map(employee => String(employee.id) === employeeId ? {
        ...employee, direction: result.body.employee.direction, position: result.body.employee.position, grade: result.body.employee.grade
      } : employee);
      clearForm();
      state.careerError = "";
    } catch {
      if (ownsSave()) state.careerError = "careerSaveUnavailable";
    } finally {
      if (ownsSave()) {
        state.careerBusy = false;
        draw();
      }
    }
  }

  function backToList() {
    if (!canUse()) return;
    detailVersion += 1;
    optionsVersion += 1;
    saveVersion += 1;
    state.careerSectionMode = "list";
    state.careerOptions = null;
    state.careerOptionsLoading = false;
    state.careerSelectedEmployeeId = null;
    state.careerDetail = null;
    state.careerWorkbookContext = null;
    state.careerDetailLoading = false;
    state.careerError = "";
    clearForm();
    draw(true);
  }

  function invalidate() {
    listVersion += 1;
    detailVersion += 1;
    optionsVersion += 1;
    saveVersion += 1;
  }

  return { loadEmployees, openEmployee, beginEvent, updateDraft, prepareEvent, editEvent, cancelEvent, confirmEvent, backToList, invalidate };
}
