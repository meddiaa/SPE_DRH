import { t } from "../../shared/i18n.js";
import { h, button, pageHeading, card, stat, pill, format, detailGrid } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";

export function adminDashboard(s) {
  const pendingCount = !hasPermission(s, "accounts.review") ? "—" : s.registrationLoading ? "…" : s.registrationRequests.filter(r => r.status === "pending").length;
  const accountCount = !hasPermission(s, "users.view") ? "—" : s.accessLoading ? "…" : s.accessUsers.length;
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "sampleModuleText")) +
    `<div class="stat-grid">${stat(pendingCount, t(s.lang, "accountRequests"), "red", hasPermission(s, "accounts.review") ? "account-requests" : "")}${stat(accountCount, t(s.lang, "users"), "blue", hasPermission(s, "users.view") ? "access" : "")}${stat(s.accessRoles.length, t(s.lang, "rolesAndPermissions"), "neutral", hasPermission(s, "roles.manage") ? "access" : "")}${stat(s.requests.reduce((n, r) => n + r.history.length, 0), t(s.lang, "history"), "neutral", hasPermission(s, "audit.view") ? "history" : "")}</div>` +
    (hasPermission(s, "accounts.review") || hasPermission(s, "roles.manage") || hasPermission(s, "users.view") ? card(`<h2 class="section-title">${t(s.lang, "accessManagement")}</h2><p>${t(s.lang, "accessIntro")}</p>${button(t(s.lang, "accessManagement"), "access", "secondary")}`) : "");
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
  if (r.roleId) {
    const assignedRole = s.accessRoles.find(role => role.id === r.roleId);
    fields.push([t(s.lang, "role"), assignedRole?.builtIn ? t(s.lang, assignedRole.id) : h(assignedRole?.name || r.roleId)]);
  }
  const confirmation = s.registrationConfirmAction === "approve" ? `<div class="processing-panel">
    <h3>${t(s.lang, "confirmApproveAccount")}</h3>
    <div class="field"><label for="account-role">${t(s.lang, "chooseRole")} <span class="required-mark">*</span></label><select id="account-role" required><option value="">${t(s.lang, "chooseRole")}</option>${s.accessRoles.map(role => `<option value="${h(role.id)}" ${s.selectedApprovalRoleId === role.id ? "selected" : ""}>${role.builtIn ? t(s.lang, role.id) : h(role.name)} (${t(s.lang, role.workspace)})</option>`).join("")}</select></div>
    ${s.registrationRoleError ? `<p class="form-error" role="alert">${t(s.lang, "roleRequired")}</p>` : ""}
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
