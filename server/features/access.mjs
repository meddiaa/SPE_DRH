import { sendJson } from "../lib/http.mjs";

// Fixed access policy for the three workspaces in this prototype.
const ROLE_PERMISSIONS = new Map([
  ["employee", ["requests.create", "requests.view_own", "documents.view_own"]],
  ["hr", ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "payroll.view", "history.view"]],
  ["admin", ["accounts.review", "users.view", "audit.view", "catalog.manage", "leave_types.manage"]]
]);

const ROLE_NAMES = new Map([
  ["employee", "Employé"],
  ["hr", "Agent RH"],
  ["admin", "Administrateur"]
]);

export function createAccessStore() {
  const roles = new Map([...ROLE_PERMISSIONS].map(([id, permissions]) => [id, Object.freeze({
    id, name: ROLE_NAMES.get(id), workspace: id, builtIn: true,
    permissions: Object.freeze([...permissions])
  })]));
  return { getRole: id => roles.get(id) || null };
}

export function createAccessHandler(auth) {
  return async (request, response, pathname) => {
    if (pathname !== "/api/admin/users") return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: "GET" });
      return true;
    }
    const current = await auth.getSession(request);
    if (!current) {
      sendJson(response, 401, { error: "Authentication required" });
      return true;
    }
    if (current.session.user.role !== "admin" || !auth.hasPermission(current, "users.view")) {
      sendJson(response, 403, { error: "Forbidden" });
      return true;
    }
    sendJson(response, 200, { users: await auth.listUsers({ userId: current.session.userId,
      ip: request.socket.remoteAddress || null, entityType: "USER_LIST" }) });
    return true;
  };
}
