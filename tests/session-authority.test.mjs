import assert from "node:assert/strict";
import test from "node:test";
import { readSession } from "../server/db/sessions.mjs";

test("transactional authorization uses locking current session and account reads", async () => {
  const queries = [];
  const db = { async execute(sql) {
    queries.push(sql);
    return sql.includes("FROM portal_sessions") ? [[{ user_id: 1, csrf_token: "synthetic", expires_at: new Date(Date.now() + 60000), last_activity_at: new Date() }]] : [[]];
  } };
  await readSession(db, "synthetic-hash", { lock: true });
  assert.match(queries[0], /FOR UPDATE\s*$/u);
  assert.match(queries[1], /LOCK IN SHARE MODE\s*$/u);
});

test("ordinary session reads do not acquire transaction authority locks", async () => {
  const queries = [];
  await readSession({ async execute(sql) { queries.push(sql); return [[]]; } }, "synthetic-hash");
  assert.doesNotMatch(queries[0], /FOR UPDATE|LOCK IN SHARE MODE/u);
});
