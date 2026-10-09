import assert from "node:assert/strict";
import test from "node:test";
import { createCareerFormController } from "../../src/features/hr/career-form-controller.js";

const fields = [
  { name: "name", required: true, maxLength: 12 },
  { name: "date", required: true, type: "date" },
  { name: "code", required: true, maxLength: 12 },
  { name: "choice", required: true, options: [{ value: "yes" }] },
  { name: "readonly", required: false, readonly: true }
];
const steps = [{ fields: ["name", "date"] }, { fields: ["code", "choice"] }];
function setup(role = "hr") {
  const state = { signedIn: true, role, page: "career", user: { permissions: ["employees.manage"] },
    draft: {}, phase: "edit", error: "", step: 1 };
  let draws = 0;
  const controller = createCareerFormController({ state, draw: () => draws++, page: "career", fields, steps,
    draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step",
    now: () => new Date("2024-12-31T12:00:00.000Z") });
  return { state, controller, draws: () => draws };
}
const form = (values = {}) => ({ elements: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])) });

test("career form validates and merges one step at a time, retaining prior values", () => {
  const { state, controller } = setup();
  controller.next(form({ name: "Alice", date: "2024-02-30" }));
  assert.equal(state.step, 1);
  assert.equal(state.error, "civilStatusInvalid");
  controller.next(form({ name: "Alice", date: "2024-02-29", injected: "unsafe" }));
  assert.equal(state.step, 2);
  assert.deepEqual(state.draft, { name: "Alice", date: "2024-02-29" });
  controller.back();
  assert.equal(state.step, 1);
  assert.equal(state.draft.name, "Alice");
  controller.next(form({ name: "Alice", date: "2024-02-29" }));
  controller.next(form({ code: "000012", choice: "yes", readonly: "forged" }));
  assert.equal(state.phase, "review");
  assert.deepEqual(state.draft, { name: "Alice", date: "2024-02-29", code: "000012", choice: "yes" });
});

test("required step values block progress and review can be edited at a valid step", () => {
  const { state, controller } = setup();
  controller.next(form({ name: "Alice" }));
  assert.equal(state.step, 1);
  assert.equal(state.error, "civilStatusRequired");
  controller.edit(2);
  assert.equal(state.step, 1);
  controller.next(form({ name: "Alice", date: "2024-01-01" }));
  controller.next(form({ code: "A", choice: "yes" }));
  assert.equal(state.phase, "review");
  controller.back();
  assert.equal(state.step, 2);
  assert.equal(state.phase, "edit");
  controller.edit(1);
  assert.equal(state.step, 2);
  controller.next(form({ code: "A", choice: "yes" }));
  assert.equal(state.phase, "review");
  controller.edit(1);
  assert.equal(state.step, 1);
});

test("updateField only changes fields in the current step", () => {
  const { state, controller } = setup();
  controller.updateField("name", "Alice");
  controller.updateField("code", "forged-ahead");
  assert.deepEqual(state.draft, { name: "Alice" });
  controller.next(form({ name: "Alice", date: "2024-01-01" }));
  controller.updateField("name", "forged-behind");
  controller.updateField("code", "000012");
  assert.deepEqual(state.draft, { name: "Alice", date: "2024-01-01", code: "000012" });
});

test("clear resets all form keys and every other mutation requires the HR permission and page", () => {
  const { state, controller } = setup("employee");
  controller.updateField("name", "blocked");
  controller.next(form({ name: "blocked", date: "2024-01-01" }));
  assert.deepEqual(state.draft, {});
  assert.equal(state.phase, "edit");
  state.role = "hr";
  state.page = "elsewhere";
  controller.updateField("name", "blocked");
  state.page = "career";
  state.user.permissions = [];
  controller.updateField("name", "blocked");
  assert.deepEqual(state.draft, {});
  state.draft = { name: "discard" };
  state.phase = "review";
  state.error = "error";
  state.step = 2;
  controller.clear();
  assert.deepEqual(state.draft, {});
  assert.equal(state.phase, "edit");
  assert.equal(state.error, "");
  assert.equal(state.step, 1);
});

test("derived fields recompute from allowed inputs and reject forged values and extra keys", () => {
  const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
    draft: { readonly: "forged", extra: "private" }, phase: "edit", error: "", step: 1 };
  const controller = createCareerFormController({ state, draw() {}, page: "career", fields, steps,
    draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step",
    derive: draft => ({ readonly: draft.name ? draft.name.toUpperCase() : "", extra: "ignored", name: "overwritten" }) });
  controller.updateField("name", "Alice");
  assert.deepEqual(state.draft, { name: "Alice", readonly: "ALICE" });
  controller.updateField("readonly", "forged");
  assert.equal(state.draft.readonly, "ALICE");
  controller.next(form({ name: "Bob", date: "2024-01-01", readonly: "forged" }));
  assert.equal(state.draft.readonly, "BOB");
  controller.back();
  controller.updateField("name", "");
  assert.equal(state.draft.readonly, "", "Clearing an input removes its obsolete calculation");
  state.signedIn = false;
  state.draft.readonly = "unchanged";
  controller.refreshComputed();
  assert.equal(state.draft.readonly, "unchanged", "Unauthorized refresh cannot read or calculate draft data");
});

test("inspection permits browsing but Next and review reject incomplete or invalid values", () => {
  const { state, controller, draws } = setup();
  state.careerInspectionMode = true;
  controller.next(form({ name: "  <b>Alice</b>  ", date: "not-a-date", readonly: "forged", injected: "unsafe" }));
  assert.equal(state.step, 1);
  assert.equal(state.error, "civilStatusInvalid");
  assert.equal(state.draft.name, "<b>Alice</b>");
  assert.equal(state.draft.date, "not-a-date");
  assert.equal(Object.hasOwn(state.draft, "readonly"), false);
  assert.equal(Object.hasOwn(state.draft, "injected"), false);
  controller.inspectStep(2);
  assert.equal(state.step, 2);
  controller.next(form({ code: "A", choice: "unknown" }));
  assert.equal(state.phase, "edit");
  assert.equal(state.error, "civilStatusInvalid");
  assert.equal(draws(), 3);
});

test("inspection step navigation is bounded, HR-only, and can return to normal validation", () => {
  const { state, controller } = setup();
  state.careerInspectionMode = true;
  controller.inspectStep(2);
  assert.equal(state.step, 2);
  controller.inspectStep(3);
  assert.equal(state.step, 2);
  state.careerInspectionMode = false;
  controller.resetInspection();
  assert.equal(state.phase, "edit");
  assert.equal(state.step, 1);
  assert.equal(state.error, "");
  controller.next(form({ name: "Alice" }));
  assert.equal(state.step, 1);
  assert.equal(state.error, "civilStatusRequired");
});

test("career forms cannot be used while the career section is in list mode", () => {
  for (const careerSectionMode of ["list", "dossier"]) {
    const { state, controller } = setup();
    state.careerSectionMode = careerSectionMode;
    state.careerInspectionMode = true;
    controller.inspectStep(2);
    controller.next(form({ name: "Alice", date: "2024-01-01" }));
    assert.equal(state.step, 1);
    assert.equal(state.phase, "edit");
    assert.deepEqual(state.draft, {});
  }
});
