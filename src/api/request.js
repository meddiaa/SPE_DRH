import { state } from "../app/state.js";

export async function apiRequest(path, options = {}) {
  const epoch = state.authEpoch;
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options
  });
  let body = null;
  if (response.headers.get("content-type")?.includes("application/json")) {
    body = await response.json();
  }
  if (response.status === 401 && state.authEpoch === epoch && !path.startsWith("/api/auth/")) {
    // Clear private workspace state centrally when the server revokes/expires a
    // session. Controllers then discard stale responses using their auth epoch.
    globalThis.dispatchEvent?.(new Event("portal:session-expired"));
  }
  return { status: response.status, ok: response.ok, body };
}

export function requestListPath(kind, { page = 1, q = "", status = "", issued = false } = {}) {
  const query = new URLSearchParams();
  if (page > 1) query.set("page", String(page));
  if (q.trim()) query.set("q", q.trim());
  if (status && status !== "all") query.set("status", status);
  if (issued) query.set("issued", "1");
  return `/api/${kind}-requests${query.size ? `?${query}` : ""}`;
}

export function requestPageMetadata(body) {
  if (![body?.page, body?.pageSize, body?.pageCount, body?.total].every(Number.isSafeInteger) ||
      body.page < 1 || body.pageSize < 1 || body.pageSize > 100 || body.total < 0 || body.pageCount < 0) return null;
  return { page: body.page, pageSize: body.pageSize, pageCount: body.pageCount, total: body.total,
    summary: Object.fromEntries(Object.entries(body.summary || {}).filter(([key, count]) =>
      ["submitted", "in_progress", "approved", "issued", "rejected"].includes(key) && Number.isSafeInteger(count) && count >= 0)) };
}

export function updateRequestPageSummary(meta, before, after, kind = "document") {
  if (!meta || !after) return meta;
  const summary = { ...meta.summary };
  if (before?.status !== after.status) {
    if (before?.status) summary[before.status] = Math.max(0, (summary[before.status] || 0) - 1);
    summary[after.status] = (summary[after.status] || 0) + 1;
  }
  if (kind === "leave" && !!before?.documentAvailable !== !!after.documentAvailable) {
    summary.issued = Math.max(0, (summary.issued || 0) + (after.documentAvailable ? 1 : -1));
  }
  return { ...meta, summary };
}
