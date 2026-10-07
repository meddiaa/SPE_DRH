// Synthetic fixtures only. Presentation mode never reads the ministry database.
import { isCareerList } from "../features/hr/career-section-controller.js";
export const presentationPersonnel = Object.freeze([
  { id: 9001, employeeNumber: "DEMO-001", internalCode: "DEMO-19901", firstName: "Amine", lastName: "Exemple",
    employmentStatus: "ACTIVE", direction: { id: 1, name: "Direction des ressources humaines" },
    position: { id: 1, title: "Agent RH" }, grade: { id: 1, name: "Administrateur" },
    dateOfBirth: "1990-01-01", recruitmentDate: "2020-01-01", careerEvents: [] },
  { id: 9002, employeeNumber: "DEMO-002", internalCode: "DEMO-19912", firstName: "Nadia", lastName: "Exemple",
    employmentStatus: "ON_LEAVE", direction: { id: 1, name: "Direction des ressources humaines" },
    position: null, grade: null, dateOfBirth: "1991-01-01", recruitmentDate: "2021-01-01", careerEvents: [] },
  { id: 9003, employeeNumber: "DEMO-003", internalCode: null, firstName: "Samir", lastName: "Exemple",
    employmentStatus: "ACTIVE", direction: null, position: null, grade: null,
    dateOfBirth: "1992-01-01", recruitmentDate: "2022-01-01", careerEvents: [] }
]);

export function loadPresentationPersonnel(state) {
  if (!state.presentationMode || !isCareerList(state)) return;
  const includes = (value, query) => String(value ?? "").toLocaleLowerCase().includes(String(query ?? "").trim().toLocaleLowerCase());
  state.careerEmployees = structuredClone(presentationPersonnel.filter(employee =>
    includes([employee.internalCode, employee.employeeNumber, employee.firstName, employee.lastName, employee.direction?.name].join(" "), state.careerSearch) &&
    includes(`${employee.firstName} ${employee.lastName}`, state.careerNameFilter) &&
    includes(employee.internalCode, state.careerCodeFilter) &&
    (!state.careerStatusFilter || employee.employmentStatus === state.careerStatusFilter)));
  state.careerTotal = state.careerEmployees.length;
  state.careerPage = 1;
  state.careerSelectedEmployeeId = null;
  state.careerDetail = null;
  state.careerWorkbookContext = {};
}
