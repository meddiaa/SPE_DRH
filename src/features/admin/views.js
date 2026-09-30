import { t, matchesSearch } from "../../shared/i18n.js";
import { h, button, dialogCloseButton, pageHeading, card, stat, pill, format, detailGrid } from "../../ui/components.js";
import { assignableRoles, hasPermission } from "../../app/access.js";

const algiersDateKey = value => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

const statValue = (s, permission, loading, error, count) =>
  !hasPermission(s, permission) || error ? "—" : loading ? "…" : count;

export function adminDashboard(s, now = new Date()) {
  const canReviewAccounts = hasPermission(s, "accounts.review");
  const canViewUsers = hasPermission(s, "users.view");
  const canManageCatalog = hasPermission(s, "catalog.manage");
  const canManageLeaveTypes = hasPermission(s, "leave_types.manage");
  const today = algiersDateKey(now);
  const accountRequests = Array.isArray(s.registrationRequests) ? s.registrationRequests : [];
  const pendingCount = statValue(s, "accounts.review", s.registrationLoading, s.registrationError,
    accountRequests.filter(request => request.status === "pending").length);
  const todayCount = statValue(s, "accounts.review", s.registrationLoading, s.registrationError,
    accountRequests.filter(request => today && algiersDateKey(request.submittedAt) === today).length);
  const userCount = statValue(s, "users.view", s.accessLoading, s.accessError,
    Array.isArray(s.accessUsers) ? s.accessUsers.length : 0);
  const rejectedCount = statValue(s, "accounts.review", s.registrationLoading, s.registrationError,
    accountRequests.filter(request => request.status === "rejected").length);
  const documentTypeCount = statValue(s, "catalog.manage", s.catalogLoading, s.catalogError,
    (Array.isArray(s.documentCatalog) ? s.documentCatalog : []).filter(type => type.active !== false).length);
  const leaveTypeCount = statValue(s, "leave_types.manage", s.leaveLoading, s.leaveError,
    (Array.isArray(s.leaveTypes) ? s.leaveTypes : []).filter(type => type.active !== false).length);
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "adminDashboardStatsNote")) +
    `<div class="stat-grid stat-grid--admin">${stat(pendingCount, t(s.lang, "pendingAccountRequests"), "institutional", canReviewAccounts ? "account-requests" : "")}${stat(todayCount, t(s.lang, "accountRequestsToday"), "blue", canReviewAccounts ? "account-requests" : "")}${stat(userCount, t(s.lang, "userAccounts"), "green", canViewUsers ? "users" : "")}${stat(rejectedCount, t(s.lang, "rejectedAccountRequests"), "neutral", canReviewAccounts ? "account-requests" : "")}${stat(documentTypeCount, t(s.lang, "activeDocumentTypes"), "blue", canManageCatalog ? "document-catalog" : "")}${stat(leaveTypeCount, t(s.lang, "activeLeaveTypes"), "green", canManageLeaveTypes ? "leave-types" : "")}</div>`;
}

export function catalogResults(s) {
  if (!s.documentCatalog.length) return `<div class="empty-state" role="status">${t(s.lang, "noCatalogTypes")}</div>`;
  const items = s.documentCatalog.filter(type =>
    (s.catalogKindFilter === "all" || type.kind === s.catalogKindFilter) &&
    (s.catalogStatusFilter === "all" || (type.active === false ? "retired" : "active") === s.catalogStatusFilter) &&
    matchesSearch(s.catalogSearch, ...Object.values(type.names)));
  if (!items.length) return `<div class="empty-state" role="status">${t(s.lang, "noMatchingCatalogTypes")}</div>`;
  return `<p class="filter-count" role="status">${t(s.lang, "resultCount").replace("{count}", items.length)}</p>
    <div class="table-wrap"><table><thead><tr>${["documentType", "catalogKind", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${items.map(type => `<tr>
      <td data-label="${t(s.lang, "documentType")}">${h(type.names[s.lang] || type.names.fr)}</td>
      <td data-label="${t(s.lang, "catalogKind")}">${t(s.lang, type.kind)}</td>
      <td data-label="${t(s.lang, "status")}"><span class="status-pill ${type.active === false ? "status--cancelled" : "status--approved"}">${t(s.lang, type.active === false ? "catalogRetiredStatus" : "catalogActive")}</span></td>
      <td data-label="${t(s.lang, "action")}">${type.active === false ? "—" : `<button type="button" class="text-button text-button--danger" data-action="delete-catalog-type" data-id="${h(type.id)}">${t(s.lang, "deleteDocumentType")}</button>`}</td>
    </tr>`).join("")}</tbody></table></div>`;
}

export function documentCatalog(s) {
  const heading = pageHeading(t(s.lang, "documentCatalog"), t(s.lang, "catalogIntro"),
    button(t(s.lang, "addDocumentType"), "show-catalog-form", "primary", s.catalogLoading ? "disabled" : ""));
  if (s.catalogLoading) return heading + card(`<p role="status">${t(s.lang, "checkingSession")}</p>`);
  const draft = s.catalogDraft;
  const filters = `<div class="filters"><div class="field field--search"><label for="catalog-search">${t(s.lang, "search")}</label><input class="filter-input" id="catalog-search" type="search" value="${h(s.catalogSearch)}" placeholder="${t(s.lang, "catalogSearchHint")}"></div>
    <div class="field"><label for="catalog-kind-filter">${t(s.lang, "catalogKind")}</label><select class="filter-input" id="catalog-kind-filter">${["all", "attestation", "certificat", "autre"].map(kind => `<option value="${kind}" ${s.catalogKindFilter === kind ? "selected" : ""}>${t(s.lang, kind === "all" ? "catalogAllKinds" : kind)}</option>`).join("")}</select></div>
    <div class="field"><label for="catalog-status">${t(s.lang, "status")}</label><select class="filter-input" id="catalog-status">${["active", "retired", "all"].map(status => `<option value="${status}" ${s.catalogStatusFilter === status ? "selected" : ""}>${t(s.lang, status === "all" ? "catalogAllStatuses" : status === "active" ? "catalogActive" : "catalogRetiredStatus")}</option>`).join("")}</select></div></div>`;
  const list = card(`<div class="card-heading"><h2>${t(s.lang, "documentCatalog")}</h2>${button(t(s.lang, "reload"), "reload-catalog", "secondary")}</div>${filters}<div id="catalog-results">${catalogResults(s)}</div>`);
  const form = s.catalogFormOpen && !s.catalogConfirmAction ? `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form" role="dialog" aria-modal="true" aria-labelledby="catalog-form-title">${dialogCloseButton(s, "cancel-catalog-form", s.catalogBusy)}<h2 id="catalog-form-title">${t(s.lang, "addDocumentType")}</h2>
    <form id="catalog-form">
      <div class="field"><label for="catalog-kind">${t(s.lang, "catalogKind")}</label><select id="catalog-kind" name="kind" required>${["attestation", "certificat", "autre"].map(kind => `<option value="${kind}" ${draft.kind === kind ? "selected" : ""}>${t(s.lang, kind)}</option>`).join("")}</select></div>
      <div class="form-grid">${[["nameFr", "catalogNameFr"], ["nameEn", "catalogNameEn"], ["nameAr", "catalogNameAr"]].map(([name, label]) => `<div class="field"><label for="catalog-${name}">${t(s.lang, label)}</label><input id="catalog-${name}" name="${name}" value="${h(draft[name])}" minlength="3" maxlength="120" required></div>`).join("")}</div>
      ${s.catalogError ? `<p class="form-error" role="alert">${t(s.lang, s.catalogError)}</p>` : ""}
      <div class="button-row"><button class="button button--primary" type="submit" ${s.catalogBusy ? "disabled" : ""}>${t(s.lang, "addDocumentType")}</button>${button(t(s.lang, "cancel"), "cancel-catalog-form", "secondary")}</div>
    </form></section></div>` : "";
  const selected = s.documentCatalog.find(type => type.id === s.catalogConfirmTypeId);
  const name = s.catalogConfirmAction === "create" ? draft.nameFr : selected?.names[s.lang] || selected?.names.fr;
  const confirmation = s.catalogConfirmAction && name ? `<div class="modal-backdrop"><section class="confirm-dialog ${s.catalogConfirmAction === "retire" ? "confirm-dialog--danger" : ""}" role="dialog" aria-modal="true" aria-labelledby="catalog-confirm-title" aria-describedby="catalog-confirm-description">
    ${dialogCloseButton(s, "cancel-catalog-confirm", s.catalogBusy)}
    <h2 id="catalog-confirm-title">${t(s.lang, s.catalogConfirmAction === "create" ? "confirmCatalogCreate" : "confirmCatalogDelete")}</h2>
    <p id="catalog-confirm-description">${t(s.lang, s.catalogConfirmAction === "create" ? "confirmCatalogCreateText" : "confirmCatalogDeleteText").replace("{name}", h(name))}</p>
    <div class="button-row button-row--end">${button(t(s.lang, "cancel"), "cancel-catalog-confirm", "secondary", s.catalogBusy ? "disabled" : "")}${button(t(s.lang, s.catalogConfirmAction === "create" ? "confirmCatalogCreate" : "confirmCatalogDelete"), "confirm-catalog-action", s.catalogConfirmAction === "create" ? "primary" : "danger", s.catalogBusy ? "disabled" : "")}</div>
  </section></div>` : "";
  return heading + `<div class="layout-stack">${s.catalogError === "catalogUnavailable" ? `<p class="form-error" role="alert">${t(s.lang, "catalogUnavailable")}</p>` : ""}${list}</div>${form}${confirmation}`;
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
  if (r.rejectionReason) fields.push([t(s.lang, "reason"), h(r.rejectionReason)]);
  const confirmation = s.registrationConfirmAction === "approve" ? `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="account-confirm-title">
    ${dialogCloseButton(s, "cancel-account-review", s.registrationBusy)}
    <h2 id="account-confirm-title">${t(s.lang, "confirmApproveAccount")}</h2>
    <div class="field"><label for="account-role">${t(s.lang, "chooseRole")} <span class="required-mark">*</span></label><select id="account-role" required><option value="">${t(s.lang, "chooseRole")}</option>${assignableRoles.map(role => `<option value="${role}" ${s.selectedApprovalRoleId === role ? "selected" : ""}>${t(s.lang, role)}</option>`).join("")}</select></div>
    ${s.registrationRoleError ? `<p class="form-error" role="alert">${t(s.lang, "roleRequired")}</p>` : ""}
    <label class="choice-option"><input type="checkbox" id="identity-verified"><span><strong>${t(s.lang, "verifiedIdentity")}</strong></span></label>
    ${s.registrationVerificationError ? `<p class="form-error" role="alert">${t(s.lang, "verificationRequired")}</p>` : ""}
    <div class="button-row">${button(t(s.lang, "confirmApproveAccount"), "confirm-approve-account", "success", s.registrationBusy ? "disabled" : "")}${button(t(s.lang, "cancel"), "cancel-account-review", "secondary", s.registrationBusy ? "disabled" : "")}</div>
  </section></div>` : s.registrationConfirmAction === "reject" ? `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--danger" role="dialog" aria-modal="true" aria-labelledby="account-confirm-title">${dialogCloseButton(s, "cancel-account-review", s.registrationBusy)}<h2 id="account-confirm-title">${t(s.lang, "confirmRejectAccount")}</h2><p>${h(r.firstName)} ${h(r.lastName)}</p><form id="account-reject-form" novalidate><div class="field"><label for="account-rejection-reason">${t(s.lang, "reason")} <span class="required-mark">*</span></label><textarea id="account-rejection-reason" name="reason" minlength="5" maxlength="500" rows="4" required>${h(s.registrationRejectReason)}</textarea></div>${s.registrationRejectReasonError ? `<p class="form-error" role="alert">${t(s.lang, "accountRejectReasonRequired")}</p>` : ""}<div class="button-row"><button type="submit" class="button button--danger" ${s.registrationBusy ? "disabled" : ""}>${t(s.lang, "confirmRejectAccount")}</button>${button(t(s.lang, "cancel"), "cancel-account-review", "secondary", s.registrationBusy ? "disabled" : "")}</div></form></section></div>` : "";
  return `<div class="breadcrumbs"><button type="button" data-action="account-requests">${t(s.lang, "accountRequests")}</button><span>›</span>${h(r.requestId)}</div>` +
    pageHeading(t(s.lang, "accountRequestDetails")) +
    card(`<p class="section-note">${t(s.lang, "accountRequestsIntro")}</p>${detailGrid(fields)}
      ${r.status === "pending" ? `<div class="button-row">${button(t(s.lang, "approveAccount"), "show-approve-account", "success")}${button(t(s.lang, "rejectAccount"), "show-reject-account", "danger")}</div>` : ""}
      ${s.registrationError ? `<p class="form-error module-content" role="alert">${t(s.lang, s.registrationError)}</p>` : ""}`) + confirmation;
}
