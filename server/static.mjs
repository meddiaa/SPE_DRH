import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { sendText } from "./lib/http.mjs";

// The browser can only fetch explicitly listed files. Server modules stay private.
const PUBLIC_FILES = new Map([
  ["/styles.css", "styles.css"],
  ["/src/main.js", "src/main.js"],
  ["/src/views.js", "src/views.js"],
  ["/src/shared/i18n.js", "src/shared/i18n.js"],
  ["/src/demo/data.js", "src/demo/data.js"],
  ["/src/api/request.js", "src/api/request.js"],
  ["/src/app/state.js", "src/app/state.js"],
  ["/src/app/access.js", "src/app/access.js"],
  ["/src/ui/components.js", "src/ui/components.js"],
  ["/src/ui/icons.js", "src/ui/icons.js"],
  ["/src/ui/navigation.js", "src/ui/navigation.js"],
  ["/src/ui/module-preview.js", "src/ui/module-preview.js"],
  ["/src/features/auth/views.js", "src/features/auth/views.js"],
  ["/src/features/auth/api.js", "src/features/auth/api.js"],
  ["/src/features/auth/controller.js", "src/features/auth/controller.js"],
  ["/src/features/registration/api.js", "src/features/registration/api.js"],
  ["/src/features/registration/controller.js", "src/features/registration/controller.js"],
  ["/src/features/admin/views.js", "src/features/admin/views.js"],
  ["/src/features/admin/leave-views.js", "src/features/admin/leave-views.js"],
  ["/src/features/leaves/controller.js", "src/features/leaves/controller.js"],
  ["/src/features/leaves/employee-request-controller.js", "src/features/leaves/employee-request-controller.js"],
  ["/src/features/leaves/journey-controller.js", "src/features/leaves/journey-controller.js"],
  ["/src/features/leaves/request-views.js", "src/features/leaves/request-views.js"],
  ["/src/features/access/api.js", "src/features/access/api.js"],
  ["/src/features/access/controller.js", "src/features/access/controller.js"],
  ["/src/features/access/views.js", "src/features/access/views.js"],
  ["/src/features/employee/views.js", "src/features/employee/views.js"],
  ["/src/features/hr/views.js", "src/features/hr/views.js"],
  ["/src/features/hr/employee-views.js", "src/features/hr/employee-views.js"],
  ["/src/features/hr/employee-controller.js", "src/features/hr/employee-controller.js"],
  ["/src/features/hr/career-controller.js", "src/features/hr/career-controller.js"],
  ["/src/features/hr/career-views.js", "src/features/hr/career-views.js"],
  ["/src/features/documents/views.js", "src/features/documents/views.js"],
  ["/src/features/documents/controller.js", "src/features/documents/controller.js"],
  ["/assets/flagpng.png", "assets/flagpng.png"],
  ["/assets/algeria-flag.svg", "assets/algeria-flag.svg"]
]);

const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"]
]);

const ROLE_PATHS = new Map([["/employee", "employee"], ["/hr", "hr"], ["/rh", "hr"], ["/admin", "admin"]]);

function isWithinRoot(root, target) {
  const childPath = relative(root, target);
  return childPath === "" || (!childPath.startsWith(`..${sep}`) && childPath !== ".." && !isAbsolute(childPath));
}

export function createStaticHandler(root, getSession) {
  return async (request, response, pathname) => {
    const canonicalRolePath = pathname.endsWith("/") ? pathname.slice(0, -1) : "";
    if (ROLE_PATHS.has(canonicalRolePath)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendText(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
      } else {
        response.writeHead(308, { Location: canonicalRolePath, "Content-Length": "0" });
        response.end();
      }
      return;
    }
    if (ROLE_PATHS.has(pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendText(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
        return;
      }
      const current = await getSession(request);
      if (!current) {
        response.writeHead(302, { Location: "/", "Content-Length": "0" });
        response.end();
        return;
      }
      if (current.session.user.role !== ROLE_PATHS.get(pathname)) {
        sendText(response, 403, "Forbidden");
        return;
      }
    }

    if (pathname === "/" || ROLE_PATHS.has(pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendText(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
        return;
      }
      const contents = await readFile(resolve(root, "index.html"));
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": contents.length });
      response.end(request.method === "HEAD" ? undefined : contents);
      return;
    }

    const relativeFile = PUBLIC_FILES.get(pathname);
    if (!relativeFile || (request.method !== "GET" && request.method !== "HEAD")) {
      sendText(response, request.method === "GET" || request.method === "HEAD" ? 404 : 405, request.method === "GET" || request.method === "HEAD" ? "Not found" : "Method not allowed");
      return;
    }

    const filePath = resolve(root, relativeFile);
    if (!isWithinRoot(root, filePath)) {
      sendText(response, 404, "Not found");
      return;
    }
    try {
      const actualPath = await realpath(filePath);
      if (!isWithinRoot(root, actualPath)) {
        sendText(response, 404, "Not found");
        return;
      }
      const fileStat = await stat(actualPath);
      if (!fileStat.isFile()) {
        sendText(response, 404, "Not found");
        return;
      }
      response.writeHead(200, {
        "Content-Type": CONTENT_TYPES.get(extname(actualPath).toLowerCase()) || "application/octet-stream",
        "Content-Length": fileStat.size
      });
      if (request.method === "HEAD") response.end();
      else response.end(await readFile(actualPath));
    } catch {
      sendText(response, 404, "Not found");
    }
  };
}
