export const workspaceRoles = Object.freeze(["employee", "hr", "admin"]);
export const hasPermission = (state, code) => state.user?.permissions?.includes(code) === true;

export function canPage(state, page) {
  if (page === "careerReferences") return state.signedIn && state.role === "admin" && hasPermission(state, "career_references.manage");
  if (["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation", "careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory", "careerTermination", "careerSpecialCases", "careerTraining", "careerQualification", "careerTerminationReasons", "careerProgressionMenu"].includes(page)) {
    return state.signedIn && state.role === "hr" && hasPermission(state, "employees.manage");
  }
  if (page === "dashboard" || page === "help" || page === "profile") return true;
  const permissions = {
    newRequest: "requests.create", leaveRequest: "requests.create", myLeaves: "requests.view_own", myRequests: "requests.view_own", myDocuments: "documents.view_own",
    requests: "requests.view", employees: "employees.view",
    leave: "employees.manage", careers: "employees.manage", payroll: "payroll.view",
    history: state.role === "admin" ? "audit.view" : "history.view",
    users: "users.view",
    documentCatalog: "catalog.manage", leaveTypes: "leave_types.manage"
  };
  if (page === "detail") return hasPermission(state, state.role === "hr" ? "requests.view" : "requests.view_own");
  if (page === "leaveDetail") return hasPermission(state, state.role === "hr" ? "requests.view" : "requests.view_own");
  return !!permissions[page] && hasPermission(state, permissions[page]);
}
