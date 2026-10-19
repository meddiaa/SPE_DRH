import { apiRequest } from "../../api/request.js";

export const careerHistoryPages = Object.freeze({
  careerRankHistory: "rank",
  careerSeniorPositionHistory: "senior-position",
  careerSeniorFunctionHistory: "senior-function"
});

export function getCareerHistory(employeeId, kind, page = 1) {
  const query = new URLSearchParams({ kind, page: String(page) });
  return apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-history?${query}`);
}

export function saveCareerHistory(employeeId, kind, entryId, payload, csrfToken) {
  const entryPath = entryId ? `/${encodeURIComponent(entryId)}` : "";
  return apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-history/${encodeURIComponent(kind)}${entryPath}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(payload)
  });
}
