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

test("Next rejects invalid fields and preserves normal step validation", () => {
  const { state, controller, draws } = setup();
  controller.next(form({ name: "  <b>Alice</b>  ", date: "not-a-date", readonly: "forged", injected: "unsafe" }));
  assert.equal(state.step, 1);
  assert.equal(state.error, "civilStatusInvalid");
  assert.equal(state.draft.name, "<b>Alice</b>");
  assert.equal(state.draft.date, "", "an invalid editable field is cleared after validation");
  assert.equal(state.errorFields.date, "careerFormCheckField");
  assert.equal(Object.hasOwn(state.draft, "readonly"), false);
  assert.equal(Object.hasOwn(state.draft, "injected"), false);
  controller.next(form({ name: "Alice", date: "2024-01-01" }));
  assert.equal(state.step, 2);
  controller.next(form({ code: "A", choice: "unknown" }));
  assert.equal(state.phase, "edit");
  assert.equal(state.error, "civilStatusInvalid");
  assert.equal(state.step, 2);
  assert.equal(draws(), 3);
});

test("field errors clear when the invalid field is corrected", () => {
  const { state, controller } = setup();
  controller.next(form({ name: "Alice", date: "not-a-date" }));
  assert.equal(state.errorFields.date, "careerFormCheckField");
  controller.next(form({ name: "Alice", date: "2024-01-01" }));
  assert.equal(state.errorFields.date, undefined);
  assert.equal(state.step, 2);
});

test("Next keeps valid sibling values while clearing only invalid editable values", () => {
  const { state, controller } = setup();
  controller.next(form({ name: "Alice", date: "2024-02-30" }));
  assert.deepEqual(state.draft, { name: "Alice", date: "" });
  assert.deepEqual(state.errorFields, { date: "careerFormCheckField" });
});

test("save validation clears invalid values and recalculates readonly values from the remaining draft", () => {
  const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
    draft: { name: "0123456789012", date: "2024-01-01", code: "A", choice: "yes", readonly: "forged" },
    phase: "review", error: "", step: 2 };
  const controller = createCareerFormController({ state, draw() {}, page: "career", fields, steps,
    draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step",
    derive: draft => ({ readonly: draft.name ? draft.name.toUpperCase() : "" }) });
  assert.equal(controller.validate(), false);
  assert.equal(state.draft.name, "");
  assert.equal(state.draft.date, "2024-01-01");
  assert.equal(state.draft.readonly, "");
  assert.deepEqual(state.errorFields, { name: "careerFormCheckField" });
});

test("an empty required number stays empty instead of being coerced to zero", () => {
  const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
    draft: {}, phase: "edit", error: "", step: 1 };
  const controller = createCareerFormController({ state, draw() {}, page: "career",
    fields: [{ name: "count", required: true, type: "number" }], steps: [{ fields: ["count"] }],
    draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step" });
  controller.next(form({ count: "" }));
  assert.equal(state.draft.count, "");
  assert.equal(state.errorFields.count, "careerFormCheckField");
});

test("back captures mounted values before moving to the previous step", () => {
  const { state, controller } = setup();
  controller.next(form({ name: "Alice", date: "2024-01-01" }));
  controller.back(form({ code: "B", choice: "yes" }));
  assert.equal(state.step, 1);
  assert.equal(state.draft.code, "B");
  assert.equal(state.draft.name, "Alice");
});

test("server field errors clear only allowlisted editable fields and preserve other draft values", () => {
  const { state, controller } = setup();
  state.draft = { name: "Alice", date: "2024-01-01", code: "A", choice: "yes" };
  assert.equal(controller.applyFieldErrors(["code", "readonly", "unknown"]), true);
  assert.equal(state.draft.code, "");
  assert.equal(state.draft.name, "Alice");
  assert.equal(state.draft.date, "2024-01-01");
  assert.equal(state.errorFields.code, "careerFormCheckField");
  assert.equal(Object.hasOwn(state.errorFields, "readonly"), false);
  assert.equal(state.step, 2);
});

test("optional invalid values stay flagged after clearing until the user intentionally leaves them empty", () => {
  const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
    draft: {}, phase: "edit", error: "", step: 1 };
  const controller = createCareerFormController({ state, draw() {}, page: "career",
    fields: [{ name: "note", required: false, type: "text" }], steps: [{ fields: ["note"] }],
    draftKey: "draft", phaseKey: "phase", errorKey: "error", stepKey: "step" });
  controller.next(form({ note: "<bad>" }));
  assert.equal(state.phase, "edit");
  assert.equal(state.draft.note, "");
  assert.equal(state.errorFields.note, "careerFormCheckField");
  controller.next(form({ note: "" }));
  assert.equal(state.phase, "review");
  assert.equal(state.errorFields.note, undefined);
});

test("free text fields reject server-forbidden markup, controls, format and line separators", () => {
  const fields = ["text", "textarea", "tel"].map((type, index) => ({
    name: `value${index}`, type, required: false, maxLength: 80
  }));
  const unsafe = ["<tag>", "a\u0001b", "a\u200eb", "a\u2028b", "a\u2029b"];
  for (const [index, value] of unsafe.entries()) {
    const state = { signedIn: true, role: "hr", page: "career", user: { permissions: ["employees.manage"] },
      draft: {}, phase: "edit", error: "", step: 1 };
    const controller = createCareerFormController({ state, draw() {}, page: "career", fields,
      steps: [{ fields: fields.map(field => field.name) }], draftKey: "draft", phaseKey: "phase",
      errorKey: "error", stepKey: "step" });
    const values = Object.fromEntries(fields.map((field, fieldIndex) => [field.name, fieldIndex === index % fields.length ? value : "safe"]));
    controller.next(form(values));
    assert.equal(state.phase, "edit", `unsafe value ${JSON.stringify(value)} must block review`);
    assert.equal(state.draft[fields[index % fields.length].name], "");
    assert.equal(state.errorFields[fields[index % fields.length].name], "careerFormCheckField");
  }
});

test("capture truncates overlong mounted input to an invalid sentinel instead of retaining stale draft data", () => {
  const { state, controller } = setup();
  controller.updateField("name", "Alice");
  controller.updateField("name", "x".repeat(1000));
  assert.equal(state.draft.name.length, 13, "input events retain a bounded invalid sentinel");
  assert.equal(controller.validate(), false);
  assert.equal(state.draft.name, "");

  state.phase = "edit";
  state.step = 1;
  controller.updateField("name", "Alice");
  controller.capture(form({ name: "x".repeat(1000) }));
  assert.equal(state.draft.name.length, 13);
  assert.equal(controller.validate(), false);
  assert.equal(state.draft.name, "");
  assert.equal(state.errorFields.name, "careerFormCheckField");
});

test("edit-phase validation does not trust a stale draft when an active control is missing", () => {
  const { state, controller } = setup();
  state.draft = { name: "Alice", date: "2024-01-01" };
  assert.equal(controller.validate(form({ name: "Alice" })), false);
  assert.equal(state.draft.date, "");
  assert.equal(state.errorFields.date, "careerFormCheckField");
});

test("capture ignores null and non-form focus stubs without clearing the draft", () => {
  const { state, controller } = setup();
  state.draft = { name: "Alice", date: "2024-01-01" };
  controller.capture(null);
  controller.capture({ focus() {} });
  assert.deepEqual(state.draft, { name: "Alice", date: "2024-01-01" });
});

test("review editing is bounded and returns to ordinary Next validation", () => {
  const { state, controller } = setup();
  controller.next(form({ name: "Alice", date: "2024-01-01" }));
  controller.next(form({ code: "A", choice: "yes" }));
  assert.equal(state.phase, "review");
  controller.edit(2);
  assert.equal(state.step, 2);
  controller.edit(3);
  assert.equal(state.step, 2);
  controller.updateField("choice", "");
  controller.next(form({ code: "A", choice: "" }));
  assert.equal(state.step, 2);
  assert.equal(state.error, "civilStatusRequired");
});

test("career forms cannot be used while the career section is in list mode", () => {
  for (const careerSectionMode of ["list", "dossier"]) {
    const { state, controller } = setup();
    state.careerSectionMode = careerSectionMode;
    controller.next(form({ name: "Alice", date: "2024-01-01" }));
    assert.equal(state.step, 1);
    assert.equal(state.phase, "edit");
    assert.deepEqual(state.draft, {});
  }
});
