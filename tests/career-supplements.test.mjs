import test from "node:test";
import assert from "node:assert/strict";
import { careerSupplementKinds, careerSupplementReferenceKinds, careerSupplementReferenceData,
  careerSupplementsWorkbook, supplementEventDate, supplementFields, supplementLabel,
  supplementReferenceList, supplementReferenceOptions, validateCareerSupplement } from "../src/shared/career-supplements.js";

const context = { today: "2026-10-19", birthDate: "1980-01-01" };
const referenceValue = (kind, name) => supplementReferenceOptions(kind, name)[0].value;
const minimumRecord = kind => ({
  termination: { reason: referenceValue("termination", "reason"), startDate: "2025-01-01" },
  "special-case": { topic: referenceValue("special-case", "topic"), fromDate: "2025-01-01" },
  training: { topic: referenceValue("training", "topic"), fromDate: "2025-01-01", toDate: "2025-01-02" },
  qualification: { educationLevel: referenceValue("qualification", "educationLevel"),
    certificate: referenceValue("qualification", "certificate"), obtainedDate: "2025-01-01" }
}[kind]);

test("supplement kinds and fields follow the four workbook record sheets", () => {
  assert.deepEqual(careerSupplementKinds, ["termination", "special-case", "training", "qualification"]);
  assert.deepEqual(careerSupplementReferenceKinds, ["termination-reasons"]);
  assert.deepEqual(supplementFields("termination").map(item => item.name),
    ["reason", "decisionNo", "decisionDate", "financialVisaNo", "financialVisaDate", "startDate", "notes"]);
  assert.deepEqual(supplementFields("special-case").map(item => item.name),
    ["topic", "fromDate", "toDate", "duration", "reason", "decisionNo", "decisionDate", "financialVisaNo", "financialVisaDate", "endDate", "notes"]);
  assert.deepEqual(supplementFields("training").map(item => item.name),
    ["topic", "fromDate", "toDate", "duration", "nature", "supervisingInstitution", "country"]);
  assert.deepEqual(supplementFields("qualification").map(item => item.name),
    ["educationLevel", "certificate", "specialty", "obtainedDate", "institutionCountry"]);
  const required = {
    termination: ["reason", "startDate"], "special-case": ["topic", "fromDate"],
    training: ["topic", "fromDate", "toDate"], qualification: ["educationLevel", "certificate", "obtainedDate"]
  };
  for (const kind of careerSupplementKinds) {
    for (const item of supplementFields(kind)) {
      for (const language of ["fr", "en", "ar"]) assert.ok(item.label[language], `${kind}.${item.name}.${language}`);
      assert.equal(item.required === true, required[kind].includes(item.name));
    }
    assert.ok(supplementLabel(kind, "ar"));
    assert.equal(validateCareerSupplement(kind, {}, context).valid, false);
    for (const name of required[kind]) assert.equal(validateCareerSupplement(kind, {}, context).errors[name], "REQUIRED");
  }
  assert.equal(supplementFields("termination-reasons").length, 0);
  assert.equal(supplementReferenceList("termination-reasons").length, 7);
  assert.equal(supplementLabel("termination-reasons", "ar"), "أسباب إنهاء الخدمة");
  assert.equal(careerSupplementsWorkbook.sheets.termination.titleCell, "الحالات الخاصة");
  assert.equal(careerSupplementsWorkbook.sheets["termination-reasons"].referenceOnly, true);
  assert.match(careerSupplementsWorkbook.sha256, /^[a-f0-9]{64}$/u);
});

test("reference options keep source labels and expose only populated workbook values", () => {
  assert.deepEqual(careerSupplementReferenceData.terminationReasons.map(item => item.sourceValue),
    ["الوفاة", "النقل", "التقاعد", "التسريح", "العزل", "فسخ عقد", "الاستقالة"]);
  assert.deepEqual(careerSupplementReferenceData.specialCaseTopics.map(item => item.value),
    ["الانتداب إلى مؤسسة أو هيئة أخرى", "الموضوع تحت تصرف", "العطلة المرضية طويلة المدى", "موقف تحفظيا", "إحالة على الاستيداع"]);
  assert.equal(careerSupplementReferenceData.trainingNatures.length, 4);
  assert.equal(careerSupplementReferenceData.educationLevels.length, 30);
  assert.equal(careerSupplementReferenceData.certificates.length, 30);
  for (const options of Object.values(careerSupplementReferenceData)) {
    for (const option of options) {
      assert.ok(option.label.fr && option.label.en && option.label.ar);
      assert.notEqual(option.label.fr, option.sourceValue);
      assert.notEqual(option.label.en, option.sourceValue);
    }
  }
  assert.deepEqual(careerSupplementReferenceData.terminationReasons[0].label,
    { fr: "Décès", en: "Death", ar: "الوفاة" });
  assert.deepEqual(supplementReferenceOptions("qualification", "educationLevel", null), []);
  assert.equal(supplementReferenceOptions("termination", "reason", { terminationReasons: ["النقل"] })[0].value, "النقل");
  assert.equal(supplementReferenceOptions("termination", "reason", { data: careerSupplementReferenceData }).length, 7);
  assert.deepEqual(supplementReferenceList("termination-reasons", { terminationReasons: [] }), []);
  assert.deepEqual(supplementReferenceOptions("special-case", "reason", careerSupplementReferenceData), []);
});

test("supplement validation uses supplied references and preserves optional source fields", () => {
  const termination = validateCareerSupplement("termination", {
    reason: "الوفاة", decisionNo: "001/2025", decisionDate: "2025-02-01", startDate: "2025-03-01", notes: "سبب موثق"
  }, context);
  assert.equal(termination.valid, true);
  assert.equal(termination.data.reason, "الوفاة");
  assert.equal(termination.data.financialVisaDate, "");
  const training = validateCareerSupplement("training", { ...minimumRecord("training"), duration: "6 days", nature: "Extra detail" }, context);
  assert.equal(training.valid, true);
  assert.equal(training.data.duration, "6 days");
  assert.equal(training.data.toDate, "2025-01-02");
  assert.equal(validateCareerSupplement("termination", { reason: "الوفاة" }, { ...context, references: null }).errors.reason,
    "REFERENCE_UNAVAILABLE");
  assert.equal(validateCareerSupplement("termination", { reason: "غير معتمد" }, context).errors.reason,
    "REFERENCE_NOT_FOUND");
  assert.equal(validateCareerSupplement("qualification", minimumRecord("qualification"), context).valid, true);
  assert.equal(validateCareerSupplement("qualification", { ...minimumRecord("qualification"), educationLevel: "invalid" }, context).errors.educationLevel, "REFERENCE_NOT_FOUND");
  assert.equal(validateCareerSupplement("special-case", { ...minimumRecord("special-case"), duration: 12 }, context).data.duration, "12");
});

test("supplement dates reject future, pre-birth, invalid, and reversed event dates", () => {
  assert.equal(validateCareerSupplement("qualification", { ...minimumRecord("qualification"), obtainedDate: "2026-10-19" }, context).valid, true);
  assert.equal(validateCareerSupplement("qualification", { ...minimumRecord("qualification"), obtainedDate: "2026-10-20" }, context).errors.obtainedDate, "FUTURE_DATE");
  assert.equal(validateCareerSupplement("training", { ...minimumRecord("training"), fromDate: "2024-02-30" }, context).errors.fromDate, "INVALID_DATE");
  assert.equal(validateCareerSupplement("termination", { ...minimumRecord("termination"), startDate: "1979-12-31" }, context).errors.startDate, "BEFORE_BIRTH");
  for (const kind of careerSupplementKinds) {
    for (const item of supplementFields(kind).filter(field => field.type === "date")) {
      const result = validateCareerSupplement(kind, { ...minimumRecord(kind), [item.name]: "1979-12-31" }, context);
      assert.equal(result.errors[item.name], "BEFORE_BIRTH", `${kind}.${item.name}`);
    }
  }
  assert.equal(validateCareerSupplement("training", { ...minimumRecord("training"), toDate: "2024-12-31" }, context).errors.toDate, "BEFORE_START");
  assert.equal(validateCareerSupplement("special-case", { ...minimumRecord("special-case"), fromDate: "2025-01-10", endDate: "2025-01-09" }, context).errors.endDate, "BEFORE_START");
  assert.equal(validateCareerSupplement("special-case", minimumRecord("special-case"), context).valid, true);
  assert.equal(supplementEventDate("termination", { startDate: "2025-01-01" }), "2025-01-01");
  assert.equal(supplementEventDate("special-case", { fromDate: "2025-01-02" }), "2025-01-02");
  assert.equal(supplementEventDate("training", { fromDate: "2025-01-03" }), "2025-01-03");
  assert.equal(supplementEventDate("qualification", { obtainedDate: "2025-01-04" }), "2025-01-04");
});

test("unsupported or tampered supplement fields are rejected", () => {
  assert.equal(validateCareerSupplement("__proto__", {}, context).valid, false);
  assert.equal(validateCareerSupplement("termination-reasons", { reason: "الوفاة" }, context).errors.kind, "INVALID_KIND");
  assert.equal(validateCareerSupplement("termination", { employeeId: "12", reason: "الوفاة" }, context).errors.data,
    "UNKNOWN_FIELD");
  assert.equal(validateCareerSupplement("training", { topic: "<script>" }, context).errors.topic, "INVALID_VALUE");
  assert.equal(validateCareerSupplement("qualification", { specialty: "x".repeat(181) }, context).errors.specialty,
    "INVALID_VALUE");
  assert.equal(validateCareerSupplement("qualification", [], context).errors.data, "INVALID_DATA");
});
