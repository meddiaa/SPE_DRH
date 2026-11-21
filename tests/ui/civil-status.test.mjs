import assert from "node:assert/strict";
import test from "node:test";
import { civilStatusFields, civilStatusGroups } from "../../src/features/hr/civil-status-fields.js";
import { civilStatus } from "../../src/features/hr/civil-status-views.js";

const stateFor = (overrides = {}) => ({
  lang: "fr", signedIn: true, role: "hr", page: "careerCivilStatus", presentationMode: true,
  user: { permissions: ["employees.manage"] }, civilStatusDraft: {},
  civilStatusPhase: "edit", civilStatusStep: 1, civilStatusError: "", ...overrides
});

test("civil status metadata models the workbook's 23 required inputs and deferred internal code", () => {
  assert.equal(civilStatusFields.length, 26);
  assert.deepEqual(civilStatusGroups.map(group => group.fields.length), [5, 7, 6, 3, 3, 1]);
  assert.equal(civilStatusFields.filter(field => field.required && !field.readonly).length, 23);
  assert.deepEqual(civilStatusFields.map(field => field.name), [
    "firstNameAr", "familyNameAr", "familyNameLatin", "firstNameLatin", "birthDate", "birthWilaya",
    "birthDaira", "birthCommune", "birthPlace", "birthRegistryCommuneCode", "birthDateEstimated", "fatherFirstNameAr", "fatherFirstNameLatin",
    "motherFirstNameAr", "motherFirstNameLatin", "motherFamilyNameAr", "motherFamilyNameLatin", "gender",
    "maritalStatus", "childrenCount", "nin", "socialSecurityNumber", "address", "phone", "birthActNumber", "internalCode"
  ]);
  const byName = Object.fromEntries(civilStatusFields.map(field => [field.name, field]));
  assert.equal(byName.internalCode.readonly, true);
  assert.equal(byName.internalCode.disabled, true);
  assert.equal(byName.gender.sourceRange, "AH2:AH3");
  assert.equal(byName.maritalStatus.sourceRange, "AI2:AI8");
  assert.equal(byName.birthWilaya.sourceRange, "AQ1:AQ70");
  assert.equal(byName.gender.options.length, 2);
  assert.equal(byName.maritalStatus.options.length, 6);
  assert.equal(byName.birthWilaya.options.length, 69);
  assert.deepEqual(byName.gender.options.map(option => option.value), ["ذكر", "أنثى"]);
  assert.deepEqual(byName.maritalStatus.options.map(option => option.value), ["أعزب", "عزباء", "متزوج", "متزوجة", "أرمل", "أرملة"]);
  assert.equal(byName.birthWilaya.options[0].value, "أدرار");
  assert.equal(byName.birthWilaya.options.at(-1).value, "الأبيض سيدي الشيخ");
});

test("civil status step renders only its fields with progress and next navigation", () => {
  const html = civilStatus(stateFor());
  assert.match(html, /id="civil-status-form"/u);
  assert.match(html, /class="stepper stepper--career stepper--career-5"/u);
  assert.match(html, /Identity|Identit/u);
  assert.match(html, /data-action="civil-status-next"/u);
  assert.match(html, /name="firstNameAr"/u);
  assert.doesNotMatch(html, /name="birthDate"/u);
  assert.doesNotMatch(html, /name="internalCode"/u);
  assert.match(html, /data-action="civil-status-close"/u);
  assert.match(civilStatus(stateFor({ lang: "en" })), /not saved/u);
  assert.match(civilStatus(stateFor({ lang: "fr" })), /pas enregistré/u);
});

test("existing civil record loading and failure states never render an editable form", () => {
  const loading = civilStatus(stateFor({ lang: "en", presentationMode: false, careerRecordMode: "loading", careerRecordBusy: true,
    civilStatusDraft: { firstNameLatin: "Private" } }));
  assert.match(loading, /role="status"/u);
  assert.match(loading, /Loading employee record/u);
  assert.doesNotMatch(loading, /id="civil-status-form"|civil-status-next|Private/u);

  const failed = civilStatus(stateFor({ presentationMode: false, careerRecordMode: "unavailable",
    careerRecordError: "careerRecordUnavailable" }));
  assert.match(failed, /role="alert"/u);
  assert.match(failed, /data-action="civil-status-close"/u);
  assert.doesNotMatch(failed, /id="civil-status-form"|civil-status-next/u);
});

test("each civil status step displays only the fields in its metadata group", () => {
  const steps = [
    [1, ["firstNameAr", "nin"], ["birthDate", "fatherFirstNameAr"]],
    [2, ["birthDate", "birthDateEstimated"], ["firstNameAr", "fatherFirstNameAr"]],
    [3, ["fatherFirstNameAr", "motherFamilyNameLatin"], ["birthDate", "gender"]],
    [4, ["gender", "childrenCount"], ["fatherFirstNameAr", "socialSecurityNumber"]],
    [5, ["socialSecurityNumber", "phone"], ["gender", "internalCode"]]
  ];
  for (const [step, included, excluded] of steps) {
    const html = civilStatus(stateFor({ civilStatusStep: step }));
    for (const name of included) assert.match(html, new RegExp(`name="${name}"`, "u"));
    for (const name of excluded) assert.doesNotMatch(html, new RegExp(`name="${name}"`, "u"));
    if (step > 1) assert.match(html, /data-action="civil-status-back"/u);
    assert.match(html, /data-action="civil-status-next"/u);
  }
});

test("civil status review displays escaped values and deferred internal code", () => {
  const html = civilStatus(stateFor({
    civilStatusPhase: "review",
    civilStatusDraft: { firstNameAr: "<script>" }
  }));
  assert.match(html, /&lt;script&gt;/u);
  assert.match(html, /Code interne|Internal code/u);
  assert.doesNotMatch(html, /name="internalCode"/u);
  assert.match(html, /En attente d’une attribution officielle/u);
  assert.match(html, /data-action="civil-status-edit"/u);
  assert.match(html, /data-step="1"/u);
  assert.match(html, /data-action="civil-status-back"/u);
  assert.match(html, /data-action="civil-status-close"/u);
  assert.doesNotMatch(html, /data-action="civil-status-save"/u);
  assert.doesNotMatch(html, /type="submit"/u);
});

test("civil status page denies unauthorized or out-of-context access without exposing draft PII", () => {
  for (const overrides of [
    { signedIn: false },
    { role: "employee" },
    { page: "careers" },
    { user: { permissions: [] } },
    { careerSectionMode: "list" },
    { careerSectionMode: "dossier" }
  ]) {
    const html = civilStatus(stateFor({
      ...overrides,
      civilStatusDraft: { firstNameAr: "private-name" }
    }));
    assert.doesNotMatch(html, /private-name/u);
    assert.doesNotMatch(html, /id="civil-status-form"/u);
    assert.match(html, /role="alert"/u);
  }
});

test("civil status labels are available in French, English, and Arabic with appropriate input direction", () => {
  for (const field of civilStatusFields) {
    assert.ok(field.label.fr && field.label.en && field.label.ar, `${field.name} should have all three labels`);
  }
  const html = civilStatus(stateFor({ lang: "ar" }));
  assert.match(html, /dir="rtl"/u);
  assert.match(html, /dir="ltr"/u);
  assert.match(html, /الحالة المدنية/u);
});

test("civil status progress uses standard navigation and marks review groups", () => {
  const html = civilStatus(stateFor({ lang: "en", civilStatusStep: 2 }));
  assert.match(html, /class="stepper stepper--career stepper--career-5"/u);
  assert.match(html, /data-action="civil-status-back"/u);
  assert.match(html, /data-action="civil-status-next"/u);
  assert.doesNotMatch(html, /inspection|career-inspect|career-toggle-inspection/iu);
  const review = civilStatus(stateFor({ lang: "en", civilStatusPhase: "review" }));
  assert.match(review, /class="civil-status-group civil-status-group--review"/u);
  assert.doesNotMatch(review, /Incomplete preview/u);
});

test("registry mode puts the NIN lookup before the locked identity fields in each supported language", () => {
  const labels = { fr: /Vérifier le NIN/u, en: /Verify NIN/u, ar: /التحقق من رقم التعريف/u };
  for (const [lang, label] of Object.entries(labels)) {
    const html = civilStatus(stateFor({ lang, presentationMode: false, careerRecordMode: "create",
      careerWorkbookContext: { civilRegistryRequired: true } }));
    assert.match(html, label);
    assert.match(html, /data-action="civil-status-registry-lookup"/u);
    assert.match(html, /<input[^>]*name="firstNameLatin"[^>]*readonly/u);
    assert.ok(html.indexOf('name="nin"') < html.indexOf('name="firstNameLatin"'));
  }
  assert.doesNotMatch(civilStatus(stateFor()), /civil-status-registry-lookup/u);
});

test("registry birth inputs show the verified birthplace code without local geography selectors", () => {
  const html = civilStatus(stateFor({ presentationMode: false, careerRecordMode: "edit", careerRecordVersion: 2,
    civilStatusStep: 2, careerWorkbookContext: { civilRegistryRequired: true },
    civilStatusRegistry: { status: "verified", fields: ["birthPlace", "birthDateEstimated", "birthRegistryCommuneCode"] },
    civilStatusDraft: { birthPlace: "Adrar", birthDateEstimated: "لا", birthRegistryCommuneCode: "0042" }
  }));
  assert.match(html, /<input[^>]*name="birthPlace"[^>]*readonly[^>]*value="Adrar"/u);
  assert.match(html, /<input[^>]*name="birthRegistryCommuneCode"[^>]*readonly[^>]*value="0042"/u);
  assert.match(html, /<select[^>]*name="birthDateEstimated"[^>]*disabled/u);
  assert.doesNotMatch(html, /name="birth(Wilaya|Daira|Commune)"/u);
});
