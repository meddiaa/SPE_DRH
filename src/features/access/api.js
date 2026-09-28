import { apiRequest } from "../../api/request.js";

export const getUsers = () => apiRequest("/api/admin/users");
