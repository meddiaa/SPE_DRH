import { isCareerList } from "./career-section-controller.js";

const controls = new Map([
  ["career-search", ["careerSearch", 100]],
  ["career-name-filter", ["careerNameFilter", 100]],
  ["career-code-filter", ["careerCodeFilter", 64]],
  ["career-status-filter", ["careerStatusFilter", 20]]
]);

export function updateCareerFilter(state, control) {
  if (!isCareerList(state)) return false;
  const field = controls.get(control?.id);
  if (!field || typeof control.value !== "string" || control.value.length > field[1]) return false;
  state[field[0]] = control.value;
  return true;
}

export function readCareerFilters(state, form) {
  for (const id of controls.keys()) {
    const control = form?.querySelector?.(`#${id}`);
    if (control) updateCareerFilter(state, control);
  }
}

export function resetCareerFilters(state) {
  for (const [key] of controls.values()) state[key] = "";
}
