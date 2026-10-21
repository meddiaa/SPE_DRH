import assert from "node:assert/strict";
import test from "node:test";
import { listActivity } from "../server/db/activity.mjs";

test("HR activity includes career history corrections and revision reads", async () => {
  const events = [
    { action_type: "UPDATE", entity_type: "CAREER_HISTORY", entity_id: 12 },
    { action_type: "READ", entity_type: "CAREER_HISTORY_REVISIONS", entity_id: 12 },
    { action_type: "LOGIN", entity_type: "USER", entity_id: 9 },
    { action_type: "READ", entity_type: "PAYROLL_RECORD", entity_id: 20 }
  ];
  const db = { async execute(sql, params) {
    if (sql.startsWith("INSERT")) return [{ affectedRows: 1 }];
    const visible = events.filter(row => params.includes(row.entity_type));
    return sql.startsWith("SELECT COUNT") ? [[{ total: visible.length }]] : [visible];
  } };
  const result = await listActivity(db, { role: "hr", userId: 9, page: 1 });
  assert.deepEqual(result.activity.map(row => row.entityType), ["CAREER_HISTORY", "CAREER_HISTORY_REVISIONS"]);
  assert.equal(result.total, 2);
});
