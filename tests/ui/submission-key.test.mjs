import assert from "node:assert/strict";
import { test } from "node:test";
import { createSubmissionKey } from "../../src/api/submission-key.js";
import { createDocumentController } from "../../src/features/documents/controller.js";
import { state as initialState } from "../../src/app/state.js";

test("submission keys survive retries and change with the actor, form flow or payload", () => {
  const keyFor = createSubmissionKey();
  const first = keyFor([1, 2], { typeId: "workVisaAttestation" });
  assert.match(first, /^[0-9a-f-]{36}$/u);
  assert.equal(keyFor([1, 2], { typeId: "workVisaAttestation" }), first);
  const changed = keyFor([1, 2], { typeId: "employmentDeclaration" });
  assert.notEqual(changed, first);
  assert.notEqual(keyFor([1, 3], { typeId: "employmentDeclaration" }), changed);
  const afterFlow = keyFor([1, 3], { typeId: "employmentDeclaration" });
  assert.notEqual(keyFor([2, 3], { typeId: "employmentDeclaration" }), afterFlow);
});

test("a document retry sends the same operation key after a lost response", async t => {
  const state = { ...structuredClone(initialState), signedIn: true, role: "employee", page: "newRequest", step: 2,
    user: { permissions: ["requests.create"] }, csrfToken: "test-token" };
  const keys = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    keys.push(options.headers["Idempotency-Key"]);
    if (keys.length === 1) throw new Error("Synthetic lost response");
    return { ok: true, status: 200, headers: { get: () => "application/json" },
      json: async () => ({ request: { id: 17, employee: "self" } }) };
  });
  const controller = createDocumentController({ state, draw() {}, flash() {} });
  await controller.submitRequest("workVisaAttestation");
  assert.equal(state.step, 2);
  await controller.submitRequest("workVisaAttestation");
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(state.step, 3);
  assert.equal(state.requests.length, 1);
});
