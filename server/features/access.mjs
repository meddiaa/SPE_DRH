import { randomUUID } from "node:crypto";
import { hasSameOrigin, readJsonBody, sendJson } from "../lib/http.mjs";
import { safeTokenMatch } from "../lib/crypto.mjs";

const CATALOG = Object.freeze([
  { code: "requests.create", workspace: "employee" },
  { code: "requests.view_own", workspace: "employee" },
  { code: "documents.view_own", workspace: "employee" },
  { code: "requests.view", workspace: "hr" },
  { code: "requests.process", workspace: "hr" },
  { code: "documents.issue", workspace: "hr" },
  { code: "employees.view", workspace: "hr" },
  { code: "employees.manage", workspace: "hr" },
  { code: "history.view", workspace: "hr" },
  { code: "accounts.review", workspace: "admin" },
  { code: "roles.manage", workspace: "admin" },
  { code: "users.view", workspace: "admin" },
  { code: "audit.view", workspace: "admin" }
]);

const DEFAULT_ROLES = [
  { id: "employee", name: "Employé", workspace: "employee" },
  { id: "hr", name: "Agent RH", workspace: "hr" },
  { id: "admin", name: "Administrateur", workspace: "admin" }
].map(role => ({ ...role, builtIn: true, permissions: CATALOG.filter(item => item.workspace === role.workspace).map(item => item.code) }));

const validName = name => typeof name === "string" && name === name.trim() && name.length >= 2 &&
  name.length <= 80 && !/[\u0000-\u001f\u007f<>]/u.test(name);

export function createAccessStore() {
  const roles = new Map(DEFAULT_ROLES.map(role => [role.id, role]));
  return {
    getRole: id => roles.get(id) || null,
    list: () => ({ roles: [...roles.values()].map(role => ({ ...role, permissions: [...role.permissions] })), permissions: CATALOG.map(item => ({ ...item })) }),
    create({ name, workspace, permissions }) {
      if (!validName(name) || !["employee", "hr", "admin"].includes(workspace) ||
          !Array.isArray(permissions) || permissions.length < 1 || permissions.length > CATALOG.length ||
          new Set(permissions).size !== permissions.length ||
          permissions.some(code => typeof code !== "string" || !CATALOG.some(item => item.code === code && item.workspace === workspace))) {
        return { error: 400 };
      }
      if ([...roles.values()].some(role => role.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return { error: 409 };
      if (roles.size >= 100) return { error: 503 };
      const role = { id: `role-${randomUUID()}`, name, workspace, builtIn: false, permissions: [...permissions] };
      roles.set(role.id, role);
      return { role: { ...role, permissions: [...role.permissions] } };
    }
  };
}

export function createAccessHandler(auth, access) {
  return async (request, response, pathname) => {
    const isList = pathname === "/api/admin/access";
    const isCreate = pathname === "/api/admin/roles";
    const isUsers = pathname === "/api/admin/users";
    if (!isList && !isCreate && !isUsers) return false;
    const expectedMethod = isList || isUsers ? "GET" : "POST";
    if (request.method !== expectedMethod) {
      sendJson(response, 405, { error: "Method not allowed" }, { Allow: expectedMethod });
      return true;
    }
    const current = auth.getSession(request);
    if (!current) {
      sendJson(response, 401, { error: "Authentication required" });
      return true;
    }
    const allowed = isList ? auth.hasPermission(current, "accounts.review") || auth.hasPermission(current, "roles.manage") || auth.hasPermission(current, "users.view") :
      isUsers ? auth.hasPermission(current, "users.view") : auth.hasPermission(current, "roles.manage");
    if (!allowed) {
      sendJson(response, 403, { error: "Forbidden" });
      return true;
    }
    if (isList) {
      sendJson(response, 200, access.list());
      return true;
    }
    if (isUsers) {
      sendJson(response, 200, { users: auth.listUsers() });
      return true;
    }
    if (!hasSameOrigin(request) || !safeTokenMatch(current.session.csrfToken, request.headers["x-csrf-token"])) {
      sendJson(response, 403, { error: "Request verification failed" });
      return true;
    }
    const parsed = await readJsonBody(request);
    if (parsed.error) {
      sendJson(response, parsed.error, { error: "Invalid JSON body" });
      return true;
    }
    if (Object.keys(parsed.value).some(key => !["name", "workspace", "permissions"].includes(key))) {
      sendJson(response, 400, { error: "Invalid role" });
      return true;
    }
    const result = access.create(parsed.value);
    if (result.error) {
      sendJson(response, result.error, { error: result.error === 409 ? "Role name already exists" : "Invalid role" });
      return true;
    }
    auth.logAuthEvent("role_created", request, { actorId: current.session.user.id, roleId: result.role.id, workspace: result.role.workspace });
    sendJson(response, 201, result);
    return true;
  };
}
