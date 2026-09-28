import { apiRequest } from "../../api/request.js";

export const getAccess = () => apiRequest("/api/admin/access");
export const getUsers = () => apiRequest("/api/admin/users");
export const createRole = (role, csrfToken) => apiRequest("/api/admin/roles", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
  body: JSON.stringify(role)
});
