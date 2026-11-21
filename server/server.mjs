import { createServer } from "node:http";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createAuthFeature } from "./features/auth.mjs";
import { createAccessHandler } from "./features/access.mjs";
import { createCatalogFeature } from "./features/catalog.mjs";
import { createDocumentTemplatesFeature } from "./features/document-templates.mjs";
import { createLeaveFeature } from "./features/leaves.mjs";
import { createDocumentFeature } from "./features/documents.mjs";
import { createLeaveRequestFeature } from "./features/leave-requests.mjs";
import { createNotificationFeature } from "./features/notifications.mjs";
import { createManualSignatureFeature } from "./features/manual-signature.mjs";
import { createPersonnelFeature } from "./features/personnel.mjs";
import { createCareerFeature } from "./features/careers.mjs";
import { createCareerRecordsFeature } from "./features/career-records.mjs";
import { createCareerHistoryFeature } from "./features/career-history.mjs";
import { createCareerSupplementsFeature } from "./features/career-supplements.mjs";
import { createCareerExportsFeature } from "./features/career-exports.mjs";
import { createCareerReferencesFeature } from "./features/career-references.mjs";
import { createFormReferencesFeature } from "./features/form-references.mjs";
import { createEmployeeProfileFeature } from "./features/profile.mjs";
import { createActivityFeature } from "./features/activity.mjs";
import { createPersonnelProtection } from "./lib/personnel-protection.mjs";
import { openDatabase } from "./db/mysql.mjs";
import { assertMigrated } from "./db/migrate.mjs";
import { hasActiveDemoStaff, seedDevelopment } from "./db/seed.mjs";
import { createCivilRegistryFeature } from "./features/civil-registry.mjs";
import { civilRegistryConfig, createCivilRegistryClient } from "./lib/civil-registry-client.mjs";
import { createCivilRegistryProof } from "./lib/civil-registry-proof.mjs";
import { createPaperJobQueue } from "./db/paper-jobs.mjs";
import { isLoopbackAddress, requestHasValidHost, setSecurityHeaders } from "./lib/http.mjs";
import { sendErrorResponse } from "./lib/error-response.mjs";
import { createStaticHandler } from "./static.mjs";
import { serviceError } from "./lib/security-events.mjs";
import { requestId, withRequestContext } from "./lib/request-context.mjs";
import { createHealthFeature } from "./features/health.mjs";

const PROJECT_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

export async function createPortalServer({
  environment = process.env.NODE_ENV || "development",
  host = "127.0.0.1",
  rootDir = PROJECT_ROOT,
  logger = value => console.info(value),
  database = null,
  seedDemo = process.env.DB_SEED_DEMO === "1",
  personnelProtection = undefined,
  paperConverter = undefined,
  civilRegistry = null
} = {}) {
  if (environment !== "development") {
    throw new Error("Demo accounts cannot be enabled in production; configure a real authentication provider first");
  }
  if (!isLoopbackAddress(host)) {
    throw new Error("Demo accounts are restricted to a loopback bind address");
  }
  if (civilRegistry && seedDemo) throw new Error("Civil registry requires dedicated staff accounts and demo seeding disabled");

  const root = await realpath(resolve(rootDir));
  const db = database || await openDatabase();
  try {
    await assertMigrated(db);
    if (civilRegistry && await hasActiveDemoStaff(db)) {
      throw new Error("Disable demo staff accounts before enabling the civil registry");
    }
    if (seedDemo) await seedDevelopment(db);
  } catch (error) {
    if (!database) await db.end();
    throw error;
  }
  const auth = await createAuthFeature({ logger, db });
  const catalog = createCatalogFeature(auth, db);
  const documentTemplates = createDocumentTemplatesFeature(auth, db);
  const leaves = createLeaveFeature(auth, db);
  const careers = createCareerFeature(auth, db);
  // An unavailable key disables only the protected dossier API. Never fall back
  // to plaintext or generate a replacement key that would orphan saved records.
  let protection = personnelProtection;
  if (protection === undefined) {
    try { protection = createPersonnelProtection(); }
    catch {
      protection = null;
      logger(JSON.stringify({ event: "personnel_protection_unavailable" }));
    }
  }
  const paperJobs = createPaperJobQueue(db, { protection, paperConverter, logger });
  const personnel = createPersonnelFeature(auth, db, protection);
  const documents = createDocumentFeature(auth, db, protection, paperConverter, paperJobs);
  const leaveRequests = createLeaveRequestFeature(auth, db, protection, paperConverter, paperJobs);
  const notifications = createNotificationFeature(auth, db);
  const manualSignature = createManualSignatureFeature(auth, db);
  const registryProof = civilRegistry && createCivilRegistryProof();
  const civilRegistryLookup = createCivilRegistryFeature(auth, db, protection ? civilRegistry : null, registryProof);
  const registryMode = { civilRegistryRequired: Boolean(civilRegistry), registryProof };
  const careerRecords = createCareerRecordsFeature(auth, db, protection, registryMode);
  const careerHistory = createCareerHistoryFeature(auth, db, protection);
  const careerSupplements = createCareerSupplementsFeature(auth, db, protection);
  const careerExports = createCareerExportsFeature(auth, db, protection);
  const careerReferences = createCareerReferencesFeature(auth, db);
  const formReferences = createFormReferencesFeature(auth, db, registryMode);
  const profile = createEmployeeProfileFeature(auth, db);
  const activity = createActivityFeature(auth, db);
  const handleAccess = createAccessHandler(auth, db);
  const serveStatic = createStaticHandler(root, auth.getSession);
  let activeApiRequests = 0;
  const health = createHealthFeature(db, protection, { auth, metrics: () => ({
    database: db.metrics?.() ?? null,
    api: { active: activeApiRequests, limit: 128 }, authentication: auth.passwordHash.metrics()
  }) });

  const route = async (request, response) => {
    setSecurityHeaders(response, request);
    response.setHeader("X-Request-Id", requestId());
    if (!requestHasValidHost(request, server, host)) {
      sendErrorResponse(request, response, 421);
      return;
    }

    let url;
    try {
      url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    } catch {
      sendErrorResponse(request, response, 400);
      return;
    }

    const apiRequest = url.pathname.startsWith("/api/");
    if (apiRequest && activeApiRequests >= 128) {
      sendErrorResponse(request, response, 503, { "Retry-After": "1" });
      return;
    }
    if (apiRequest) activeApiRequests += 1;
    try {
      if (await health.handle(request, response, url.pathname)) return;
      if (await auth.handle(request, response, url.pathname)) return;
      if (await catalog.handle(request, response, url.pathname)) return;
      if (await documentTemplates.handle(request, response, url.pathname)) return;
      if (await leaves.handle(request, response, url.pathname)) return;
      if (await notifications.handle(request, response, url.pathname)) return;
      if (await manualSignature.handle(request, response, url.pathname)) return;
      if (await documents.handle(request, response, url.pathname)) return;
      if (await leaveRequests.handle(request, response, url.pathname)) return;
      if (await careerExports.handle(request, response, url.pathname)) return;
      if (await civilRegistryLookup.handle(request, response, url.pathname)) return;
      if (await careerRecords.handle(request, response, url.pathname)) return;
      if (await careerHistory.handle(request, response, url.pathname)) return;
      if (await careerSupplements.handle(request, response, url.pathname)) return;
      if (await careerReferences.handle(request, response, url.pathname)) return;
      if (await formReferences.handle(request, response, url.pathname)) return;
      if (await profile.handle(request, response, url.pathname)) return;
      if (await activity.handle(request, response, url.pathname)) return;
      if (await personnel.handle(request, response, url.pathname)) return;
      if (await careers.handle(request, response, url.pathname)) return;
      if (await handleAccess(request, response, url.pathname)) return;
      if (url.pathname.startsWith("/api/")) {
        sendErrorResponse(request, response, 404);
        return;
      }
      await serveStatic(request, response, url.pathname);
    } finally {
      if (apiRequest) activeApiRequests -= 1;
    }
  };

  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000,
    keepAliveTimeout: 5000, maxHeaderSize: 16384 }, (request, response) => {
    withRequestContext(() => route(request, response).catch(error => {
      logger(JSON.stringify({ timestamp: new Date().toISOString(), event: "request_failed",
        requestId: requestId(),
        remoteAddress: request.socket.remoteAddress || "unknown",
        code: serviceError(error) ? "SERVICE_BUSY" : "INTERNAL_ERROR" }));
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      sendErrorResponse(request, response, serviceError(error) ? 503 : 500,
        serviceError(error) ? { "Retry-After": "1" } : {});
    }));
  });
  server.setTimeout(30000, socket => socket.destroy());
  server.maxRequestsPerSocket = 100;
  let closeTask = null;
  let closeError = null;
  const closeHttpServer = server.close.bind(server);
  server.stopPaperWorker = () => paperJobs.stop();
  server.close = callback => {
    if (!closeTask) {
      const httpClosed = new Promise(resolve => closeHttpServer(error => resolve(error || null)));
      const workerStopped = paperJobs.stop().catch(error => error);
      closeTask = Promise.all([httpClosed, workerStopped]).then(async ([httpError, workerError]) => {
        closeError = httpError || workerError || null;
        auth.dispose();
        if (!database) await db.end();
      }).catch(error => { closeError ||= error; });
    }
    if (callback) closeTask.then(() => callback(closeError), callback);
    return server;
  };
  paperJobs.start();
  return server;
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be an integer between 0 and 65535");
  const registryConfig = civilRegistryConfig(process.env);
  const civilRegistry = registryConfig ? createCivilRegistryClient(registryConfig) : null;
  const server = await createPortalServer({ environment: process.env.NODE_ENV || "development", host, civilRegistry });
  server.once("error", error => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is already in use. Stop the existing portal before restarting.` : "Portal server failed to start");
    server.close();
    process.exitCode = 1;
  });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close();
    const deadline = setTimeout(() => server.closeAllConnections(), 10000);
    deadline.unref();
    server.once("close", () => clearTimeout(deadline));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  server.listen(port, host, () => console.log(`Portal server listening at http://${host}:${server.address().port}`));
}
