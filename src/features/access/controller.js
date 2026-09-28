import { hasPermission } from "../../app/access.js";
import { getUsers } from "./api.js";

export function createAccessController({ state, draw }) {
  async function loadUsers() {
    if (!state.signedIn || state.role !== "admin" || !hasPermission(state, "users.view")) return;
    const epoch = state.authEpoch;
    state.accessLoading = true;
    state.accessError = "";
    draw();
    try {
      const result = await getUsers();
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !Array.isArray(result.body?.users)) throw new Error("users unavailable");
      state.accessUsers = result.body.users;
    } catch {
      if (state.authEpoch === epoch) state.accessError = "accessUnavailable";
    } finally {
      if (state.authEpoch === epoch) { state.accessLoading = false; draw(); }
    }
  }

  return { loadUsers };
}
