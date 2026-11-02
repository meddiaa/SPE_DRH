import { sendJson, setSecurityHeaders } from "./http.mjs";
import { requestId } from "./request-context.mjs";
import { publicError, errorCopy } from "../../src/shared/service-errors.js";

const escape = value => String(value).replace(/[&<>"']/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

function requestLanguage(header = "") {
  const choices = String(header).slice(0, 256).split(",").map((part, index) => {
    const [tag, quality] = part.trim().split(";");
    const q = quality ? Number(/^q=([01](?:\.\d{1,3})?)$/u.exec(quality.trim())?.[1] ?? 0) : 1;
    return { lang: tag.toLowerCase().split("-")[0], q, index };
  }).filter(item => ["ar", "fr", "en"].includes(item.lang) && item.q > 0);
  return choices.sort((a, b) => b.q - a.q || a.index - b.index)[0]?.lang || "ar";
}

export function sendErrorResponse(request, response, status, headers = {}) {
  const failure = publicError(status, { requestId: requestId() });
  let pathname = "/";
  try { pathname = new URL(request.url || "/", "http://localhost").pathname; } catch { /* Never reflect an invalid URL. */ }
  const documentRequest = ["GET", "HEAD"].includes(request.method) &&
    /\btext\/html\b/iu.test(request.headers.accept || "") && !/^\/(?:api|src|assets|server|database|tests)(?:\/|$)/u.test(pathname) &&
    !/\.[^/]+$/u.test(pathname);
  setSecurityHeaders(response, request);
  if (!documentRequest) { sendJson(response, status, failure, headers); return; }
  const lang = requestLanguage(request.headers["accept-language"]);
  const copy = errorCopy(failure.code, lang);
  const html = `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${status} · ${escape(copy.title)}</title><link rel="stylesheet" href="/styles.css"></head><body>
    <header class="error-brand">${escape(copy.ministry)}</header><main class="error-page" id="main">
    <section class="card error-card"><p class="error-status">${status}</p><h1>${escape(copy.title)}</h1>
    <p>${escape(copy.message)}</p>${failure.requestId ? `<p class="error-reference">${escape(copy.reference)}: <bdi>${escape(failure.requestId)}</bdi></p>` : ""}
    <a class="button button--primary" href="/">${escape(copy.returnLabel)}</a></section></main></body></html>`;
  response.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html), ...headers });
  response.end(request.method === "HEAD" ? undefined : html);
}
