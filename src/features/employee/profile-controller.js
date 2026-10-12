import { apiRequest } from "../../api/request.js";

export function createEmployeeProfileController({ state, draw, request = apiRequest }) {
  let version = 0;

  const canLoad = () => state.signedIn && state.role === "employee" && !state.presentationMode;

  function reset() {
    version += 1;
    state.employeeProfile = null;
    state.employeeProfileLoading = false;
    state.employeeProfileError = "";
  }

  async function load() {
    if (!canLoad()) return;
    const current = ++version;
    const epoch = state.authEpoch;
    state.employeeProfileLoading = true;
    state.employeeProfileError = "";
    draw();
    try {
      const result = await request("/api/employee/profile");
      if (current !== version || epoch !== state.authEpoch || !canLoad()) return;
      const profile = result.body?.profile;
      if (!result.ok || !profile || typeof profile.name !== "string" ||
          typeof profile.number !== "string" || typeof profile.direction !== "string") {
        throw new Error("profile unavailable");
      }
      state.employeeProfile = { name: profile.name, number: profile.number, direction: profile.direction };
    } catch {
      if (current === version && epoch === state.authEpoch && canLoad()) state.employeeProfileError = "profileUnavailable";
    } finally {
      if (current === version && epoch === state.authEpoch && canLoad()) {
        state.employeeProfileLoading = false;
        draw();
      }
    }
  }

  return { load, reset };
}
