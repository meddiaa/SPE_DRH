import assert from "node:assert/strict";
import test from "node:test";
import { careerFormHasUnsavedChanges, createCareerActionConfirmation } from "../../src/features/hr/career-action-confirmation.js";

function setup(overrides = {}) {
  const state = { careerActionConfirmation: null };
  const calls = [];
  let context = { page: "careerCivilStatus", employeeId: "42", role: "hr", authEpoch: 3 };
  let allowed = true;
  let dirty = true;
  let captured = false;
  const controller = createCareerActionConfirmation({
    state,
    draw: () => calls.push("draw"),
    canConfirm: () => allowed,
    captureDraft: () => { captured = true; calls.push("capture"); },
    isDirty: () => dirty,
    getContext: () => context,
    execute: (kind, payload) => calls.push([kind, payload])
  });
  return {
    state, calls, controller,
    setAllowed(value) { allowed = value; },
    setDirty(value) { dirty = value; },
    setContext(value) { context = value; },
    wasCaptured() { return captured; }
  };
}

test("discard confirmation captures the live draft before deciding and cancel preserves it", () => {
  const fixture = setup();

  fixture.controller.request("discard", { action: "navigate", page: "dashboard" });

  assert.equal(fixture.wasCaptured(), true);
  assert.equal(fixture.state.careerActionConfirmation.kind, "discard");
  assert.deepEqual(fixture.calls, ["capture", "draw"]);
  fixture.controller.cancel();
  assert.equal(fixture.state.careerActionConfirmation, null);
  assert.deepEqual(fixture.calls, ["capture", "draw", "draw"]);
});

test("confirmed action executes once and harmless clean navigation runs without a popup", () => {
  const fixture = setup();
  const action = { action: "close" };

  fixture.controller.request("discard", action);
  fixture.controller.confirm();
  fixture.controller.confirm();

  assert.equal(fixture.calls.filter(call => Array.isArray(call)).length, 1);
  assert.deepEqual(fixture.calls.find(Array.isArray), ["discard", action]);

  fixture.calls.length = 0;
  fixture.setDirty(false);
  fixture.controller.request("discard", action);
  assert.equal(fixture.state.careerActionConfirmation, null);
  assert.deepEqual(fixture.calls, ["capture", ["discard", action]]);
});

test("edit confirmation gates the phase-changing edit action", () => {
  const fixture = setup();
  fixture.controller.request("edit", { action: "edit", step: 2 });

  assert.equal(fixture.state.careerActionConfirmation.kind, "edit");
  assert.equal(fixture.calls.some(Array.isArray), false);
  fixture.controller.confirm();
  assert.deepEqual(fixture.calls.find(Array.isArray), ["edit", { action: "edit", step: 2 }]);
});

test("stale context or lost authorization invalidates the pending callback", () => {
  for (const change of [
    fixture => fixture.setContext({ page: "careerCivilStatus", employeeId: "99", role: "hr", authEpoch: 3 }),
    fixture => fixture.setAllowed(false)
  ]) {
    const fixture = setup();
    fixture.controller.request("discard", { action: "navigate", page: "dashboard" });
    change(fixture);
    fixture.controller.confirm();
    assert.equal(fixture.calls.some(Array.isArray), false);
    assert.equal(fixture.state.careerActionConfirmation, null);
  }
});

test("unauthorized requests do not capture or open a confirmation", () => {
  const fixture = setup();
  fixture.setAllowed(false);

  fixture.controller.request("edit", { action: "edit", step: 1 });

  assert.equal(fixture.wasCaptured(), false);
  assert.equal(fixture.state.careerActionConfirmation, null);
  assert.deepEqual(fixture.calls, []);
});

test("dirty detection compares normalized editable values with the loaded baseline", () => {
  const state = {
    page: "careerCivilStatus", careerSectionMode: "form", presentationMode: false,
    careerSelectedEmployeeId: "42", careerRecordVersion: 2,
    careerActionBaseline: { page: "careerCivilStatus", employeeId: "42", recordVersion: 2,
      data: { firstNameLatin: "Nadia" } },
    civilStatusDraft: { firstNameLatin: " Nadia ", age: "999" }
  };
  assert.equal(careerFormHasUnsavedChanges(state), false, "trimmed values matching the loaded draft are clean");
  state.civilStatusDraft.firstNameLatin = "Nadia B";
  assert.equal(careerFormHasUnsavedChanges(state), true);
});

test("new presentation forms compare against an empty baseline and ignore calculated fields", () => {
  const state = { page: "careerCivilStatus", careerSectionMode: "form", presentationMode: true,
    civilStatusDraft: { age: "999", firstNameLatin: "" } };
  assert.equal(careerFormHasUnsavedChanges(state), false);
  state.civilStatusDraft.firstNameLatin = "Samira";
  assert.equal(careerFormHasUnsavedChanges(state), true);
});


test("a second request cannot replace an open confirmation action", () => {
  const fixture = setup();
  fixture.controller.request("discard", { action: "close" });
  assert.equal(fixture.controller.request("discard", { action: "navigate", page: "dashboard" }), false);
  fixture.controller.confirm();
  assert.deepEqual(fixture.calls.filter(Array.isArray), [["discard", { action: "close" }]]);
});
