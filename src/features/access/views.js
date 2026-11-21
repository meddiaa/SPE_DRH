import { t, matchesSearch } from "../../shared/i18n.js";
import { hasPermission, workspaceRoles } from "../../app/access.js";
import { h, button, listCard, pageHeading, requestPagination } from "../../ui/components.js";
import { managementLabel } from "../admin/management-labels.js";

export function userResults(state) {
  const { lang } = state;
  const users = state.accessUsers.filter(user => state.accessUserPage ||
    (state.userRole === "all" || user.roleId === state.userRole) &&
    matchesSearch(state.userSearch, user.displayName, user.username));
  if (!users.length) {
    const filtered = state.userSearch?.trim() || state.userRole !== "all";
    return `<div class="empty-state" role="status">${t(lang, filtered ? "noMatchingUsers" : "noUsers")}</div>`;
  }
  const columns = ["name", "username", "role"].map(key => t(lang, key));
  return `<p class="filter-count" role="status">${t(lang, "resultCount").replace("{count}", state.accessUserPage?.total ?? users.length)}</p>
    <div class="table-wrap"><table class="user-accounts-table"><thead><tr>${columns.map(title => `<th scope="col">${title}</th>`).join("")}</tr></thead>
    <tbody>${users.map(user => {
      const knownRole = workspaceRoles.includes(user.roleId);
      const role = knownRole ? t(lang, user.roleId) : user.roleName || user.roleId;
      return `<tr><td data-label="${columns[0]}"><strong><bdi>${h(user.displayName)}</bdi></strong></td>
        <td data-label="${columns[1]}"><bdi dir="ltr">${h(user.username)}</bdi></td>
        <td data-label="${columns[2]}"><span class="status-pill account-role-badge${knownRole ? ` account-role-badge--${user.roleId}` : ""}"><bdi>${h(role)}</bdi></span></td></tr>`;
    }).join("")}</tbody></table></div>`;
}

export function usersPage(state) {
  const create = !state.presentationMode && hasPermission(state, "users.manage")
    ? button(managementLabel(state.lang, "createAccount"), "create-user-account") : "";
  const heading = pageHeading(t(state.lang, "users"), t(state.lang, "usersIntro"), create ? `<div class="button-row">${create}</div>` : "");
  const feedback = state.accessLoading ? `<p role="status">${t(state.lang, "loadingUsers")}</p>` :
    state.accessError ? `<p class="form-error" role="alert">${t(state.lang, state.accessError)}</p>` : userResults(state);
  const content = `<div class="filters"><div class="field field--search"><label for="user-search">${t(state.lang, "search")}</label><input class="filter-input" id="user-search" type="search" value="${h(state.userSearch)}" placeholder="${t(state.lang, "userSearchHint")}"></div><div class="field"><label for="user-role">${t(state.lang, "role")}</label><select id="user-role" class="filter-input">${["all", ...workspaceRoles].map(role => `<option value="${role}" ${state.userRole === role ? "selected" : ""}>${t(state.lang, role === "all" ? "allRoles" : role)}</option>`).join("")}</select></div></div><div id="user-results">${feedback}${requestPagination(state, "user")}</div>`;
  const refresh = button(t(state.lang, state.accessError ? "reload" : "refreshUsers"), "reload-users", "secondary");
  return heading + listCard(t(state.lang, "userAccounts"), refresh, content);
}
