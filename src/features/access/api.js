import { apiRequest } from "../../api/request.js";

export const getUsers = ({ page = 1, q = "", role = "all" } = {}) => {
  const query = new URLSearchParams();
  if (page > 1) query.set("page", String(page));
  if (q.trim()) query.set("q", q.trim());
  if (role && role !== "all") query.set("role", role);
  return apiRequest(`/api/admin/users${query.size ? `?${query}` : ""}`);
};
