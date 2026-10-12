import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccessHandler } from "../server/features/access.mjs";
import { createRegistrationFeature } from "../server/features/registration.mjs";
import { createCatalogFeature } from "../server/features/catalog.mjs";
import { createLeaveFeature } from "../server/features/leaves.mjs";
import { createDocumentFeature } from "../server/features/documents.mjs";
import { createLeaveRequestFeature } from "../server/features/leave-requests.mjs";
import { auditedRead } from "../server/db/read-audit.mjs";

const response = () => ({ status: 0, writeHead(status) { this.status = status; }, end() {} });
const authFor = role => ({
  getSession: async () => ({ session: { user: { role, permissions: [] }, userId: 1, employeeId: 1, csrfToken: "a".repeat(43) } }),
  hasPermission: () => true,
  listUsers: () => { throw new Error("Unauthorized data read"); }
});
const forbiddenDb = new Proxy({}, { get() { throw new Error("Unauthorized database access"); } });

for (const [name, factory, url, method, role] of [
  ["admin users", auth => ({ handle: createAccessHandler(auth) }), "/api/admin/users", "GET", "hr"],
  ["admin applications", auth => createRegistrationFeature(auth, {}, forbiddenDb), "/api/admin/registration-requests", "GET", "employee"],
  ["admin document creation", auth => createCatalogFeature(auth, forbiddenDb), "/api/admin/document-types", "POST", "hr"],
  ["admin leave creation", auth => createLeaveFeature(auth, forbiddenDb), "/api/admin/leave-types", "POST", "employee"],
  ["document decision", auth => createDocumentFeature(auth, forbiddenDb), "/api/document-requests/2/approve", "POST", "employee"],
  ["all document queue", auth => createDocumentFeature(auth, forbiddenDb), "/api/document-requests", "GET", "admin"],
  ["leave decision", auth => createLeaveRequestFeature(auth, forbiddenDb), "/api/leave-requests/2/approve", "POST", "employee"],
  ["leave allocation", auth => createLeaveRequestFeature(auth, forbiddenDb), "/api/hr/leave-balances", "POST", "employee"],
  ["all leave queue", auth => createLeaveRequestFeature(auth, forbiddenDb), "/api/leave-requests", "GET", "admin"]
]) {
  test(`${name} denies the wrong role even with an erroneously granted permission`, async () => {
    const feature = factory(authFor(role));
    const result = response();
    await feature.handle({ method, url, headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "x-csrf-token": "a".repeat(43) },
      socket: { remoteAddress: "127.0.0.1" } }, result, url);
    assert.equal(result.status, 403);
  });
}

test("a sensitive read is not delivered if its audit insert fails", async () => {
  const operations = [];
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async execute() { operations.push("audit"); throw new Error("Audit storage unavailable"); },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); }
  };
  const pool = { getConnection: async () => connection };
  await assert.rejects(auditedRead(pool, { userId: 1, entityType: "DOCUMENT_REQUEST_LIST" }, async () => ["private record"]), /Audit storage/u);
  assert.deepEqual(operations, ["begin", "audit", "rollback", "release"]);
});
