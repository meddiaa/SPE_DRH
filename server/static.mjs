import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { sendErrorResponse } from "./lib/error-response.mjs";

// The browser can only fetch explicitly listed files. Server modules stay private.
const PUBLIC_FILES = new Map([
  ["/src/features/documents/paper-jobs.js", "src/features/documents/paper-jobs.js"],
  ["/styles.css", "styles.css"],
  ["/src/main.js", "src/main.js"],
  ["/src/presentation/state.js", "src/presentation/state.js"],
  ["/src/views.js", "src/views.js"],
  ["/src/shared/i18n.js", "src/shared/i18n.js"],
  ["/src/shared/ministry-papers.js", "src/shared/ministry-papers.js"],
  ["/src/shared/algeria-geography.js", "src/shared/algeria-geography.js"],
  ["/src/shared/algeria-geography-data.js", "src/shared/algeria-geography-data.js"],
  ["/src/demo/data.js", "src/demo/data.js"],
  ["/src/demo/ministry-catalog.js", "src/demo/ministry-catalog.js"],
  ["/src/features/employee/profile-controller.js", "src/features/employee/profile-controller.js"],
  ["/src/features/activity/controller.js", "src/features/activity/controller.js"],
  ["/src/features/activity/views.js", "src/features/activity/views.js"],
  ["/src/features/activity/labels.js", "src/features/activity/labels.js"],
  ["/src/features/hr/form-reference-fields.js", "src/features/hr/form-reference-fields.js"],
  ["/src/api/request.js", "src/api/request.js"],
  ["/src/shared/service-errors.js", "src/shared/service-errors.js"],
  ["/src/ui/request-feedback.js", "src/ui/request-feedback.js"],
  ["/src/features/notifications/panel.js", "src/features/notifications/panel.js"],
  ["/src/api/submission-key.js", "src/api/submission-key.js"],
  ["/src/app/state.js", "src/app/state.js"],
  ["/src/app/access.js", "src/app/access.js"],
  ["/src/app/location.js", "src/app/location.js"],
  ["/src/features/hr/career-filter-views.js", "src/features/hr/career-filter-views.js"],
  ["/src/features/hr/career-reference-fields.js", "src/features/hr/career-reference-fields.js"],
  ["/src/features/admin/career-reference-management.js", "src/features/admin/career-reference-management.js"],
  ["/src/features/admin/career-reference.css", "src/features/admin/career-reference.css"],
  ["/src/shared/career-dates.js", "src/shared/career-dates.js"],
  ["/src/ui/components.js", "src/ui/components.js"],
  ["/src/ui/tooltips.js", "src/ui/tooltips.js"],
  ["/src/features/notifications/controller.js", "src/features/notifications/controller.js"],
  ["/src/features/notifications/views.js", "src/features/notifications/views.js"],
  ["/src/features/documents/manual-signature.js", "src/features/documents/manual-signature.js"],
  ["/src/ui/icons.js", "src/ui/icons.js"],
  ["/src/ui/navigation.js", "src/ui/navigation.js"],
  ["/src/ui/action-confirmation.js", "src/ui/action-confirmation.js"],
  ["/src/features/auth/views.js", "src/features/auth/views.js"],
  ["/src/features/auth/api.js", "src/features/auth/api.js"],
  ["/src/features/auth/controller.js", "src/features/auth/controller.js"],
  ["/src/features/admin/views.js", "src/features/admin/views.js"],
  ["/src/features/admin/management-controller.js", "src/features/admin/management-controller.js"],
  ["/src/features/admin/management-views.js", "src/features/admin/management-views.js"],
  ["/src/features/admin/management-labels.js", "src/features/admin/management-labels.js"],
  ["/src/shared/admin-management.js", "src/shared/admin-management.js"],
  ["/src/shared/document-letterhead.js", "src/shared/document-letterhead.js"],
  ["/src/features/admin/leave-views.js", "src/features/admin/leave-views.js"],
  ["/src/features/leaves/controller.js", "src/features/leaves/controller.js"],
  ["/src/shared/leave-rules.js", "src/shared/leave-rules.js"],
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
  ["/src/features/hr/career-record-api.js", "src/features/hr/career-record-api.js"],
  ["/src/features/hr/career-history-api.js", "src/features/hr/career-history-api.js"],
  ["/src/features/hr/career-history-controller.js", "src/features/hr/career-history-controller.js"],
  ["/src/features/hr/career-history-views.js", "src/features/hr/career-history-views.js"],
  ["/src/features/hr/career-dossier-navigation.js", "src/features/hr/career-dossier-navigation.js"],
  ["/src/shared/career-history.js", "src/shared/career-history.js"],
  ["/src/shared/career-supplements.js", "src/shared/career-supplements.js"],
  ["/src/features/hr/career-supplement-api.js", "src/features/hr/career-supplement-api.js"],
  ["/src/features/hr/career-supplement-controller.js", "src/features/hr/career-supplement-controller.js"],
  ["/src/features/hr/career-supplement-views.js", "src/features/hr/career-supplement-views.js"],
  ["/src/features/hr/career-record-controller.js", "src/features/hr/career-record-controller.js"],
  ["/src/features/hr/career-record-components.js", "src/features/hr/career-record-components.js"],
  ["/src/features/hr/career-action-confirmation.js", "src/features/hr/career-action-confirmation.js"],
  ["/src/features/hr/career-export-controller.js", "src/features/hr/career-export-controller.js"],
  ["/src/features/hr/career-export-components.js", "src/features/hr/career-export-components.js"],
  ["/src/features/hr/career-print.css", "src/features/hr/career-print.css"],
  ["/src/features/hr/career-views.js", "src/features/hr/career-views.js"],
  ["/src/features/hr/civil-status-fields.js", "src/features/hr/civil-status-fields.js"],
  ["/src/features/hr/civil-status-rules.js", "src/features/hr/civil-status-rules.js"],
  ["/src/features/hr/career-select-options.js", "src/features/hr/career-select-options.js"],
  ["/src/features/hr/civil-status-views.js", "src/features/hr/civil-status-views.js"],
  ["/src/features/hr/civil-status-controller.js", "src/features/hr/civil-status-controller.js"],
  ["/src/features/hr/career-form-components.js", "src/features/hr/career-form-components.js"],
  ["/src/features/hr/career-form-controller.js", "src/features/hr/career-form-controller.js"],
  ["/src/features/hr/career-field-validation.js", "src/features/hr/career-field-validation.js"],
  ["/src/features/hr/career-registry-filters.js", "src/features/hr/career-registry-filters.js"],
  ["/src/features/hr/career-section-controller.js", "src/features/hr/career-section-controller.js"],
  ["/src/features/hr/career-register-fields.js", "src/features/hr/career-register-fields.js"],
  ["/src/features/hr/career-register-views.js", "src/features/hr/career-register-views.js"],
  ["/src/features/hr/career-calculations.js", "src/features/hr/career-calculations.js"],
  ["/src/features/hr/career-workbook-data.js", "src/features/hr/career-workbook-data.js"],
  ["/src/features/hr/career-workbook-logic.js", "src/features/hr/career-workbook-logic.js"],
  ["/src/presentation/career-registry.js", "src/presentation/career-registry.js"],
  ["/src/features/hr/administrative-status-fields.js", "src/features/hr/administrative-status-fields.js"],
  ["/src/features/hr/administrative-status-views.js", "src/features/hr/administrative-status-views.js"],
  ["/src/features/hr/administrative-status-controller.js", "src/features/hr/administrative-status-controller.js"],
  ["/src/features/documents/views.js", "src/features/documents/views.js"],
  ["/src/features/documents/controller.js", "src/features/documents/controller.js"],
  ["/src/features/documents/paper-fields.js", "src/features/documents/paper-fields.js"],
  ["/assets/flagpng.png", "assets/flagpng.png"],
  ["/assets/logo_Minist%C3%A8re%20des%20Hydrocarbures_fond%20blanc.png", "assets/logo_Ministère des Hydrocarbures_fond blanc.png"],
  ["/assets/img-20260423-wa0000_69ea021f576a0.jpg", "assets/img-20260423-wa0000_69ea021f576a0.jpg"],
  ["/assets/fonts/NotoSansArabic-Regular.ttf", "assets/fonts/NotoSansArabic-Regular.ttf"],
  ["/assets/fonts/NotoSansArabic-Bold.ttf", "assets/fonts/NotoSansArabic-Bold.ttf"],
  ["/assets/fonts/DIWANI%20BENT.TTF", "assets/fonts/DIWANI BENT.TTF"],
  ["/assets/algeria-flag.svg", "assets/algeria-flag.svg"]
]);

const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".ttf", "font/ttf"],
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
        sendErrorResponse(request, response, 405, { Allow: "GET, HEAD" });
      } else {
        response.writeHead(308, { Location: canonicalRolePath, "Content-Length": "0" });
        response.end();
      }
      return;
    }
    if (ROLE_PATHS.has(pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendErrorResponse(request, response, 405, { Allow: "GET, HEAD" });
        return;
      }
      const current = await getSession(request);
      if (!current) {
        response.writeHead(302, { Location: "/", "Content-Length": "0" });
        response.end();
        return;
      }
      if (current.session.user.role !== ROLE_PATHS.get(pathname)) {
        sendErrorResponse(request, response, 403);
        return;
      }
    }

    if (pathname === "/" || ROLE_PATHS.has(pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendErrorResponse(request, response, 405, { Allow: "GET, HEAD" });
        return;
      }
      const contents = await readFile(resolve(root, "index.html"));
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": contents.length });
      response.end(request.method === "HEAD" ? undefined : contents);
      return;
    }

    const relativeFile = PUBLIC_FILES.get(pathname);
    if (!relativeFile || (request.method !== "GET" && request.method !== "HEAD")) {
      const readMethod = ["GET", "HEAD"].includes(request.method);
      sendErrorResponse(request, response, readMethod ? 404 : 405, readMethod ? {} : { Allow: "GET, HEAD" });
      return;
    }

    const filePath = resolve(root, relativeFile);
    if (!isWithinRoot(root, filePath)) {
      sendErrorResponse(request, response, 404);
      return;
    }
    try {
      const actualPath = await realpath(filePath);
      if (!isWithinRoot(root, actualPath)) {
        sendErrorResponse(request, response, 404);
        return;
      }
      const fileStat = await stat(actualPath);
      if (!fileStat.isFile()) {
        sendErrorResponse(request, response, 404);
        return;
      }
      const contents = request.method === "HEAD" ? null : await readFile(actualPath);
      response.writeHead(200, {
        "Content-Type": CONTENT_TYPES.get(extname(actualPath).toLowerCase()) || "application/octet-stream",
        "Content-Length": contents?.length ?? fileStat.size
      });
      if (request.method === "HEAD") response.end();
      else response.end(contents);
    } catch (error) {
      if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
      sendErrorResponse(request, response, 404);
    }
  };
}
