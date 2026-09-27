import { t } from "../../shared/i18n.js";
import { h, button, pageHeading, card, stat, pill, format, detailGrid } from "../../ui/components.js";

export function adminDashboard(s) {
  const pendingCount = s.registrationLoading ? "…" : s.registrationRequests.filter(r => r.status === "pending").length;
  const accountCount = s.registrationLoading ? "…" : 3 + s.registrationRequests.filter(r => r.status === "approved").length;
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "sampleModuleText")) +
    `<div class="stat-grid">${stat(pendingCount, t(s.lang, "accountRequests"), "red", "account-requests")}${stat(accountCount, t(s.lang, "users"), "blue", "users")}${stat(3, t(s.lang, "permissions"), "neutral", "permissions")}${stat(s.requests.reduce((n, r) => n + r.history.length, 0), t(s.lang, "history"), "neutral", "history")}</div>` +
    card(`<h2 class="section-title">${t(s.lang, "permissions")}</h2><div class="permission-list">${["employee", "hr", "admin"].map(k => `<div class="permission-row"><strong>${t(s.lang, k)}</strong><span>${k === "employee" ? t(s.lang, "myRequests") : k === "hr" ? t(s.lang, "requests") : t(s.lang, "users")}</span></div>`).join("")}</div>`);
}

export function accountRequests(s) {
  let content;
  if (s.registrationLoading) {
    content = `<p role="status">${t(s.lang, "checkingSession")}</p>`;
  } else if (s.registrationError) {
    content = `<p class="form-error" role="alert">${t(s.lang, s.registrationError)}</p>${button(t(s.lang, "reload"), "reload-account-requests", "secondary")}`;
  } else if (!s.registrationRequests.length) {
    content = `<div class="empty-state">${t(s.lang, "noAccountRequests")}</div>`;
  } else {
    const items = [...s.registrationRequests].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    content = `<div class="table-wrap"><table><thead><tr>${["applicant", "employeeNumber", "email", "receivedOn", "status", "action"].map(k => `<th scope="col">${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${items.map(r => `<tr>
      <td data-label="${t(s.lang, "applicant")}">${h(r.firstName)} ${h(r.lastName)}</td>
      <td data-label="${t(s.lang, "employeeNumber")}">${h(r.employeeNumber)}</td>
      <td data-label="${t(s.lang, "email")}">${h(r.email)}</td>
      <td data-label="${t(s.lang, "receivedOn")}">${format(s, r.submittedAt)}</td>
      <td data-label="${t(s.lang, "status")}">${pill(r.status, s.lang)}</td>
      <td data-label="${t(s.lang, "action")}"><button type="button" class="text-button" data-action="open-account-request" data-id="${h(r.requestId)}">${t(s.lang, "reviewApplication")}</button></td>
    </tr>`).join("")}</tbody></table></div>`;
  }
  return pageHeading(t(s.lang, "accountRequests"), t(s.lang, "accountRequestsIntro"), button(t(s.lang, "reload"), "reload-account-requests", "secondary")) + card(content);
}

export function accountRequestDetail(s) {
  const r = s.registrationRequests.find(item => item.requestId === s.selectedRegistrationId);
  if (!r) return accountRequests(s);
  const fields = [
    [t(s.lang, "requestReference"), h(r.requestId)],
    [t(s.lang, "status"), pill(r.status, s.lang)],
    [t(s.lang, "employeeNumber"), h(r.employeeNumber)],
    [t(s.lang, "receivedOn"), format(s, r.submittedAt)],
    [t(s.lang, "firstName"), h(r.firstName)],
    [t(s.lang, "lastName"), h(r.lastName)],
    [t(s.lang, "dateOfBirth"), h(r.dateOfBirth)],
    [t(s.lang, "email"), h(r.email)],
    [t(s.lang, "phone"), h(r.phone || "—")]
  ];
  const confirmation = s.registrationConfirmAction === "approve" ? `<div class="processing-panel">
    <h3>${t(s.lang, "confirmApproveAccount")}</h3>
    <label class="choice-option"><input type="checkbox" id="identity-verified"><span><strong>${t(s.lang, "verifiedIdentity")}</strong></span></label>
    ${s.registrationVerificationError ? `<p class="form-error" role="alert">${t(s.lang, "verificationRequired")}</p>` : ""}
    <div class="button-row">${button(t(s.lang, "confirmApproveAccount"), "confirm-approve-account", "success")}${button(t(s.lang, "cancel"), "cancel-account-review", "secondary")}</div>
  </div>` : s.registrationConfirmAction === "reject" ? `<div class="processing-panel"><h3>${t(s.lang, "confirmRejectAccount")}</h3><div class="button-row">${button(t(s.lang, "confirmRejectAccount"), "confirm-reject-account", "danger")}${button(t(s.lang, "cancel"), "cancel-account-review", "secondary")}</div></div>` : "";
  return `<div class="breadcrumbs"><button type="button" data-action="account-requests">${t(s.lang, "accountRequests")}</button><span>›</span>${h(r.requestId)}</div>` +
    pageHeading(t(s.lang, "accountRequestDetails")) +
    card(`<p class="section-note">${t(s.lang, "accountRequestsIntro")}</p>${detailGrid(fields)}
      ${r.status === "pending" ? `<div class="button-row">${button(t(s.lang, "approveAccount"), "show-approve-account", "success")}${button(t(s.lang, "rejectAccount"), "show-reject-account", "danger")}</div>` : ""}
      ${confirmation}
      ${s.registrationError ? `<p class="form-error module-content" role="alert">${t(s.lang, s.registrationError)}</p>` : ""}`);
}
