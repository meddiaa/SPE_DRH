import { state } from "../app/state.js";
import { publicError, safeRequestId } from "../shared/service-errors.js";

let failureHandler;
export function setRequestFailureHandler(handler) {
  failureHandler = typeof handler === "function" ? handler : null;
}

function failureDetails(status, response, epoch, options, code) {
  const retry = response?.headers.get("retry-after");
  const retryAfter = /^\d{1,5}$/u.test(retry || "") ? Number(retry) : null;
  return { ...publicError(status, { code, requestId: safeRequestId(response?.headers.get("x-request-id")) }),
    status, epoch, ...(retryAfter !== null ? { retryAfter } : {}),
    uncertain: !["GET", "HEAD"].includes((options.method || "GET").toUpperCase()) && (status === 0 || status >= 500) };
}

function reportFailure(failure) {
  if (state.authEpoch !== failure.epoch || ![0, 403, 404, 408, 429].includes(failure.status) && failure.status < 500) return;
  // Feedback must never interfere with a request or replace an active form.
  try { failureHandler?.(failure); } catch { /* The request result remains authoritative. */ }
}

async function fetchResponse(path, options, epoch, { readOnly = false, feedback = true } = {}) {
  let response;
  try {
    response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    const failure = failureDetails(0, null, epoch, options);
    if (readOnly) failure.uncertain = false;
    if (feedback) reportFailure(failure);
    throw Object.assign(new Error(failure.error), failure);
  }
  if (response.status === 401 && state.authEpoch === epoch && !path.startsWith("/api/auth/")) {
    // Clear private workspace state centrally when the server revokes/expires a
    // session. Controllers then discard stale responses using their auth epoch.
    globalThis.dispatchEvent?.(new Event("portal:session-expired"));
  }
  return response;
}

// File endpoints return their original body/stream; failures share JSON request feedback.
// These endpoints only read/export data, including exports that use POST for filters.
export async function apiDownload(path, options = {}) {
  const epoch = state.authEpoch;
  const response = await fetchResponse(path, options, epoch, { readOnly: true });
  if (!response.ok) reportFailure({ ...failureDetails(response.status, response, epoch, options), uncertain: false });
  return response;
}

export async function apiRequest(path, options = {}, { feedback = true } = {}) {
  const epoch = state.authEpoch;
  const response = await fetchResponse(path, options, epoch, { feedback });
  let body = null;
  let readable = response.status === 204 || options.method?.toUpperCase() === "HEAD";
  if (!readable && response.headers.get("content-type")?.includes("application/json")) {
    try {
      body = await response.json();
      readable = body !== null && typeof body === "object";
    } catch (error) {
      if (error?.name === "AbortError") throw error;
    }
  }
  if (response.ok && readable) return { status: response.status, ok: true, body };
  const status = response.ok ? 502 : response.status;
  const failure = failureDetails(status, response, epoch, options, response.ok ? "UNEXPECTED_RESPONSE" : undefined);
  // Preserve structured field validation on 4xx responses; never trust a 5xx body.
  if (status >= 500 || !readable) body = publicError(status, { code: failure.code, requestId: failure.requestId });
  if (feedback) reportFailure(failure);
  return { status, ok: false, body, failure };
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
