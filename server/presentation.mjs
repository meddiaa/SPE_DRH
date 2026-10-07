import { createServer } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "./static.mjs";
import { isLoopbackAddress, requestHasValidHost, sendText, setSecurityHeaders } from "./lib/http.mjs";

const PROJECT_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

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
        const html = await readFile(resolve(root, "presentation.html"));
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": html.length });
        response.end(request.method === "HEAD" ? undefined : html);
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

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be an integer between 0 and 65535");
  const server = await createPresentationServer({ host });
  server.listen(port, host, () => console.log(`Presentation mode at http://${host}:${server.address().port}`));
}
