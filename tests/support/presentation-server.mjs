// Test-only synthetic UI fixture. No command-line launcher and no database access.
import { createServer } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "../../server/static.mjs";
import { isLoopbackAddress, requestHasValidHost, sendText, setSecurityHeaders } from "../../server/lib/http.mjs";

const PROJECT_ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));

export async function createPresentationServer({ host = "127.0.0.1", rootDir = PROJECT_ROOT } = {}) {
  if (!isLoopbackAddress(host)) throw new Error("Presentation mode is restricted to a loopback address");
  const root = await realpath(resolve(rootDir));
  const serveStatic = createStaticHandler(root, async () => null);
  const server = createServer((request, response) => {
    void (async () => {
      setSecurityHeaders(response, request);
      if (!requestHasValidHost(request, server, host)) {
        sendText(response, 421, "Misdirected request");
        return;
      }
      const pathname = new URL(request.url, `http://${request.headers.host}`).pathname;
      if (pathname === "/") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          sendText(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
          return;
        }
        const html = await readFile(new URL("./presentation.html", import.meta.url));
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": html.length });
        response.end(request.method === "HEAD" ? undefined : html);
        return;
      }
      if (pathname === "/src/presentation/main.js" && ["GET", "HEAD"].includes(request.method)) {
        const script = await readFile(resolve(root, "src/presentation/main.js"));
        response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Content-Length": script.length });
        response.end(request.method === "HEAD" ? undefined : script);
        return;
      }
      await serveStatic(request, response, pathname);
    })().catch(() => {
      if (!response.headersSent) sendText(response, 500, "Internal server error");
      else response.destroy();
    });
  });
  return server;
}
