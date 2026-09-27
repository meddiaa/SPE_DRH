export async function apiRequest(path, options = {}) {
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
