import assert from "node:assert/strict";
import test from "node:test";
import { setRequestFailureHandler } from "../../src/api/request.js";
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

const nin = "001234567890123456";
const identity = {
  nin, firstNameAr: "أمينة", familyNameAr: "اختبار", firstNameLatin: "Amina", familyNameLatin: "Test",
  birthDate: "1990-01-01", birthPlace: "Adrar", birthDateEstimated: "لا", fatherFirstNameAr: "محمد",
  birthRegistryCommuneCode: "0042"
};
const jsonResponse = (status, body) => new Response(JSON.stringify(body),
  { status, headers: { "Content-Type": "application/json" } });
const fields = values => ({ elements: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }])) });

function registryForm(overrides = {}) {
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus",
    careerSectionMode: "form", careerRecordMode: "create", csrfToken: "synthetic-csrf",
    user: { id: 38, permissions: ["employees.manage"] },
    careerWorkbookContext: { formReferences: formCatalog, civilRegistryRequired: true }, ...overrides };
  return { state, controller: module.createCivilStatusController({ state, draw() {} }) };
}

test("a registry lookup fills only approved values and protects them during wizard validation", async t => {
  const { state, controller } = registryForm();
  const fetch = t.mock.method(globalThis, "fetch", async () => jsonResponse(200, {
    identity: { ...identity, internalCode: "outside-lookup-contract" }, proof: "synthetic-proof"
  }));

  await controller.lookupRegistry(fields({ nin }));

  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, "/api/hr/civil-registry/lookup");
  assert.equal(options.headers["X-CSRF-Token"], "synthetic-csrf");
  assert.equal(options.method, "POST");
  assert.equal(options.cache, "no-store");
  assert.deepEqual(JSON.parse(options.body), { nin });
  for (const [name, value] of Object.entries(identity)) assert.equal(state.civilStatusDraft[name], value);
  assert.equal(state.civilStatusDraft.internalCode, "");
  controller.updateField("firstNameLatin", "Other");
  controller.next(fields({ ...identity, nin: "770000000000000000", firstNameLatin: "Other" }));
  assert.equal(state.civilStatusStep, 2);
  assert.equal(state.civilStatusDraft.nin, nin);
  assert.equal(state.civilStatusDraft.firstNameLatin, "Amina");
  controller.updateField("birthRegistryCommuneCode", "9999");
  controller.next(fields({ birthPlace: "Other place", birthDateEstimated: "نعم" }));
  assert.equal(state.civilStatusStep, 3);
  assert.equal(state.civilStatusDraft.birthPlace, "Adrar");
  assert.equal(state.civilStatusDraft.birthDateEstimated, "لا");
  assert.equal(state.civilStatusDraft.birthRegistryCommuneCode, "0042");
  controller.updateField("fatherFirstNameAr", "علي");
  controller.updateField("motherFirstNameAr", "فاطمة");
  assert.equal(state.civilStatusDraft.fatherFirstNameAr, "محمد");
  assert.equal(state.civilStatusDraft.motherFirstNameAr, "فاطمة");
});

test("a new registry form requires a verified NIN and distinguishes only a confirmed no-match", async t => {
  const { state, controller } = registryForm();
  const failures = [];
  setRequestFailureHandler(failure => failures.push(failure));
  t.after(() => setRequestFailureHandler(null));
  const fetch = t.mock.method(globalThis, "fetch", async () => jsonResponse(404, { error: "CIVIL_REGISTRY_NOT_FOUND" }));

  controller.next(fields(identity));
  assert.equal(state.civilStatusStep, 1);
  assert.equal(state.civilStatusRegistry?.status, "required");
  await controller.lookupRegistry(fields({ nin: "123" }));
  assert.equal(state.civilStatusRegistry?.status, "invalid");
  assert.equal(fetch.mock.callCount(), 0);

  await controller.lookupRegistry(fields({ nin }));
  assert.equal(state.civilStatusRegistry?.status, "notFound");
  assert.equal(state.civilStatusDraft.firstNameLatin, undefined);
  fetch.mock.mockImplementationOnce(async () => jsonResponse(404, { error: "Not found" }));
  await controller.lookupRegistry(fields({ nin }));
  assert.equal(state.civilStatusRegistry?.status, "unavailable");
  assert.deepEqual(failures, [], "the form owns lookup feedback");
});

test("a required repeat lookup keeps a previously verified draft bound to the same NIN", async t => {
  const { state, controller } = registryForm();
  const fetch = t.mock.method(globalThis, "fetch", async () => jsonResponse(200, { identity, proof: "synthetic-proof" }));
  await controller.lookupRegistry(fields({ nin }));
  state.civilStatusDraft.address = "Synthetic address";
  controller.requireRegistryLookup();
  assert.equal(controller.lookupProof(), null);
  controller.updateField("nin", "770000000000000000");
  assert.equal(state.civilStatusDraft.nin, nin);
  await controller.lookupRegistry(fields({ nin: "770000000000000000" }));
  assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body), { nin });
  assert.equal(state.civilStatusDraft.address, "Synthetic address");
});

test("late registry results cannot fill a different NIN, record, draft or account", async t => {
  const changes = {
    "NIN changed and restored": (_state, controller) => {
      controller.updateField("nin", "770000000000000000");
      controller.updateField("nin", nin);
    },
    "selected record changed": state => { state.careerSelectedEmployeeId = "54"; },
    "new draft opened": state => { state.careerWorkbookContext = { ...state.careerWorkbookContext }; },
    "account changed": state => { state.authEpoch += 1; state.user = { ...state.user, id: 39 }; },
    "form closed": (_state, controller) => controller.clear()
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, async subtest => {
    const { state, controller } = registryForm();
    let resolve;
    subtest.mock.method(globalThis, "fetch", () => new Promise(complete => { resolve = complete; }));
    const pending = controller.lookupRegistry(fields({ nin }));
    change(state, controller);
    resolve(jsonResponse(200, { identity, proof: "stale-proof" }));
    await pending;
    assert.equal(state.civilStatusDraft.firstNameAr, undefined);
    assert.equal(controller.lookupProof(), null);
  });
});
