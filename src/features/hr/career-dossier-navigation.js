import { canPage, hasPermission } from "../../app/access.js";
import { careerRecordSections } from "./career-record-api.js";
import { careerHistoryPages } from "./career-history-api.js";
import { careerSupplementPages } from "./career-supplement-api.js";

const allowed = state => state.signedIn && state.role === "hr" && hasPermission(state, "employees.manage");

export function careerListDestination(state) {
  if (!allowed(state)) return null;
  if (Object.hasOwn(careerRecordSections, state.page) && state.careerSectionMode === "form") return state.page;
  if (Object.hasOwn(careerHistoryPages, state.page) &&
      (state.careerHistory?.employee || state.careerHistory?.directoryContext || state.careerHistory?.loading)) return state.page;
  if (Object.hasOwn(careerSupplementPages, state.page) &&
      (state.careerSupplements?.employee || state.careerSupplements?.directoryContext || state.careerSupplements?.loading)) return state.page;
  return null;
}

// Linked navigation always carries the currently displayed civil employee ID.
// It never copies one employee's draft into another employee's form.
export function createCareerDossierNavigation({ state, records, history, supplements = null }) {
  async function openLinked(page, employeeId) {
    if (!allowed(state) || state.presentationMode || !canPage(state, page) || page === state.page ||
        state.careerRecordBusy || state.careerHistory?.busy || state.careerHistory?.loading || state.careerHistory?.modal ||
        state.careerSupplements?.busy || state.careerSupplements?.loading || state.careerSupplements?.modal) return false;
    const fromHistory = Object.hasOwn(careerHistoryPages, state.page);
    const fromSupplement = Object.hasOwn(careerSupplementPages, state.page);
    const currentId = fromSupplement ? state.careerSupplements?.employee?.id :
      fromHistory ? state.careerHistory?.employee?.id : state.careerSelectedEmployeeId;
    if (!/^\d+$/u.test(String(employeeId)) || !currentId || String(currentId) !== String(employeeId)) return false;
    const toSupplement = Object.hasOwn(careerSupplementPages, page);
    if (!Object.hasOwn(careerRecordSections, page) && !Object.hasOwn(careerHistoryPages, page) && !toSupplement) return false;
    if (toSupplement && !supplements) return false;
    state.careerMenuOpen = Object.hasOwn(careerRecordSections, page);
    state.careerProgressionMenuOpen = !state.careerMenuOpen;
    state.menuOpen = false;
    if (toSupplement) {
      if (fromSupplement) await supplements.openLinked(page, employeeId);
      else {
        records.reset(); history.reset(); supplements.reset(); state.page = page;
        await supplements.loadEmployee(employeeId);
      }
    } else if (Object.hasOwn(careerHistoryPages, page)) {
      supplements?.reset();
      if (fromHistory) await history.openLinked(page, employeeId);
      else {
        records.reset();
        history.reset();
        state.page = page;
        await history.loadEmployee(employeeId);
      }
    } else {
      supplements?.reset();
      history.reset();
      await records.openLinked(page, employeeId);
    }
    return true;
  }

  function backToList() {
    if (!careerListDestination(state) || state.presentationMode || state.careerRecordBusy ||
        state.careerHistory?.busy || state.careerHistory?.modal || state.careerSupplements?.busy || state.careerSupplements?.modal) return false;
    if (Object.hasOwn(careerSupplementPages, state.page)) {
      if (!supplements) return false;
      supplements.backToList();
    } else if (Object.hasOwn(careerHistoryPages, state.page)) history.backToList();
    else records.backToList();
    return true;
  }
  return { openLinked, backToList };
}
