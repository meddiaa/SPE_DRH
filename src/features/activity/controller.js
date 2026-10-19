import { apiRequest } from "../../api/request.js";

export function createActivityController({ state, draw, request = apiRequest }) {
  let version = 0;
  state.activityFilters ||= { q: "", action: "", from: "", to: "", status: "" };

  const canLoad = () => state.signedIn && state.page === "history" && !state.presentationMode &&
    ((state.role === "admin" && state.user?.permissions?.includes("audit.view")) ||
      (state.role === "hr" && state.user?.permissions?.includes("history.view")));

  function reset() {
    version += 1;
    state.activity = [];
    state.activityPage = 1;
    state.activityPageCount = 0;
    state.activityTotal = 0;
    state.activityLoading = false;
    state.activityError = "";
    state.activityFilters = { q: "", action: "", from: "", to: "", status: "" };
  }

  function setFilters(filters = {}) {
    state.activityFilters = {
      q: String(filters.q || "").trim().slice(0, 100),
      action: String(filters.action || ""), from: String(filters.from || ""),
      to: String(filters.to || ""), status: String(filters.status || "")
    };
  }

  async function load(page = state.activityPage || 1) {
    if (!canLoad()) return;
    const pageNumber = Number(page);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) return;
    const current = ++version;
    const epoch = state.authEpoch;
    state.activityLoading = true;
    state.activityError = "";
    draw();
    try {
      const query = new URLSearchParams({ page: String(pageNumber) });
      if (state.role === "admin") for (const [key, value] of Object.entries(state.activityFilters)) if (value) query.set(key, value);
      const result = await request(`/api/activity?${query}`);
      if (current !== version || epoch !== state.authEpoch || !canLoad()) return;
      const body = result.body;
      if (!result.ok || !Array.isArray(body?.activity) || !Number.isSafeInteger(body.page) ||
          !Number.isSafeInteger(body.pageCount) || !Number.isSafeInteger(body.total) ||
          body.activity.some(item => !item || typeof item.action !== "string" || typeof item.entityType !== "string" ||
            (item.entityId !== null && typeof item.entityId !== "string") ||
            typeof item.timestamp !== "string" || typeof item.actor !== "string" ||
            (item.actorId !== null && typeof item.actorId !== "string") ||
            (item.actorUsername !== undefined && typeof item.actorUsername !== "string") ||
            !["SUCCESS", "FAILED"].includes(item.outcome))) {
        throw new Error("activity unavailable");
      }
      state.activity = body.activity.map(({ action, entityType, entityId, timestamp, actor, actorId, actorUsername, outcome }) => ({
        action, entityType, entityId, timestamp, actor, actorId, ...(actorUsername ? { actorUsername } : {}), outcome
      }));
      state.activityPage = body.page;
      state.activityPageCount = body.pageCount;
      state.activityTotal = body.total;
    } catch {
      if (current === version && epoch === state.authEpoch && canLoad()) state.activityError = "activityUnavailable";
    } finally {
      if (current === version && epoch === state.authEpoch && canLoad()) {
        state.activityLoading = false;
        draw();
      }
    }
  }

  return { load, reset, setFilters };
}
