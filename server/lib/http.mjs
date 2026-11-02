import { isIP } from "node:net";
import { publicError } from "../../src/shared/service-errors.js";
import { requestId } from "./request-context.mjs";

const MAX_JSON_BYTES = 16 * 1024;

export function isLoopbackAddress(host) {
  if (isIP(host) === 4) return host.split(".")[0] === "127";
  return host.toLowerCase() === "::1";
}

export function setSecurityHeaders(response, request) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  response.setHeader("Content-Security-Policy", "default-src 'self'; base-uri 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self'");
  response.setHeader("Cache-Control", "no-store");
  if (request.socket.encrypted) response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}

export function sendJson(response, status, payload, extraHeaders = {}) {
  if (status >= 500 && payload && Object.hasOwn(payload, "error")) {
    payload = publicError(status, { requestId: requestId() });
  }
  const body = payload === null ? "" : JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders
  });
  response.end(body);
}

export function sendText(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders
  });
  response.end(body);
}

export async function readJsonBody(request, maxBytes = MAX_JSON_BYTES) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 64 * 1024) throw new TypeError("Invalid JSON body limit");
  const contentType = (request.headers["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return { error: 415 };

  const declaredLength = Number(request.headers["content-length"] || 0);
  if (declaredLength > maxBytes) return { error: 413 };

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) return { error: 413 };
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? { value } : { error: 400 };
  } catch {
    return { error: 400 };
  }
}

export function hasSameOrigin(request) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin !== "string" || !host) return false;
  const fetchSite = request.headers["sec-fetch-site"];
  if (fetchSite && fetchSite !== "same-origin") return false;

  try {
    const expectedOrigin = `${request.socket.encrypted ? "https" : "http"}://${host}`;
    return new URL(origin).origin === new URL(expectedOrigin).origin;
  } catch {
    return false;
  }
}

export function requestHasValidHost(request, server, bindHost) {
  const address = server.address();
  if (!request.headers.host || !address || typeof address !== "object") return false;
  try {
    const parsed = new URL(`http://${request.headers.host}`);
    const requestHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const expectedHost = bindHost.replace(/^\[|\]$/g, "").toLowerCase();
    return !parsed.username && !parsed.password && parsed.pathname === "/" && !parsed.search && !parsed.hash &&
      isLoopbackAddress(requestHost) && requestHost === expectedHost && parsed.port === String(address.port);
  } catch {
    return false;
  }
}
