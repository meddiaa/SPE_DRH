import { canPage, hasPermission } from "../../app/access.js";
import { careerRecordSections } from "./career-record-api.js";
import { careerHistoryPages } from "./career-history-api.js";

const allowed = state => state.signedIn && state.role === "hr" && hasPermission(state, "employees.manage");

export function careerListDestination(state) {
  if (!allowed(state)) return null;
  if (Object.hasOwn(careerRecordSections, state.page) && state.careerSectionMode === "form") return state.page;
  if (Object.hasOwn(careerHistoryPages, state.page) &&
      (state.careerHistory?.employee || state.careerHistory?.directoryContext || state.careerHistory?.loading)) return state.page;
  return null;
}

// Linked navigation always carries the currently displayed civil employee ID.
// It never copies one employee's draft into another employee's form.
export function createCareerDossierNavigation({ state, records, history }) {
  async function openLinked(page, employeeId) {
    if (!allowed(state) || state.presentationMode || !canPage(state, page) || page === state.page ||
        state.careerRecordBusy || state.careerHistory?.busy || state.careerHistory?.loading || state.careerHistory?.modal) return false;
    const fromHistory = Object.hasOwn(careerHistoryPages, state.page);
    const currentId = fromHistory ? state.careerHistory?.employee?.id : state.careerSelectedEmployeeId;
    if (!/^\d+$/u.test(String(employeeId)) || !currentId || String(currentId) !== String(employeeId)) return false;
    if (!Object.hasOwn(careerRecordSections, page) && !Object.hasOwn(careerHistoryPages, page)) return false;
    state.careerMenuOpen = true;
    state.menuOpen = false;
    if (Object.hasOwn(careerHistoryPages, page)) {
      if (fromHistory) await history.openLinked(page, employeeId);
      else {
        records.reset();
        history.reset();
        state.page = page;
        await history.loadEmployee(employeeId);
      }
    } else {
      history.reset();
      await records.openLinked(page, employeeId);
    }
    return true;
  }

  function backToList() {
    if (!careerListDestination(state) || state.presentationMode || state.careerRecordBusy ||
        state.careerHistory?.busy || state.careerHistory?.modal) return false;
    if (Object.hasOwn(careerHistoryPages, state.page)) history.backToList();
    else records.backToList();
    return true;
  }
  return { openLinked, backToList };
}
