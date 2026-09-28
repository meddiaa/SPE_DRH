import { apiRequest } from "../../api/request.js";

export function submitRegistration(details, csrfToken) {
  return apiRequest("/api/registration-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(details)
  });
}

export function getRegistrationRequests() {
  return apiRequest("/api/admin/registration-requests");
}

export function reviewRegistration(requestId, decision, csrfToken, roleId, reason = "") {
  if (!["approve", "reject"].includes(decision)) throw new Error("Invalid review action");
  return apiRequest(`/api/admin/registration-requests/${encodeURIComponent(requestId)}/${decision}`, {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
    body: JSON.stringify(decision === "approve" ? { verifiedAgainstHrRecord: true, roleId } : { reason })
  });
}
