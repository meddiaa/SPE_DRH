import { t, matchesSearch } from "../../shared/i18n.js";
import { h, button, pageHeading, card, stat, pill, format, detailGrid } from "../../ui/components.js";
import { assignableRoles, hasPermission } from "../../app/access.js";

export function adminDashboard(s) {
  const pendingCount = !hasPermission(s, "accounts.review") ? "—" : s.registrationLoading ? "…" : s.registrationRequests.filter(r => r.status === "pending").length;
  const accountCount = !hasPermission(s, "users.view") ? "—" : s.accessLoading ? "…" : s.accessUsers.length;
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "sampleModuleText")) +
    `<div class="stat-grid">${stat(pendingCount, t(s.lang, "accountRequests"), "red", hasPermission(s, "accounts.review") ? "account-requests" : "")}${stat(accountCount, t(s.lang, "users"), "blue", hasPermission(s, "users.view") ? "users" : "")}${stat(s.requests.reduce((n, r) => n + r.history.length, 0), t(s.lang, "history"), "neutral", hasPermission(s, "audit.view") ? "history" : "")}</div>`;
}

export function documentCatalog(s) {
  const heading = pageHeading(t(s.lang, "documentCatalog"), t(s.lang, "catalogIntro"),
    button(t(s.lang, "reload"), "reload-catalog", "secondary"));
  if (s.catalogLoading) return heading + card(`<p role="status">${t(s.lang, "checkingSession")}</p>`);
  if (s.catalogError === "catalogUnavailable") return heading + card(`<p class="form-error" role="alert">${t(s.lang, s.catalogError)}</p>`);
  const draft = s.catalogDraft;
  const form = card(`<h2 class="section-title">${t(s.lang, "addDocumentType")}</h2>
    <form id="catalog-form">
      <div class="field"><label for="catalog-kind">${t(s.lang, "catalogKind")}</label><select id="catalog-kind" name="kind" required>${["attestation", "certificat", "autre"].map(kind => `<option value="${kind}" ${draft.kind === kind ? "selected" : ""}>${t(s.lang, kind)}</option>`).join("")}</select></div>
      <div class="form-grid">${[["nameFr", "catalogNameFr"], ["nameEn", "catalogNameEn"], ["nameAr", "catalogNameAr"]].map(([name, label]) => `<div class="field"><label for="catalog-${name}">${t(s.lang, label)}</label><input id="catalog-${name}" name="${name}" value="${h(draft[name])}" minlength="3" maxlength="120" required></div>`).join("")}</div>
      ${s.catalogError ? `<p class="form-error" role="alert">${t(s.lang, s.catalogError)}</p>` : ""}
      <div class="button-row"><button class="button button--primary" type="submit" ${s.catalogBusy ? "disabled" : ""}>${t(s.lang, "addDocumentType")}</button></div>
    </form>`);
  const rows = s.documentCatalog.map(type => `<tr><td data-label="${t(s.lang, "documentType")}">${h(type.names[s.lang] || type.names.fr)}</td><td data-label="${t(s.lang, "catalogKind")}">${t(s.lang, type.kind)}</td></tr>`).join("");
  const list = card(`<h2 class="section-title">${t(s.lang, "documentCatalog")}</h2>${rows ? `<div class="table-wrap"><table><thead><tr><th scope="col">${t(s.lang, "documentType")}</th><th scope="col">${t(s.lang, "catalogKind")}</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state">${t(s.lang, "noCatalogTypes")}</div>`}`);
  return heading + `<div class="layout-stack">${form}${list}</div>`;
}

export function accountRequestResults(s) {
  if (!s.registrationRequests.length) return `<div class="empty-state" role="status">${t(s.lang, "noAccountRequests")}</div>`;
  const items = s.registrationRequests.filter(r =>
    (s.accountRequestStatus === "all" || r.status === s.accountRequestStatus) &&
    matchesSearch(s.accountRequestSearch, r.firstName, r.lastName, `${r.firstName} ${r.lastName}`, r.employeeNumber, r.email))
    .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  if (!items.length) return `<div class="empty-state" role="status">${t(s.lang, "noMatchingAccountRequests")}</div>`;
  return `<p class="filter-count" role="status">${t(s.lang, "resultCount").replace("{count}", items.length)}</p><div class="table-wrap"><table><thead><tr>${["applicant", "employeeNumber", "email", "receivedOn", "status", "action"].map(k => `<th scope="col">${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${items.map(r => `<tr>
      <td data-label="${t(s.lang, "applicant")}">${h(r.firstName)} ${h(r.lastName)}</td>
      <td data-label="${t(s.lang, "employeeNumber")}">${h(r.employeeNumber)}</td>
      <td data-label="${t(s.lang, "email")}">${h(r.email)}</td>
      <td data-label="${t(s.lang, "receivedOn")}">${format(s, r.submittedAt)}</td>
      <td data-label="${t(s.lang, "status")}">${pill(r.status, s.lang)}</td>
      <td data-label="${t(s.lang, "action")}"><button type="button" class="text-button" data-action="open-account-request" data-id="${h(r.requestId)}">${t(s.lang, "reviewApplication")}</button></td>
    </tr>`).join("")}</tbody></table></div>`;
}

export function accountRequests(s) {
  const content = s.registrationLoading ? `<p role="status">${t(s.lang, "checkingSession")}</p>` :
    s.registrationError ? `<p class="form-error" role="alert">${t(s.lang, s.registrationError)}</p>${button(t(s.lang, "reload"), "reload-account-requests", "secondary")}` :
    `<div class="filters"><div class="field field--search"><label for="account-request-search">${t(s.lang, "search")}</label><input class="filter-input" id="account-request-search" type="search" value="${h(s.accountRequestSearch)}" placeholder="${t(s.lang, "accountSearchHint")}"></div><div class="field"><label for="account-request-status">${t(s.lang, "status")}</label><select id="account-request-status" class="filter-input">${["all", "pending", "approved", "rejected"].map(key => `<option value="${key}" ${s.accountRequestStatus === key ? "selected" : ""}>${t(s.lang, key === "all" ? "allStatuses" : key === "pending" ? "pendingReview" : key)}</option>`).join("")}</select></div></div><div id="account-request-results">${accountRequestResults(s)}</div>`;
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
  if (r.roleId) fields.push([t(s.lang, "role"), assignableRoles.includes(r.roleId) ? t(s.lang, r.roleId) : h(r.roleId)]);
  const confirmation = s.registrationConfirmAction === "approve" ? `<div class="processing-panel">
    <h3>${t(s.lang, "confirmApproveAccount")}</h3>
    <div class="field"><label for="account-role">${t(s.lang, "chooseRole")} <span class="required-mark">*</span></label><select id="account-role" required><option value="">${t(s.lang, "chooseRole")}</option>${assignableRoles.map(role => `<option value="${role}" ${s.selectedApprovalRoleId === role ? "selected" : ""}>${t(s.lang, role)}</option>`).join("")}</select></div>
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
