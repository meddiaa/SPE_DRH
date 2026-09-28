import { hasPermission } from "../../app/access.js";
import { createRole, getAccess, getUsers } from "./api.js";

export function createAccessController({ state, draw }) {
  async function loadAccess() {
    if (!state.signedIn || state.role !== "admin" ||
        !["accounts.review", "roles.manage", "users.view"].some(code => hasPermission(state, code))) return;
    const epoch = state.authEpoch;
    state.accessLoading = true;
    state.accessError = "";
    draw();
    try {
      const result = await getAccess();
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !Array.isArray(result.body?.roles) || !Array.isArray(result.body?.permissions)) throw new Error("access unavailable");
      state.accessRoles = result.body.roles;
      state.permissionCatalog = result.body.permissions;
      if (hasPermission(state, "users.view")) {
        const users = await getUsers();
        if (state.authEpoch !== epoch) return;
        if (!users.ok || !Array.isArray(users.body?.users)) throw new Error("users unavailable");
        state.accessUsers = users.body.users;
      }
    } catch {
      if (state.authEpoch === epoch) state.accessError = "accessUnavailable";
    } finally {
      if (state.authEpoch === epoch) { state.accessLoading = false; draw(); }
    }
  }

  async function submitRole(form) {
    if (!state.signedIn || !hasPermission(state, "roles.manage") || state.accessBusy) return;
    const name = form.elements.roleName.value.trim();
    const workspace = form.elements.workspace.value;
    const permissions = [...form.querySelectorAll('input[name="permission"]:checked')].map(input => input.value);
    if (!name || !permissions.length) { state.accessError = "roleInvalid"; draw(); return; }
    const epoch = state.authEpoch;
    state.accessBusy = true;
    state.accessError = "";
    try {
      const result = await createRole({ name, workspace, permissions }, state.csrfToken);
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !result.body?.role) {
        state.accessError = result.status === 409 ? "roleDuplicate" : "roleInvalid";
        draw();
        return;
      }
      state.accessRoles.push(result.body.role);
      state.roleDraftName = "";
      state.roleDraftPermissions = [];
      state.roleWorkspace = "employee";
      draw();
    } catch {
      if (state.authEpoch === epoch) { state.accessError = "accessUnavailable"; draw(); }
    } finally {
      state.accessBusy = false;
    }
  }

  return { loadAccess, submitRole };
}
