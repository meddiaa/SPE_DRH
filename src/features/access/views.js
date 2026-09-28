import { t } from "../../shared/i18n.js";
import { matchesSearch } from "../../shared/search.js";
import { assignableRoles } from "../../app/access.js";
import { h, button, card, pageHeading } from "../../ui/components.js";

export function userResults(state) {
  if (!state.accessUsers.length) return `<div class="empty-state" role="status">${t(state.lang, "noUsers")}</div>`;
  const users = state.accessUsers.filter(user =>
    (state.userRole === "all" || user.roleId === state.userRole) &&
    matchesSearch(state.userSearch, user.displayName, user.username));
  if (!users.length) return `<div class="empty-state" role="status">${t(state.lang, "noMatchingUsers")}</div>`;
  return `<p class="filter-count" role="status">${t(state.lang, "resultCount").replace("{count}", users.length)}</p><div class="table-wrap"><table><thead><tr>${["name", "username", "role"].map(key => `<th scope="col">${t(state.lang, key)}</th>`).join("")}</tr></thead><tbody>${users.map(user => `<tr><td data-label="${t(state.lang, "name")}">${h(user.displayName)}</td><td data-label="${t(state.lang, "username")}">${h(user.username)}</td><td data-label="${t(state.lang, "role")}">${assignableRoles.includes(user.roleId) ? t(state.lang, user.roleId) : h(user.roleName || user.roleId)}</td></tr>`).join("")}</tbody></table></div>`;
}

export function usersPage(state) {
  const heading = pageHeading(t(state.lang, "users"), t(state.lang, "usersIntro"), button(t(state.lang, "reload"), "reload-users", "secondary"));
  const content = state.accessLoading ? `<p role="status">${t(state.lang, "checkingSession")}</p>` :
    state.accessError ? `<p class="form-error" role="alert">${t(state.lang, state.accessError)}</p>` :
    `<div class="filters"><div class="field field--search"><label for="user-search">${t(state.lang, "search")}</label><input class="filter-input" id="user-search" type="search" value="${h(state.userSearch)}" placeholder="${t(state.lang, "userSearchHint")}"></div><div class="field"><label for="user-role">${t(state.lang, "role")}</label><select id="user-role" class="filter-input">${["all", ...assignableRoles].map(role => `<option value="${role}" ${state.userRole === role ? "selected" : ""}>${t(state.lang, role === "all" ? "allRoles" : role)}</option>`).join("")}</select></div></div><div id="user-results">${userResults(state)}</div>`;
  return heading + card(content);
}
