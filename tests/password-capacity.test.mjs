import assert from "node:assert/strict";
import test from "node:test";
import { createPasswordHasher } from "../server/lib/crypto.mjs";

test("login burst waiting is bounded without increasing concurrent scrypt memory or reducing cost", async () => {
  const callbacks = [];
  const hash = createPasswordHasher({ derive(password, salt, length, options, callback) {
    assert.equal(options.N, 2 ** 17); assert.equal(length, 64);
    callbacks.push(callback);
  } });
  const jobs = Array.from({ length: 35 }, () => hash("synthetic", Buffer.alloc(16)).then(() => "ok", error => error.code));
  assert.equal(callbacks.length, 2);
  for (let i = 0; i < 34; i++) { callbacks[i](null, Buffer.alloc(64)); await Promise.resolve(); }
  assert.equal((await Promise.all(jobs)).filter(value => value === "ok").length, 34);
  assert.equal(await jobs[34], "AUTH_BUSY");
});

test("expired queued passwords are removed and never reach the hasher", async () => {
  const callbacks = [];
  const hash = createPasswordHasher({ queueTimeoutMs: 10, derive(...args) { callbacks.push(args.at(-1)); } });
  const first = hash("a", Buffer.alloc(16)), second = hash("b", Buffer.alloc(16));
  await assert.rejects(hash("expired", Buffer.alloc(16)), { code: "AUTH_BUSY" });
  callbacks[0](null, Buffer.alloc(64)); callbacks[1](null, Buffer.alloc(64));
  await Promise.all([first, second]);
  assert.equal(callbacks.length, 2);
});
