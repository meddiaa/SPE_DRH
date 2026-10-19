import { hasPermission } from "../../app/access.js";
import { getUsers } from "./api.js";

export function createAccessController({ state, draw }) {
  let loadVersion = 0;
  async function loadUsers(page = 1) {
    if (!state.signedIn || state.role !== "admin" || !hasPermission(state, "users.view")) return;
    const epoch = state.authEpoch;
    const version = ++loadVersion;
    state.accessLoading = true;
    state.accessError = "";
    draw();
    try {
      const result = await getUsers({ page, q: state.page === "users" ? state.userSearch : "", role: state.page === "users" ? state.userRole : "all" });
      if (state.authEpoch !== epoch || version !== loadVersion) return;
      if (!result.ok || !Array.isArray(result.body?.users)) throw new Error("users unavailable");
      state.accessUsers = result.body.users;
      state.accessUserPage = Number.isSafeInteger(result.body.total) && Number.isSafeInteger(result.body.pageCount) ? {
        page: result.body.page, pageCount: result.body.pageCount, total: result.body.total, totalAccounts: result.body.totalAccounts
      } : null;
    } catch {
      if (state.authEpoch === epoch && version === loadVersion) state.accessError = "accessUnavailable";
    } finally {
      if (state.authEpoch === epoch && version === loadVersion) { state.accessLoading = false; draw(); }
    }
  }

  return { loadUsers };
}
