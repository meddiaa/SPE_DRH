import { apiRequest } from "../../api/request.js";

export function getSession() {
  return apiRequest("/api/auth/session");
}

export function login(username, password, csrfToken) {
  return apiRequest("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ username, password })
  });
}

export function logout(csrfToken) {
  return apiRequest("/api/auth/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken }
  });
}
