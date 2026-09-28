import { t } from "../../shared/i18n.js";
import { assignableRoles, hasPermission } from "../../app/access.js";
import { h, button, card, pageHeading } from "../../ui/components.js";

export function accessDashboard(state) {
  const heading = pageHeading(t(state.lang, "access"), t(state.lang, "accessIntro"),
    hasPermission(state, "users.view") ? button(t(state.lang, "reload"), "reload-access", "secondary") : "");
  const error = state.accessError ? `<p class="form-error" role="alert">${t(state.lang, state.accessError)}</p>` : "";
  const requests = hasPermission(state, "accounts.review") ? card(`<div class="card-heading"><div><h2>${t(state.lang, "accountRequests")}</h2><p>${t(state.lang, "accountRequestsIntro")}</p></div></div>${button(t(state.lang, "accountRequests"), "account-requests", "secondary")}`) : "";
  let users = "";
  if (hasPermission(state, "users.view")) {
    const content = state.accessLoading ? `<p role="status">${t(state.lang, "checkingSession")}</p>` :
      `<div class="table-wrap"><table><thead><tr>${["name", "username", "role"].map(key => `<th scope="col">${t(state.lang, key)}</th>`).join("")}</tr></thead><tbody>${state.accessUsers.map(user => `<tr><td data-label="${t(state.lang, "name")}">${h(user.displayName)}</td><td data-label="${t(state.lang, "username")}">${h(user.username)}</td><td data-label="${t(state.lang, "role")}">${assignableRoles.includes(user.roleId) ? t(state.lang, user.roleId) : h(user.roleName || user.roleId)}</td></tr>`).join("")}</tbody></table></div>`;
    users = card(`<h2 class="section-title">${t(state.lang, "users")}</h2>${content}`);
  }
  return heading + `<div class="layout-stack">${error}${requests}${users}</div>`;
}
