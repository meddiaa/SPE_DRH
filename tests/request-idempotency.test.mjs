import assert from "node:assert/strict";
import { test } from "node:test";
import { lockSubmissionKey, requestPayloadHash, saveSubmissionResult } from "../server/db/request-idempotency.mjs";
import { calendarCharges } from "../server/db/leave-requests.mjs";
import { requiredLeaveDuration } from "../src/shared/ministry-papers.js";

test("submission payload hashes ignore object key order", () => {
  assert.deepEqual(requestPayloadHash({ details: { b: "2", a: "1" }, typeId: "x" }),
    requestPayloadHash({ typeId: "x", details: { a: "1", b: "2" } }));
});

test("submission keys replay identical payloads and conflict on changed payloads", async () => {
  const records = new Map();
  const db = { async execute(sql, values) {
    if (sql.startsWith("INSERT IGNORE")) {
      const id = values.slice(0, 3).join(":");
      if (!records.has(id)) records.set(id, { payload_hash: values[3], entity_id: null });
      return [[]];
    }
    if (sql.startsWith("SELECT payload_hash")) return [[records.get(values.join(":"))]];
    if (sql.startsWith("UPDATE request_idempotency")) {
      records.get(values.slice(1).join(":")).entity_id = values[0];
      return [[]];
    }
    throw new Error(`Unexpected query: ${sql}`);
  } };
  const params = { userId: 7, scope: "leave-submission", key: "12345678-1234-1234-1234-123456789abc",
    payload: { typeId: "marriage", startDate: "2026-10-01" } };
  assert.deepEqual(await lockSubmissionKey(db, params), { fresh: true });
  await saveSubmissionResult(db, { ...params, entityId: 42 });
  assert.deepEqual(await lockSubmissionKey(db, params), { entityId: 42 });
  assert.deepEqual(await lockSubmissionKey(db, { ...params, payload: { ...params.payload, startDate: "2026-10-02" } }),
    { conflict: true });
});

test("fixed ministry leave periods are exposed and calendar charged inclusively", () => {
  for (const template of ["birth-leave", "circumcision-leave", "marriage-leave", "death-leave"]) {
    assert.equal(requiredLeaveDuration(template), 3);
  }
  assert.equal(requiredLeaveDuration("maternity-leave"), 150);
  assert.equal(requiredLeaveDuration("annual-leave"), null);
  assert.equal(calendarCharges("2026-10-01", "2026-10-03").days, 3);
});
