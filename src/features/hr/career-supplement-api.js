import { apiRequest } from "../../api/request.js";

export const careerSupplementPages = Object.freeze({
  careerTermination: "termination",
  careerSpecialCases: "special-case",
  careerTraining: "training",
  careerQualification: "qualification"
});

export const careerSupplementReferencePages = Object.freeze({
  careerTerminationReasons: "termination-reasons"
});

export function getCareerSupplements(employeeId, kind, page = 1) {
  const query = new URLSearchParams({ kind, page: String(page) });
  return apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-supplements?${query}`);
}

export function getCareerSupplementReferences() {
  return apiRequest("/api/hr/career-supplements/references");
}

export function saveCareerSupplement(employeeId, kind, entryId, payload, csrfToken) {
  const entryPath = entryId ? `/${encodeURIComponent(entryId)}` : "";
  return apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-supplements/${encodeURIComponent(kind)}${entryPath}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(payload)
  });
}
