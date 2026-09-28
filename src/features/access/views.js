import { t } from "../../shared/i18n.js";
import { hasPermission } from "../../app/access.js";
import { h, button, card, pageHeading } from "../../ui/components.js";

const roleLabel = (state, role) => role.builtIn ? t(state.lang, role.id) : h(role.name);
const permissionLabel = (state, code) => t(state.lang, `permission.${code}`);

export function accessDashboard(state) {
  const heading = pageHeading(t(state.lang, "accessManagement"), t(state.lang, "accessIntro"), button(t(state.lang, "reload"), "reload-access", "secondary"));
  if (state.accessLoading && !state.accessRoles.length) return heading + card(`<p role="status">${t(state.lang, "checkingSession")}</p>`);
  const error = state.accessError ? `<p class="form-error" role="alert">${t(state.lang, state.accessError)}</p>` : "";
  const requests = hasPermission(state, "accounts.review") ? card(`<div class="card-heading"><div><h2>${t(state.lang, "accountRequests")}</h2><p>${t(state.lang, "accountRequestsIntro")}</p></div></div>${button(t(state.lang, "accountRequests"), "account-requests", "secondary")}`) : "";
  const creation = hasPermission(state, "roles.manage") ? card(`<h2 class="section-title">${t(state.lang, "createRole")}</h2>
    <form id="role-form">
      <div class="form-grid">
        <div class="field"><label for="role-name">${t(state.lang, "roleName")}</label><input id="role-name" name="roleName" maxlength="80" value="${h(state.roleDraftName)}" required></div>
        <div class="field"><label for="role-workspace">${t(state.lang, "workspace")}</label><select id="role-workspace" name="workspace">${["employee", "hr", "admin"].map(key => `<option value="${key}" ${state.roleWorkspace === key ? "selected" : ""}>${t(state.lang, key)}</option>`).join("")}</select></div>
      </div>
      <fieldset class="permission-options"><legend>${t(state.lang, "permissions")}</legend>
        ${state.permissionCatalog.filter(item => item.workspace === state.roleWorkspace).map(item => `<label class="choice-option"><input type="checkbox" name="permission" value="${h(item.code)}" ${state.roleDraftPermissions.includes(item.code) ? "checked" : ""}><span><strong>${permissionLabel(state, item.code)}</strong></span></label>`).join("")}
      </fieldset>
      <p class="help-text">${t(state.lang, "previewPermissionNotice")}</p>
      <div class="button-row"><button class="button button--primary" type="submit" ${state.accessBusy ? "disabled" : ""}>${t(state.lang, "createRole")}</button></div>
    </form>`) : "";
  const roles = card(`<h2 class="section-title">${t(state.lang, "rolesAndPermissions")}</h2><div class="permission-list">${state.accessRoles.map(role => `<div class="permission-row"><strong>${roleLabel(state, role)}</strong><span>${t(state.lang, role.workspace)} · ${role.permissions.map(code => permissionLabel(state, code)).join(", ")}</span></div>`).join("")}</div>`);
  const users = hasPermission(state, "users.view") ? card(`<h2 class="section-title">${t(state.lang, "users")}</h2><div class="table-wrap"><table><thead><tr>${["name", "username", "role"].map(key => `<th scope="col">${t(state.lang, key)}</th>`).join("")}</tr></thead><tbody>${state.accessUsers.map(user => `<tr><td data-label="${t(state.lang, "name")}">${h(user.displayName)}</td><td data-label="${t(state.lang, "username")}">${h(user.username)}</td><td data-label="${t(state.lang, "role")}">${roleLabel(state, state.accessRoles.find(role => role.id === user.roleId) || { name: user.roleName, builtIn: false })}</td></tr>`).join("")}</tbody></table></div>`) : "";
  return heading + `<div class="layout-stack">${error}${requests}${creation}${roles}${users}</div>`;
}
