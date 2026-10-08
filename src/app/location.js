import { rolePages } from "./state.js";
import { canPage } from "./access.js";

// URLs remember a section name only, never personal records, form values or tokens.
function refreshPage(state, page) {
  if (!state.signedIn || !Object.hasOwn(rolePages, state.role) || !rolePages[state.role].has(page) || !canPage(state, page)) return "dashboard";
  if (page === "detail") return state.role === "employee" ? "myRequests" : "requests";
  if (page === "leaveDetail") return state.role === "employee" ? "myLeaves" : "leave";
  if (page === "accountRequestDetail") return "accountRequests";
  return page;
}

export function restorePageLocation(state, hash = "", presentation = false) {
  if (typeof hash !== "string" || hash.length > 100) return "dashboard";
  const parts = hash.replace(/^#/u, "").split("/");
  if (presentation) {
    if (parts[0] !== state.role || parts.length > 2) return "dashboard";
    return refreshPage(state, parts[1] || "dashboard");
  }
  return parts.length === 1 ? refreshPage(state, parts[0] || "dashboard") : "dashboard";
}

export function pageLocation(state, presentation = false) {
  if (!state.signedIn || !Object.hasOwn(rolePages, state.role)) return "/";
  const page = refreshPage(state, state.page);
  const suffix = page === "dashboard" ? "" : `${presentation ? "/" : "#"}${page}`;
  return presentation ? `#${state.role}${suffix}` : `/${state.role}${suffix}`;
}

export function rememberPageLocation(state, presentation = false) {
  if (!state.signedIn || state.loading) return;
  const browser = globalThis.window;
  const location = browser?.location ?? globalThis.location;
  const history = browser?.history ?? globalThis.history;
  const current = presentation ? location?.hash : `${location?.pathname || ""}${location?.hash || ""}`;
  const next = pageLocation(state, presentation);
  if (current !== next) history?.replaceState(null, "", next);
}
