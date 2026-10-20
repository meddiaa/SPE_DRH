import { t, matchesSearch } from "../../shared/i18n.js";
import { workspaceRoles } from "../../app/access.js";
import { h, button, card, pageHeading, requestPagination } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";
import { managementLabel } from "../admin/management-labels.js";

export function userResults(state) {
  if (!state.accessUsers.length) return `<div class="empty-state" role="status">${t(state.lang, "noUsers")}</div>`;
  const users = state.accessUsers.filter(user => state.accessUserPage ||
    (state.userRole === "all" || user.roleId === state.userRole) &&
    matchesSearch(state.userSearch, user.displayName, user.username));
  if (!users.length) return `<div class="empty-state" role="status">${t(state.lang, "noMatchingUsers")}</div>`;
  return `<p class="filter-count" role="status">${t(state.lang, "resultCount").replace("{count}", state.accessUserPage?.total ?? users.length)}</p><div class="table-wrap"><table><thead><tr>${["name", "username", "role"].map(key => `<th scope="col">${t(state.lang, key)}</th>`).join("")}</tr></thead><tbody>${users.map(user => `<tr><td data-label="${t(state.lang, "name")}">${h(user.displayName)}</td><td data-label="${t(state.lang, "username")}">${h(user.username)}</td><td data-label="${t(state.lang, "role")}">${workspaceRoles.includes(user.roleId) ? t(state.lang, user.roleId) : h(user.roleName || user.roleId)}</td></tr>`).join("")}</tbody></table></div>`;
}

export function usersPage(state) {
  const actions = `${!state.presentationMode && hasPermission(state, "users.manage") ? button(managementLabel(state.lang, "createAccount"), "create-user-account", "success") : ""}${button(t(state.lang, "reload"), "reload-users", "secondary")}`;
  const heading = pageHeading(t(state.lang, "users"), t(state.lang, "usersIntro"), `<div class="button-row">${actions}</div>`);
  const feedback = state.accessLoading ? `<p role="status">${t(state.lang, "checkingSession")}</p>` :
    state.accessError ? `<p class="form-error" role="alert">${t(state.lang, state.accessError)}</p>` : userResults(state);
  const content = `<div class="filters"><div class="field field--search"><label for="user-search">${t(state.lang, "search")}</label><input class="filter-input" id="user-search" type="search" value="${h(state.userSearch)}" placeholder="${t(state.lang, "userSearchHint")}"></div><div class="field"><label for="user-role">${t(state.lang, "role")}</label><select id="user-role" class="filter-input">${["all", ...workspaceRoles].map(role => `<option value="${role}" ${state.userRole === role ? "selected" : ""}>${t(state.lang, role === "all" ? "allRoles" : role)}</option>`).join("")}</select></div></div><div id="user-results">${feedback}${requestPagination(state, "user")}</div>`;
  return heading + card(content);
}
