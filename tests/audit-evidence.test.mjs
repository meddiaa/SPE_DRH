import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createAuditEvidence } from "../server/lib/audit-evidence.mjs";
import { exportAuditBatch } from "../server/db/export-audit.mjs";

test("audit export chains verify with a separately backed-up key, and detect changes, removal and reordering", () => {
  const key = randomBytes(32), evidence = createAuditEvidence(key);
  const first = evidence.sign("1", { action: "UPDATE", actorId: "3" });
  const second = evidence.sign("4", { actorId: "3", action: "READ" }, first.hash);
  const checkpoint = createAuditEvidence(Buffer.from(key)).verify([first, second]);
  assert.equal(checkpoint.afterId, "4");
  for (const records of [[second], [second, first], [first, { ...second, event: { action: "DELETE" } }]]) {
    assert.throws(() => evidence.verify(records), /verification failed/u);
  }
  assert.throws(() => createAuditEvidence(randomBytes(32)).verify([first]), /verification failed/u);
  assert.deepEqual(evidence.verify([second], { afterId: "1", previousHash: first.hash }), checkpoint);
  // A separately retained checkpoint is necessary to detect tail truncation.
  assert.notDeepEqual(evidence.verify([first]), checkpoint);
});

test("export has bounded server pagination and never selects original audit payloads", async () => {
  let call;
  const records = await exportAuditBatch({ async execute(sql, args) {
    call = { sql, args }; return [[{ audit_id: "9007199254740993", event: { action: "UPDATE" } }]];
  } }, { key: randomBytes(32) });
  assert.equal(records[0].auditId, "9007199254740993");
  assert.deepEqual(call.args, ["0", 1000]);
  assert.doesNotMatch(call.sql, /old_values|new_values|session_id|password/u);
  await assert.rejects(exportAuditBatch({}, { key: randomBytes(32), limit: 1001 }));
});
