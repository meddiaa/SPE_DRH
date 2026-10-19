import assert from "node:assert/strict";
import test from "node:test";
import { createActionConfirmation, actionConfirmationView } from "../../src/ui/action-confirmation.js";

function setup(context = { authEpoch: 2, userId: 8, role: "hr", page: "careerCivilStatus", version: 4 }) {
  const state = { lang: "en", actionConfirmation: null };
  const calls = { draws: 0, restores: 0, executions: [] };
  const controller = createActionConfirmation({
    state,
    draw: () => calls.draws++,
    getContext: () => context,
    execute: async (...args) => calls.executions.push(args),
    restoreFocus: () => calls.restores++
  });
  return { state, calls, controller, context };
}

test("confirmation captures its context and dispatches its payload only after confirmation", async () => {
  const { state, calls, controller, context } = setup();
  const payload = { action: "submit", dataset: { page: "myRequests" } };
  assert.equal(controller.request("submit", payload), true);
  assert.deepEqual(state.actionConfirmation, { kind: "submit" });
  assert.equal(calls.draws, 1);
  context.page = "changed after opening";
  context.page = "careerCivilStatus";
  assert.equal(await controller.confirm(), true);
  assert.deepEqual(calls.executions, [[payload, { kind: "submit", context: {
    authEpoch: 2, userId: 8, role: "hr", page: "careerCivilStatus", version: 4
  } }]]);
  assert.equal(state.actionConfirmation, null);
  assert.equal(calls.restores, 0, "successful confirmation lets the executed action choose focus");
});

test("stale context, cancellation, invalidation, and duplicate requests never dispatch", async () => {
  const stale = setup();
  stale.controller.request("discard", { action: "navigate" });
  stale.context.authEpoch++;
  assert.equal(await stale.controller.confirm(), false);
  assert.deepEqual(stale.calls.executions, []);
  assert.equal(stale.state.actionConfirmation, null);

  const cancelled = setup();
  assert.equal(cancelled.controller.request("back", { action: "page-return" }), true);
  assert.equal(cancelled.controller.request("logout", { action: "sign-out" }), false);
  assert.equal(cancelled.controller.cancel(), true);
  assert.equal(await cancelled.controller.confirm(), false);
  assert.equal(cancelled.calls.restores, 1);

  const invalidated = setup();
  invalidated.controller.request("logout", { action: "sign-out" });
  assert.equal(invalidated.controller.invalidate(), true);
  assert.equal(invalidated.state.actionConfirmation, null);
  assert.equal(await invalidated.controller.confirm(), false);
});

test("dialog copy and confirm/cancel semantics are localized for all supported kinds", () => {
  for (const lang of ["fr", "en", "ar"]) for (const kind of ["submit", "back", "discard", "logout", "edit"]) {
    const html = actionConfirmationView({ lang, actionConfirmation: { kind } });
    assert.match(html, /role="dialog" aria-modal="true"/u);
    assert.match(html, /data-action="action-confirm"/u);
    assert.match(html, /data-action="action-cancel"/u);
    assert.match(html, /lang="(?:fr|en|ar)"/u);
    if (kind === "discard") assert.match(html, /button--danger" data-action="action-confirm" data-kind="discard"/u);
    else assert.match(html, /button--success" data-action="action-confirm"/u);
  }
  assert.equal(actionConfirmationView({ lang: "en", actionConfirmation: null }), "");
});
