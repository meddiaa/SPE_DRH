import { t, matchesSearch } from "../../shared/i18n.js";
import { h, button, dialogCloseButton, pageHeading, card, stat } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";
import { adminEditorActions, adminEditorDialog, adminNameFields, adminNameSummary, templateEditorFields, templateReview } from "./management-views.js";
import { managementLabel } from "./management-labels.js";

const statValue = (s, permission, loading, error, count) =>
  !hasPermission(s, permission) || error ? "—" : loading ? "…" : count;

export function adminDashboard(s) {
  const canViewUsers = hasPermission(s, "users.view");
  const canManageCatalog = hasPermission(s, "catalog.manage");
  const canManageLeaveTypes = hasPermission(s, "leave_types.manage");
  const userCount = statValue(s, "users.view", s.accessLoading, s.accessError,
    s.accessUserPage ? s.accessUserPage.totalAccounts : Array.isArray(s.accessUsers) ? s.accessUsers.length : 0);
  const documentTypeCount = statValue(s, "catalog.manage", s.catalogLoading, s.catalogError,
    (Array.isArray(s.documentCatalog) ? s.documentCatalog : []).filter(type => type.active !== false).length);
  const leaveTypeCount = statValue(s, "leave_types.manage", s.leaveLoading, s.leaveError,
    (Array.isArray(s.leaveTypes) ? s.leaveTypes : []).filter(type => type.active !== false).length);
  return pageHeading(t(s.lang, "dashboard")) +
    `<div class="stat-grid stat-grid--admin">${stat(userCount, t(s.lang, "userAccounts"), "green", canViewUsers ? "users" : "")}${stat(documentTypeCount, t(s.lang, "activeDocumentTypes"), "blue", canManageCatalog ? "document-catalog" : "")}${stat(leaveTypeCount, t(s.lang, "activeLeaveTypes"), "green", canManageLeaveTypes ? "leave-types" : "")}</div>`;
}

export function catalogResults(s) {
  if (!s.documentCatalog.length) return `<div class="empty-state" role="status">${t(s.lang, "noCatalogTypes")}</div>`;
  const items = s.documentCatalog.filter(type =>
    (s.catalogKindFilter === "all" || type.kind === s.catalogKindFilter) &&
    (s.catalogStatusFilter === "all" || (type.active === false ? "retired" : "active") === s.catalogStatusFilter) &&
    matchesSearch(s.catalogSearch, ...Object.values(type.names)));
  if (!items.length) return `<div class="empty-state" role="status">${t(s.lang, "noMatchingCatalogTypes")}</div>`;
  return `<p class="filter-count" role="status">${t(s.lang, "resultCount").replace("{count}", items.length)}</p>
    <div class="table-wrap"><table><thead><tr>${["documentType", "catalogKind", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${items.map(type => `<tr data-catalog-type-id="${h(type.id)}" tabindex="-1" class="catalog-row${s.catalogSelectedTypeId === type.id ? " catalog-row--selected" : ""}">
      <td data-label="${t(s.lang, "documentType")}">${h(type.names[s.lang] || type.names.fr)}</td>
      <td data-label="${t(s.lang, "catalogKind")}">${t(s.lang, type.kind)}</td>
      <td data-label="${t(s.lang, "status")}"><span class="status-pill ${type.active === false ? "status--cancelled" : "status--approved"}">${t(s.lang, type.active === false ? "catalogRetiredStatus" : "catalogActive")}</span></td>
      <td data-label="${t(s.lang, "action")}">${type.active === false ? "—" : `<div class="button-row">${!s.presentationMode ? button(managementLabel(s.lang, "template"), "edit-document-template", "secondary", `data-id="${h(type.id)}"`) : ""}<button type="button" class="text-button text-button--danger" data-action="delete-catalog-type" data-id="${h(type.id)}">${t(s.lang, "deleteDocumentType")}</button></div>`}</td>
    </tr>`).join("")}</tbody></table></div>`;
}

export function documentCatalog(s) {
  const heading = pageHeading(t(s.lang, "documentCatalog"), t(s.lang, "catalogIntro"),
    `<div class="button-row">${!s.presentationMode && hasPermission(s, "catalog.manage") ? button(managementLabel(s.lang, "letterhead"), "edit-shared-letterhead", "secondary") : ""}${button(t(s.lang, "addDocumentType"), "show-catalog-form", "primary", s.catalogLoading ? "disabled" : "")}</div>`);
  if (s.catalogLoading) return heading + card(`<p role="status">${t(s.lang, "checkingSession")}</p>`);
  const draft = s.catalogDraft;
  const filters = `<div class="filters"><div class="field field--search"><label for="catalog-search">${t(s.lang, "search")}</label><input class="filter-input" id="catalog-search" type="search" value="${h(s.catalogSearch)}" placeholder="${t(s.lang, "catalogSearchHint")}"></div>
    <div class="field"><label for="catalog-kind-filter">${t(s.lang, "catalogKind")}</label><select class="filter-input" id="catalog-kind-filter">${["all", "attestation", "certificat", "autre"].map(kind => `<option value="${kind}" ${s.catalogKindFilter === kind ? "selected" : ""}>${t(s.lang, kind === "all" ? "catalogAllKinds" : kind)}</option>`).join("")}</select></div>
    <div class="field"><label for="catalog-status">${t(s.lang, "status")}</label><select class="filter-input" id="catalog-status">${["active", "retired", "all"].map(status => `<option value="${status}" ${s.catalogStatusFilter === status ? "selected" : ""}>${t(s.lang, status === "all" ? "catalogAllStatuses" : status === "active" ? "catalogActive" : "catalogRetiredStatus")}</option>`).join("")}</select></div></div>`;
  const list = card(`<div class="card-heading"><h2>${t(s.lang, "documentCatalog")}</h2>${button(t(s.lang, "reload"), "reload-catalog", "secondary")}</div>${filters}<div id="catalog-results">${catalogResults(s)}</div>`);
  const { lang } = s;
  const disabled = s.catalogBusy ? "disabled" : "";
  const template = { language: draft.templateLanguage || lang, title: draft.templateTitle || "", body: draft.templateBody || "" };
  const form = s.catalogFormOpen && !s.catalogConfirmAction ? adminEditorDialog(s, {
    id: "catalog-form-title", title: t(lang, "addDocumentType"), close: "cancel-catalog-form", wide: true, busy: s.catalogBusy,
    content: `<form id="catalog-form">
      <div class="field"><label for="catalog-kind">${t(lang, "catalogKind")}</label><select id="catalog-kind" name="kind" required>${["attestation", "certificat", "autre"].map(kind => `<option value="${kind}" ${draft.kind === kind ? "selected" : ""}>${t(lang, kind)}</option>`).join("")}</select></div>
      ${adminNameFields(s, "catalog", draft)}
      ${templateEditorFields(s, template)}
      ${s.catalogError ? `<p class="form-error" role="alert">${t(lang, s.catalogError)}</p>` : ""}
      ${s.catalogError === "catalogDuplicate" && s.catalogDuplicateTypeId ? button(t(lang, "showExistingDocument"), "show-existing-catalog-type", "secondary") : ""}
      ${adminEditorActions(`<button class="button button--primary" type="submit" ${disabled}>${h(managementLabel(lang, "reviewAction"))}</button>`,
        button(t(lang, "cancel"), "cancel-catalog-form", "danger", disabled))}
    </form>`
  }) : "";
  const selected = s.documentCatalog.find(type => type.id === s.catalogConfirmTypeId);
  const name = selected?.names[lang] || selected?.names.fr;
  let confirmation = "";
  if (s.catalogConfirmAction === "create") {
    confirmation = adminEditorDialog(s, { id: "catalog-confirm-title", title: t(lang, "confirmCatalogCreate"),
      close: "cancel-catalog-confirm", wide: true, busy: s.catalogBusy,
      content: `${adminNameSummary(lang, draft)}
        <p>${t(lang, "catalogKind")} ? ${t(lang, draft.kind)}</p>
        ${templateReview(lang, template)}
        ${adminEditorActions(button(t(lang, "confirmCatalogCreate"), "confirm-catalog-action", "success", disabled),
          button(managementLabel(lang, "editDetails"), "cancel-catalog-confirm", "secondary", `data-action-style ${disabled}`))}` });
  } else if (s.catalogConfirmAction === "retire" && name) {
    confirmation = `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--danger" role="dialog" aria-modal="true" aria-labelledby="catalog-confirm-title" aria-describedby="catalog-confirm-description">
      ${dialogCloseButton(s, "cancel-catalog-confirm", s.catalogBusy)}
      <h2 id="catalog-confirm-title">${t(lang, "confirmCatalogDelete")}</h2>
      <p id="catalog-confirm-description">${t(lang, "confirmCatalogDeleteText").replace("{name}", h(name))}</p>
      <div class="button-row button-row--end">${button(t(lang, "cancel"), "cancel-catalog-confirm", "secondary", disabled)}${button(t(lang, "confirmCatalogDelete"), "confirm-catalog-action", "danger", disabled)}</div>
    </section></div>`;
  }
  return heading + `<div class="layout-stack">${s.catalogError === "catalogUnavailable" ? `<p class="form-error" role="alert">${t(s.lang, "catalogUnavailable")}</p>` : ""}${list}</div>${form}${confirmation}`;
}
