import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { civilStatusFields, civilStatusGroups } from "../../src/features/hr/civil-status-fields.js";
import { getInitialFormReferenceCatalog } from "../../server/db/form-references.mjs";

const formCatalog = getInitialFormReferenceCatalog();

const module = await import("../../src/features/hr/civil-status-controller.js").catch(() => ({}));

test("civil-status drafts and review stay restricted to authorized RH", () => {
  assert.equal(typeof module.createCivilStatusController, "function", "The scoped civil-status controller must exist");
  for (const role of ["employee", "admin", "hr"]) {
    const state = { ...structuredClone(initialState), signedIn: true, role, page: "careerCivilStatus",
      careerSectionMode: "form",
      user: { permissions: role === "hr" ? [] : ["employees.manage"] } };
    const controller = module.createCivilStatusController({ state, draw() {} });
    controller.updateField("firstNameAr", "private-name");
    controller.review({ elements: {} });
    assert.deepEqual(state.civilStatusDraft, {});
    assert.equal(state.civilStatusPhase, "edit");
  }
});

test("review requires every editable field, validates choices, and preserves identifier zeroes", () => {
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus",
    careerSectionMode: "form",
    user: { permissions: ["employees.manage"] },
    careerWorkbookContext: { formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId } };
  const controller = module.createCivilStatusController({ state, draw() {} });
  controller.review({ elements: {} });
  assert.equal(state.civilStatusPhase, "edit");
  assert.equal(state.civilStatusStep, 1);
  assert.equal(state.civilStatusError, "civilStatusRequired");
  const valuesFor = (names, overrides = {}) => Object.fromEntries(names.map(name => {
    const field = civilStatusFields.find(item => item.name === name);
    return [name, overrides[name] ?? field.options?.[0].value ?? (field.nameScript === "Arabic" ? "أمين" :
      field.name === "socialSecurityNumber" ? "90000000000001" : field.name === "phone" ? "0500000001" : field.type === "date" ? "1990-01-01" : field.type === "number" ? "0" : "Example")];
  }));
  const submit = values => controller.next({ elements: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }])) });
  submit(valuesFor(civilStatusGroups[0].fields, { nin: "001234567890123456" }));
  assert.equal(state.civilStatusStep, 2);
  submit(valuesFor(civilStatusGroups[1].fields, { birthDate: "1990-02-30" }));
  assert.equal(state.civilStatusPhase, "edit");
  assert.equal(state.civilStatusError, "civilStatusInvalid");
  submit(valuesFor(civilStatusGroups[1].fields, { birthDate: "1990-01-01" }));
  submit(valuesFor(civilStatusGroups[2].fields));
  submit(valuesFor(civilStatusGroups[3].fields, { gender: "forged-choice" }));
  assert.equal(state.civilStatusError, "civilStatusInvalid");
  submit(valuesFor(civilStatusGroups[3].fields));
  submit(valuesFor(civilStatusGroups[4].fields));
  assert.equal(state.civilStatusPhase, "review");
  assert.equal(state.civilStatusStep, 5);
  assert.equal(state.civilStatusDraft.nin, "001234567890123456");
  assert.equal(state.civilStatusDraft.internalCode, "", "No code is assigned without an official database sequence");
  controller.updateField("firstNameAr", "cannot-edit-review");
  assert.equal(state.civilStatusDraft.firstNameAr, "أمين");
  controller.edit();
  assert.equal(state.civilStatusPhase, "edit");
});

test("civil-status fields remain editable across languages and clear on leaving the form", () => {
  assert.equal(typeof module.createCivilStatusController, "function");
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus",
    careerSectionMode: "form",
    user: { permissions: ["employees.manage"] },
    careerWorkbookContext: { formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId } };
  const controller = module.createCivilStatusController({ state, draw() {} });
  controller.updateField("firstNameAr", "draft-only-name");
  controller.updateField("unknown", "injected-field");
  state.lang = "ar";
  assert.equal(state.civilStatusDraft.firstNameAr, "draft-only-name");
  assert.ok(!Object.hasOwn(state.civilStatusDraft, "unknown"));
  controller.clear();
  assert.deepEqual(state.civilStatusDraft, {});
  assert.equal(state.civilStatusPhase, "edit");
});

test("an existing internal code is inherited without truncation and cannot be replaced by input", () => {
  const internalCode = "0".repeat(64);
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus",
    careerSectionMode: "form",
    user: { permissions: ["employees.manage"] }, careerWorkbookContext: { employeeId: 23, internalCode,
      formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId } };
  const controller = module.createCivilStatusController({ state, draw() {} });
  controller.refreshComputed();
  assert.equal(state.civilStatusDraft.internalCode, internalCode);
  controller.updateField("internalCode", "FORGED");
  assert.equal(state.civilStatusDraft.internalCode, internalCode);
});
