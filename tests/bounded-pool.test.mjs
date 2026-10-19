import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { boundPool } from "../server/db/bounded-pool.mjs";
import { inTransaction } from "../server/db/mysql.mjs";

function fixture(overrides = {}) {
  const calls = [];
  const raw = Object.fromEntries(["query", "execute", "beginTransaction", "commit", "rollback"].map(name =>
    [name, async () => { calls.push(name); return [[{ ok: 1 }]]; }]));
  Object.assign(raw, { release() { calls.push("release"); }, destroy() { calls.push("destroy"); } }, overrides);
  return { raw, calls, pool: boundPool({ getConnection: async () => raw, end: async () => {} },
    { acquireTimeoutMs: 20, queryTimeoutMs: 25, transactionTimeoutMs: 35 }) };
}

test("statement deadlines destroy the connection, release admission and never replay work", async () => {
  const f = fixture({ execute: () => new Promise(() => {}) });
  await assert.rejects(f.pool.execute("SELECT private"), { code: "DB_QUERY_TIMEOUT" });
  assert.deepEqual(f.calls, ["destroy"]);
  assert.deepEqual(f.pool.metrics(), { active: 0, waiting: 0, acquisitionTimeouts: 0, statementTimeouts: 1, transactionTimeouts: 0 });
  assert.deepEqual(await f.pool.query("SELECT 1"), [[{ ok: 1 }]]);
});

test("late acquisition is released after the caller deadline", async () => {
  let releaseCount = 0;
  const pool = boundPool({ async getConnection() { await delay(40); return { release() { releaseCount++; } }; } },
    { acquireTimeoutMs: 10 });
  await assert.rejects(pool.getConnection(), { code: "DB_ACQUIRE_TIMEOUT" });
  await delay(50);
  assert.equal(releaseCount, 1);
  assert.equal(pool.metrics().waiting, 0);
});

test("a timed-out transaction cannot commit later or release a dirty connection", async () => {
  const f = fixture();
  await assert.rejects(inTransaction(f.pool, async connection => {
    await delay(60);
    await connection.execute("INSERT private");
  }), { code: "DB_TRANSACTION_TIMEOUT" });
  assert.deepEqual(f.calls, ["beginTransaction", "destroy"]);
  assert.equal(f.pool.metrics().transactionTimeouts, 1);
});

test("business failure rolls back; failed rollback destroys without masking the original error", async () => {
  const f = fixture({ rollback: async () => { throw new Error("rollback failed"); } });
  await assert.rejects(inTransaction(f.pool, async () => { throw new Error("business failed"); }), /business failed/u);
  assert.deepEqual(f.calls, ["beginTransaction", "destroy"]);
});

test("successful transactions commit exactly once and release the connection", async () => {
  const f = fixture();
  assert.equal(await inTransaction(f.pool, async db => { await db.execute("INSERT"); return 3; }), 3);
  assert.deepEqual(f.calls, ["beginTransaction", "execute", "commit", "release"]);
  assert.equal(f.pool.metrics().active, 0);
});
