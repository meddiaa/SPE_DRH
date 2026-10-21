import assert from "node:assert/strict";
import test from "node:test";
import { mutationAuthorizer } from "../server/lib/authorization.mjs";

const token = "a".repeat(43);
const current = { session: { userId: 4, employeeId: 7, csrfToken: token, user: { role: "hr" } } };
const request = { headers: { "x-csrf-token": token } };

test("mutation authorization re-reads the session on the transaction connection", async () => {
  const connection = {};
  const auth = { async getSession(received, db, options) {
    assert.equal(received, request); assert.equal(db, connection); assert.deepEqual(options, { lock: true }); return current;
  }, hasPermission: (_, permission) => permission === "employees.manage" };
  assert.equal(await mutationAuthorizer(auth, request, current, "employees.manage")(connection), true);
});

for (const [name, fresh] of [
  ["revoked session", null],
  ["different actor", { session: { ...current.session, userId: 5 } }],
  ["changed employee linkage", { session: { ...current.session, employeeId: 8 } }],
  ["changed role", { session: { ...current.session, user: { role: "admin" } } }],
  ["rotated CSRF token", { session: { ...current.session, csrfToken: "b".repeat(43) } }]
]) test(`mutation authorization rejects ${name}`, async () => {
  const auth = { async getSession() { return fresh; }, hasPermission: () => true };
  assert.equal(await mutationAuthorizer(auth, request, current, "employees.manage")({}), false);
});

test("mutation authorization rejects a revoked permission", async () => {
  const auth = { async getSession() { return current; }, hasPermission: () => false };
  assert.equal(await mutationAuthorizer(auth, request, current, "employees.manage")({}), false);
});

test("mutation authorization rejects a different session key", async () => {
  const original = { ...current, key: "original" };
  const auth = { async getSession() { return { ...current, key: "replacement" }; }, hasPermission: () => true };
  assert.equal(await mutationAuthorizer(auth, request, original, "employees.manage")({}), false);
});

test("mutation authorization requires every permission for an export", async () => {
  const auth = { async getSession() { return current; }, hasPermission: (_, permission) => permission === "employees.view" };
  assert.equal(await mutationAuthorizer(auth, request, current, ["employees.view", "employees.export"])({}), false);
});
