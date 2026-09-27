async function authRequest(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options
  });
  let body = null;
  if (response.headers.get("content-type")?.includes("application/json")) {
    body = await response.json();
  }
  return { status: response.status, ok: response.ok, body };
}

export function getSession() {
  return authRequest("/api/auth/session");
}

export function login(username, password, csrfToken) {
  return authRequest("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ username, password })
  });
}

export function logout(csrfToken) {
  return authRequest("/api/auth/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken }
  });
}

export function submitRegistration(details, csrfToken) {
  return authRequest("/api/registration-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(details)
  });
}

export function getRegistrationRequests() {
  return authRequest("/api/admin/registration-requests");
}

export function reviewRegistration(requestId, decision, csrfToken) {
  if (!["approve", "reject"].includes(decision)) throw new Error("Invalid review action");
  return authRequest(`/api/admin/registration-requests/${encodeURIComponent(requestId)}/${decision}`, {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken, ...(decision === "approve" ? { "Content-Type": "application/json" } : {}) },
    ...(decision === "approve" ? { body: JSON.stringify({ verifiedAgainstHrRecord: true }) } : {})
  });
}
