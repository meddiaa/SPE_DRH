import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { civilStatusFields, civilStatusGroups } from "../../src/features/hr/civil-status-fields.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { civilStatus } from "../../src/features/hr/civil-status-views.js";
import { getInitialFormReferenceCatalog } from "../../server/db/form-references.mjs";

const steps = civilStatusGroups.filter(group => group.id !== "code");
const formCatalog = getInitialFormReferenceCatalog();
const validDraft = () => Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
  field.options?.[0].value ?? (field.name.endsWith("Ar") ? "أمين" : field.name.endsWith("Latin") ? "Amine" :
    field.name === "nin" ? "000000000091230000" : field.name === "socialSecurityNumber" ? "75000000000001" :
      field.name === "phone" ? "0500000001" : field.type === "date" ? "1975-01-01" : field.type === "number" ? "0" : "Synthetic example")]));
const form = values => ({ elements: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }])) });
function setup(step = 1, overrides = {}) {
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus",
    careerSectionMode: "form", user: { permissions: ["employees.manage"] }, civilStatusStep: step,
    civilStatusDraft: validDraft(), careerWorkbookContext: { formReferences: formCatalog,
      formReferenceVersionId: formCatalog.versionId }, ...overrides };
  return { state, controller: createCivilStatusController({ state, draw() {}, now: () => new Date("2024-12-31T12:00:00.000Z") }) };
}

test("every Arabic and Latin name rejects wrong scripts, digits, controls and markup", () => {
  for (const field of civilStatusFields.filter(field => /(?:Ar|Latin)$/u.test(field.name))) {
    const step = steps.findIndex(group => group.fields.includes(field.name)) + 1;
    const invalidNames = field.name.endsWith("Ar")
      ? ["Amine", "أمين Amine", "أمين1", "١٢٣", "---", "أمين\u202e", "<b>أمين</b>"]
      : ["أمين", "Amine أمين", "Amine1", "---", "Amine\u202e", "<b>Amine</b>"];
    for (const value of invalidNames) {
      const { state, controller } = setup(step);
      controller.next(form({ ...validDraft(), [field.name]: value }));
      assert.equal(state.civilStatusStep, step, `${field.name} must block Next`);
      assert.equal(state.civilStatusPhase, "edit");
      assert.equal(state.civilStatusFieldErrors?.[field.name], "careerFormCheckField");
    }
  }
});

test("name validation accepts accents, Arabic diacritics and normal name separators", () => {
  for (const [firstNameAr, firstNameLatin] of [["مُحَمَّد عبد الرحمان", "Émilie Jean-Pierre"], ["أمين", "D’Angelo"], ["عـبد الله", "E\u0301milie"]]) {
    const { state, controller } = setup();
    controller.next(form({ ...validDraft(), firstNameAr, firstNameLatin }));
    assert.equal(state.civilStatusStep, 2);
    assert.deepEqual(state.civilStatusFieldErrors, {});
  }
});

test("NIN accepts exactly 18 ASCII digits and never repairs overlong identifiers", () => {
  for (const nin of ["1".repeat(17), "1".repeat(19), `${"1".repeat(17)}A`, "١".repeat(18), "1".repeat(9) + " " + "1".repeat(8), ` ${"1".repeat(18)}`, `${"1".repeat(18)} `]) {
    const { state, controller } = setup();
    controller.next(form({ ...validDraft(), nin }));
    assert.equal(state.civilStatusStep, 1);
    assert.equal(state.civilStatusFieldErrors?.nin, "careerFormCheckField");
    controller.next({ elements: {} });
    assert.equal(state.civilStatusStep, 1, "Retry must not validate a truncated identifier");
  }
  const { state, controller } = setup();
  controller.next(form(validDraft()));
  assert.equal(state.civilStatusStep, 2);
  assert.equal(state.civilStatusDraft.nin, "000000000091230000");
});

test("social security number must have 14 digits and match the birth-year prefix", () => {
  for (const socialSecurityNumber of ["7500000000000", "750000000000001", "7500000000000A", "74000000000001", "٧٥٠٠٠٠٠٠٠٠٠٠٠١", " 75000000000001", "75000000000001 "]) {
    const { state, controller } = setup(5);
    controller.next(form({ ...validDraft(), socialSecurityNumber }));
    assert.equal(state.civilStatusPhase, "edit");
    assert.equal(state.civilStatusStep, 5);
    assert.equal(state.civilStatusFieldErrors?.socialSecurityNumber, "careerFormCheckField");
  }
  for (const [birthDate, socialSecurityNumber] of [["1975-01-01", "75000000000001"], ["2004-02-29", "04000000000001"]]) {
    const { state, controller } = setup(5, { civilStatusDraft: { ...validDraft(), birthDate } });
    controller.next(form({ socialSecurityNumber, address: "Synthetic address", phone: "0500000001" }));
    assert.equal(state.civilStatusPhase, "review");
    assert.equal(state.civilStatusDraft.socialSecurityNumber, socialSecurityNumber);
  }
});

test("phone must have exactly ten ASCII digits beginning with 05, 06 or 07", () => {
  for (const phone of ["050000001", "05000000001", "0400000001", "0800000001", "0000000000", "050000000A", "+213500000001", "05 0000001", "٠٥٠٠٠٠٠٠٠١", " 0500000001", "0500000001 "]) {
    const { state, controller } = setup(5);
    controller.next(form({ ...validDraft(), phone }));
    assert.equal(state.civilStatusPhase, "edit");
    assert.equal(state.civilStatusStep, 5);
    assert.equal(state.civilStatusFieldErrors?.phone, "careerFormCheckField");
    controller.next({ elements: {} });
    assert.equal(state.civilStatusPhase, "edit", "Retry must not validate a trimmed or truncated phone");
  }
  for (const phone of ["0500000001", "0600000001", "0700000001"]) {
    const { state, controller } = setup(5);
    controller.next(form({ ...validDraft(), phone }));
    assert.equal(state.civilStatusPhase, "review");
    assert.equal(state.civilStatusDraft.phone, phone, "Preserve the leading zero");
  }
});

test("phone errors use the same generic feedback in French, English and Arabic", () => {
  for (const [lang, message] of [["fr", "Vérifiez ce champ."], ["en", "Please verify this field."], ["ar", "يرجى التحقق من هذا الحقل."]]) {
    const { state, controller } = setup(5, { lang });
    controller.next(form({ ...validDraft(), phone: "0400000001" }));
    const html = civilStatus(state);
    assert.match(html, /id="civil-status-phone"[^>]*aria-invalid="true"/u);
    assert.ok(html.includes(message));
    controller.updateField("phone", "0600000001");
    assert.equal(state.civilStatusFieldErrors?.phone, undefined);
  }
});

test("review rechecks previous steps and sends the user to the first invalid field", () => {
  const { state, controller } = setup(5, { civilStatusDraft: { ...validDraft(), familyNameAr: "Wrong script" } });
  controller.next(form(validDraft()));
  assert.equal(state.civilStatusPhase, "edit");
  assert.equal(state.civilStatusStep, 1);
  assert.equal(state.civilStatusFieldErrors?.familyNameAr, "careerFormCheckField");
  const changedBirth = setup(5, { civilStatusDraft: { ...validDraft(), birthDate: "2004-01-01" } });
  changedBirth.controller.next(form(validDraft()));
  assert.equal(changedBirth.state.civilStatusPhase, "edit");
  assert.equal(changedBirth.state.civilStatusFieldErrors?.socialSecurityNumber, "careerFormCheckField");
});

test("invalid birth wilaya clears dependent selections and keeps other valid birth fields", () => {
  const draft = validDraft();
  const { state, controller } = setup(2);
  controller.next(form({ ...draft, birthWilaya: "invalid-wilaya" }));
  assert.equal(state.civilStatusDraft.birthDate, draft.birthDate);
  assert.equal(state.civilStatusDraft.birthWilaya, "");
  assert.equal(state.civilStatusDraft.birthDaira, "");
  assert.equal(state.civilStatusDraft.birthCommune, "");
  assert.equal(state.civilStatusFieldErrors?.birthWilaya, "careerFormCheckField");
  assert.equal(state.civilStatusFieldErrors?.birthDaira, "careerFormCheckField");
  assert.equal(state.civilStatusFieldErrors?.birthCommune, "careerFormCheckField");
});

test("invalid fields have generic accessible feedback in all three languages", () => {
  for (const [lang, message] of [["fr", "Vérifiez ce champ."], ["en", "Please verify this field."], ["ar", "يرجى التحقق من هذا الحقل."]]) {
    const { state, controller } = setup(1, { lang });
    controller.next(form({ ...validDraft(), nin: "invalid" }));
    const html = civilStatus(state);
    assert.match(html, /id="civil-status-nin"[^>]*aria-invalid="true"/u);
    assert.ok(html.includes(message));
    assert.doesNotMatch(html, /exactly 18|exactement 18|18 digits|18 chiffres/u);
    controller.updateField("nin", validDraft().nin);
    assert.equal(state.civilStatusFieldErrors?.nin, undefined);
    controller.clear();
    assert.deepEqual(state.civilStatusFieldErrors, {});
  }
});

test("birth-act extraction explanation is absent from edit and review in all languages", () => {
  for (const lang of ["fr", "en", "ar"]) {
    const { state } = setup(2, { lang });
    for (const phase of ["edit", "review"]) {
      state.civilStatusPhase = phase;
      const html = civilStatus(state);
      assert.doesNotMatch(html, /positions 11|positions 11–14|11 à 14|11–14|المواضع من 11|civil-status-birthActNumber-calculation/u);
    }
  }
});

test("Next keeps the civil form on its current step until required values are valid", () => {
  const { state, controller } = setup(1);
  controller.next(form({ ...validDraft(), nin: "invalid" }));
  assert.equal(state.civilStatusStep, 1);
  assert.equal(state.civilStatusFieldErrors?.nin, "careerFormCheckField");
  assert.equal(controller.inspectStep, undefined);
});
