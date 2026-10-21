import { safeTokenMatch } from "./crypto.mjs";

// Revalidate the request's authority on the connection that commits its effects.
export function mutationAuthorizer(auth, request, current, permissions) {
  const { userId, employeeId, csrfToken, user } = current.session;
  const role = user.role;
  const key = current.key;
  const required = Array.isArray(permissions) ? permissions : [permissions];
  return async db => {
    const fresh = await auth.getSession(request, db, { lock: true });
    return Boolean(fresh && fresh.key === key && fresh.session.userId === userId && fresh.session.employeeId === employeeId &&
      fresh.session.user.role === role && safeTokenMatch(csrfToken, fresh.session.csrfToken) &&
      safeTokenMatch(fresh.session.csrfToken, request.headers["x-csrf-token"]) &&
      required.every(permission => auth.hasPermission(fresh, permission)));
  };
}
