import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";

const context = { employeeId: 1, section: "civil", version: 1 };
const legacyKey = randomBytes(32).toString("base64");
const firstKey = randomBytes(32).toString("base64"), nextKey = randomBytes(32).toString("base64");
const base = { PERSONNEL_ENCRYPTION_KEY: legacyKey };
const env = active => ({ ...base, PERSONNEL_ACTIVE_KEY_ID: active,
  PERSONNEL_ENCRYPTION_KEYRING: JSON.stringify({ first: firstKey, next: nextKey }) });

test("rotated keys read legacy data and retain stable blind indexes", () => {
  const legacy = createPersonnelProtection(base), first = createPersonnelProtection(env("first"));
  const next = createPersonnelProtection(env("next"));
  const data = { surname: "Synthetic" };
  const old = legacy.encrypt(data, context), recent = first.encrypt(data, context), rotated = next.encrypt(data, context);
  assert.equal(JSON.parse(old).v, 1);
  assert.equal(JSON.parse(recent).kid, "first");
  assert.equal(JSON.parse(rotated).kid, "next");
  for (const envelope of [old, recent, rotated]) assert.deepEqual(next.decrypt(envelope, context), data);
  for (const instance of [first, next]) assert.deepEqual(instance.blindIndex("123456789012345678", "nin"), legacy.blindIndex("123456789012345678", "nin"));
  // Backup/key restoration: a fresh protection instance recovers old and new data.
  assert.deepEqual(createPersonnelProtection(JSON.parse(JSON.stringify(env("next")))).decrypt(rotated, context), data);
});

test("missing, renamed, swapped and context-mismatched keys fail closed", () => {
  const current = createPersonnelProtection(env("first"));
  const envelope = JSON.parse(current.encrypt({ secret: "synthetic" }, context));
  for (const changed of [{ ...envelope, kid: "absent" }, { ...envelope, kid: "next" }, { ...envelope, v: 1 }]) {
    assert.throws(() => current.decrypt(changed, context), /invalid|authenticated/u);
  }
  assert.throws(() => current.decrypt(envelope, { ...context, employeeId: 2 }), /authenticated/u);
  assert.throws(() => createPersonnelProtection(base).decrypt(envelope, context), /authenticated/u);
  assert.throws(() => createPersonnelProtection({ ...env("absent") }), /missing/u);
  assert.throws(() => createPersonnelProtection({ ...env("first"), PERSONNEL_ENCRYPTION_KEYRING: "private invalid input" }), /invalid/u);
});
