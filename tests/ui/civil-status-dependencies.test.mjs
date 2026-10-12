import assert from "node:assert/strict";
import { test } from "node:test";
import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { civilStatus } from "../../src/features/hr/civil-status-views.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { validateCareerRecord } from "../../server/lib/career-record-validation.mjs";
import { getInitialFormReferenceCatalog } from "../../server/db/form-references.mjs";

const formCatalog = getInitialFormReferenceCatalog();
const maritalOptions = civilStatusFields.find(field => field.name === "maritalStatus").options;
const wilaya = formCatalog.geography.wilayas[0].value;
const daira = formCatalog.geography.dairasByWilaya[wilaya][0].value;
const commune = formCatalog.geography.communesByWilayaAndDaira[wilaya][daira][0].value;

const stateFor = (draft = {}, step = 4, lang = "fr") => ({ signedIn: true, role: "hr", page: "careerCivilStatus",
  lang, user: { permissions: ["employees.manage"] }, careerSectionMode: "form", civilStatusPhase: "edit",
  civilStatusStep: step, civilStatusDraft: draft, civilStatusFieldErrors: {},
  careerWorkbookContext: { formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId } });

function validData() {
  const data = Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
    field.name === "nin" ? "123456789012345678" : field.name === "socialSecurityNumber" ? "90000000000001" :
    field.name === "phone" ? "0500000001" : field.nameScript === "Arabic" ? "أمين" : field.nameScript === "Latin" ? "Amine" :
    field.options?.[0]?.value ?? (field.type === "date" ? "1990-01-01" : field.type === "number" ? "0" : "Example")]));
  return { ...data, birthWilaya: "أدرار", birthDaira: "أدرار", birthCommune: "أدرار", maritalStatus: "متزوج", childrenCount: "2" };
}

test("both single statuses disable children in FR/EN/AR and remove required validation", () => {
  for (const maritalStatus of ["أعزب", "عزباء"]) for (const lang of ["fr", "en", "ar"]) {
    const html = civilStatus(stateFor({ maritalStatus, childrenCount: "0" }, 4, lang));
    const input = html.match(/<input[^>]*id="civil-status-childrenCount"[^>]*>/u)?.[0];
    assert.ok(input);
    assert.match(input, / disabled/u);
    assert.doesNotMatch(input, / required/u);
  }
});

test("switching to single clears old children, rejects edits and permits Next without that field", () => {
  const state = stateFor({ maritalStatus: "متزوج", childrenCount: "3", gender: "ذكر" });
  const controller = createCivilStatusController({ state, draw() {} });
  controller.updateField("maritalStatus", "أعزب");
  assert.equal(state.civilStatusDraft.childrenCount, "0");
  controller.updateField("childrenCount", "5");
  assert.equal(state.civilStatusDraft.childrenCount, "0");
  controller.next({ elements: { maritalStatus: { value: "أعزب" }, gender: { value: "ذكر" } } });
  assert.equal(state.civilStatusStep, 5);
  assert.equal(state.civilStatusError, "");
  state.civilStatusStep = 4;
  controller.updateField("maritalStatus", "متزوج");
  controller.updateField("childrenCount", "2");
  assert.equal(state.civilStatusDraft.childrenCount, "2");
});

test("birth dropdowns are dependent and parent changes clear stale selections", () => {
  const state = stateFor({ birthWilaya: "أدرار", birthDaira: "أدرار", birthCommune: "أدرار" }, 2);
  const controller = createCivilStatusController({ state, draw() {} });
  const html = civilStatus(state);
  assert.match(html, /<select[^>]*id="civil-status-birthDaira"/u);
  assert.match(html, /<select[^>]*id="civil-status-birthCommune"/u);
  controller.updateField("birthWilaya", "وهران");
  assert.equal(state.civilStatusDraft.birthDaira, "");
  assert.equal(state.civilStatusDraft.birthCommune, "");
  controller.updateField("birthDaira", "وهران");
  controller.updateField("birthCommune", "وهران");
  controller.updateField("birthDaira", "أرزيو");
  assert.equal(state.civilStatusDraft.birthCommune, "");
  const empty = civilStatus(stateFor({}, 2));
  assert.match(empty.match(/<select[^>]*id="civil-status-birthDaira"[^>]*>/u)[0], / disabled/u);
  assert.match(empty.match(/<select[^>]*id="civil-status-birthCommune"[^>]*>/u)[0], / disabled/u);
});

test("server validates birth membership and single children without trusting disabled browser controls", () => {
  const context = { internalCode: "000001901234" };
  assert.deepEqual(validateCareerRecord("civil", validData(), context).fields, []);
  assert.ok(validateCareerRecord("civil", { ...validData(), birthDaira: "وهران" }, context).fields.includes("birthDaira"));
  assert.ok(validateCareerRecord("civil", { ...validData(), birthCommune: "وهران" }, context).fields.includes("birthCommune"));
  const single = { ...validData(), maritalStatus: "أعزب" };
  delete single.childrenCount;
  assert.equal(validateCareerRecord("civil", single, context).data.childrenCount, "0");
  assert.ok(validateCareerRecord("civil", { ...single, childrenCount: "2" }, context).fields.includes("childrenCount"));
});
