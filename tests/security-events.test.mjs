import assert from "node:assert/strict";
import test from "node:test";
import { denyRequest, serviceError } from "../server/lib/security-events.mjs";
import { sendJson } from "../server/lib/http.mjs";
import { withRequestContext, requestId } from "../server/lib/request-context.mjs";

function responseRecorder() {
  return { statusCode: 0, headers: {}, body: "",
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body || ""; } };
}

function auditDb({ error = null } = {}) {
  const calls = [];
  return { calls, async execute(sql, params) {
    calls.push({ sql, params });
    if (error) throw error;
    return [{ affectedRows: 1 }];
  } };
}

test("denials record actor and a minimized failed audit event", async () => {
  const db = auditDb();
  const response = responseRecorder();
  const request = { method: "GET", url: "/api/employees/12345678901?q=12345678901&token=private", body: { nin: "private" },
    headers: { cookie: "session=private", authorization: "Bearer private" }, socket: { remoteAddress: "127.0.0.1" } };
  await denyRequest(db, request, response, 403, { error: "Forbidden" }, { session: { userId: 17 } });
  assert.equal(response.statusCode, 403);
  assert.deepEqual(JSON.parse(response.body), { error: "Forbidden" });
  assert.equal(db.calls.length, 1);
  const [sql, params] = [db.calls[0].sql, db.calls[0].params];
  assert.match(sql, /INSERT INTO audit_logs/u);
  assert.equal(params[0], 17);
  assert.equal(params[1], "OTHER");
  assert.equal(params[2], "SECURITY_EVENT");
  assert.equal(params[6], "FAILED");
  assert.deepEqual(JSON.parse(params[9]), { httpStatus: 403, method: "GET", resource: "/api/employees" });
  assert.doesNotMatch(JSON.stringify(params), /12345678901|private|nin|token=|session=private|Bearer private/u);
});

test("audit failure still returns the original denial and logs no database details", async () => {
  const db = auditDb({ error: new Error("secret database password unavailable") });
  const response = responseRecorder();
  const logs = [];
  const prior = console.error;
  console.error = value => logs.push(String(value));
  try {
    await denyRequest(db, { method: "POST", url: "/api/users/4?secret=x", socket: { remoteAddress: "127.0.0.1" } },
      response, 401, { error: "Authentication required" });
  } finally { console.error = prior; }
  assert.equal(response.statusCode, 401);
  assert.deepEqual(JSON.parse(response.body), { error: "Authentication required" });
  assert.equal(logs.length, 1);
  assert.deepEqual(JSON.parse(logs[0]), { event: "security_denial_audit_unavailable", httpStatus: 401 });
});

test("queue saturation and known transient database failures map to service errors without echoing details", () => {
  assert.equal(serviceError(new Error("Queue limit reached.")), true);
  for (const code of ["ER_LOCK_WAIT_TIMEOUT", "ER_LOCK_DEADLOCK", "ETIMEDOUT", "ECONNREFUSED", "PROTOCOL_CONNECTION_LOST"]) {
    assert.equal(serviceError({ code, message: `private detail ${code}` }), true);
  }
  assert.equal(serviceError(new Error("Queue limit reached. leaked password")), false);
  assert.equal(serviceError(new Error("private database password")), false);
});

test("repeated denials are bounded without granting access or storing attacker-controlled route segments", async () => {
  const db = auditDb();
  for (let i = 0; i < 200; i++) {
    const response = responseRecorder();
    await denyRequest(db, { method: "GET", url: `/api/hr/private-nin-${i}?secret=x`, socket: { remoteAddress: "127.0.0.1" } }, response, 403, { error: "Forbidden" });
    assert.equal(response.statusCode, 403);
  }
  assert.equal(db.calls.length, 4);
  assert.doesNotMatch(JSON.stringify(db.calls), /private-nin|secret=x/u);
  const different = responseRecorder();
  await denyRequest(db, { method: "POST", url: "/api/hr/employees", socket: { remoteAddress: "127.0.0.1" } }, different, 403, { error: "Forbidden" });
  assert.equal(JSON.parse(db.calls.at(-1).params[9]).coalescedDenials, 196);
});

test("server failure responses keep a stable contract and discard database or stack details", () => withRequestContext(() => {
  for (const [status, code, message] of [[500, "UNEXPECTED_ERROR", "Internal server error"],
    [503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable"]]) {
    const response = responseRecorder();
    sendJson(response, status, { error: "SELECT synthetic_private FROM synthetic_table", code: "ER_BAD_FIELD_ERROR",
      sqlMessage: "synthetic database detail", stack: "synthetic stack", privateRecord: "synthetic record" });
    assert.deepEqual(JSON.parse(response.body), { error: message, code, requestId: requestId() });
    assert.equal(response.headers["Content-Length"], Buffer.byteLength(response.body));
  }
}));
