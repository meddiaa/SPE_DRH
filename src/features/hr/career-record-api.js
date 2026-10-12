import { apiRequest } from "../../api/request.js";

export const careerRecordSections = Object.freeze({
  careerCivilStatus: "civil",
  careerInitialSituation: "initial",
  careerCurrentSituation: "current"
});

export function listCareerRecords(section, filters = {}) {
  const params = new URLSearchParams({ section, page: String(filters.page || 1) });
  for (const [key, value] of Object.entries(filters)) {
    if (key === "page" || value === undefined || value === null || String(value).trim() === "") continue;
    params.set(key, String(value).trim());
  }
  return apiRequest(`/api/hr/career-records?${params}`);
}

export function getEmployeeCareerRecords(employeeId) {
  return apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-records`);
}

export function getCareerFormReferences() {
  return apiRequest("/api/hr/form-references");
}

export function saveCivilCareerRecord(data, csrfToken) {
  return apiRequest("/api/hr/career-records/civil", {
    method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ data, expectedVersion: 0 })
  });
}

export function saveEmployeeCareerRecord(employeeId, section, payload, csrfToken) {
  return apiRequest(`/api/hr/employees/${encodeURIComponent(employeeId)}/career-records/${section}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(payload)
  });
}
