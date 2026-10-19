import test from "node:test";
import assert from "node:assert/strict";
import { careerHistoryKinds, careerHistoryWorkbook, historyFields, historyLabel,
  historyReferenceOptions, calculateHistoryFields, historyEventDate, validateCareerHistory } from "../src/shared/career-history.js";

const references = {
  seniorityIndexTable: [{ category: "ب/2", values: [100] }],
  rankCategoryTable: [{ rank: "متصرف", category: 12 }],
  seniorPositionAllowanceTable: [{ level: 1, allowance: 115 }, { level: 2, allowance: 125 }],
  seniorFunctionCategoryTable: [{ function: "مدير في الإدارة المركزية", category: "ب/2" }]
};
const context = { today: "2026-10-19", birthDate: "1985-01-01", references };
const rank = { rank: "متصرف", appointmentDate: "2020-03-01" };
const position = { title: "Chef de bureau", level: "1", decisionNo: "0001/2021", decisionDate: "2021-02-01" };
const seniorFunction = { title: "مدير في الإدارة المركزية", category: "ب/2", interimDecisionNo: "0002/2022", interimDecisionDate: "2022-03-01" };

test("history fields preserve all three workbook column sets in source order", () => {
  assert.deepEqual(careerHistoryKinds, ["rank", "senior-position", "senior-function"]);
  assert.deepEqual(historyFields("rank").map(item => item.name),
    ["rank", "category", "appointmentDate", "decisionNo", "decisionDate", "financialVisaNo", "financialVisaDate"]);
  assert.deepEqual(historyFields("senior-position").map(item => item.name),
    ["title", "level", "indexAllowance", "decisionNo", "decisionDate", "financialVisaNo", "financialVisaDate"]);
  assert.deepEqual(historyFields("senior-function").map(item => item.name),
    ["title", "category", "interimDecisionNo", "interimDecisionDate", "financialVisaNo", "financialVisaDate",
      "appointmentDecreeRef", "appointmentDecreeDate", "endDecisionNo", "endDecisionDate", "endFinancialVisaNo",
      "endFinancialVisaDate", "endDecreeRef", "endDecreeDate", "endReason"]);
  assert.equal(historyFields("senior-position").find(item => item.name === "title").type, "text");
  for (const kind of careerHistoryKinds) {
    for (const item of historyFields(kind)) {
      for (const language of ["fr", "en", "ar"]) assert.ok(item.label[language]);
      if (item.calculated) assert.equal(item.readonly, true);
    }
    assert.ok(historyLabel(kind, "ar"));
  }
  assert.deepEqual(historyFields("__proto__"), []);
  assert.equal(historyLabel("__proto__"), "");
  assert.equal(careerHistoryWorkbook.sheets["senior-function"].range, "A10:O11");
  assert.match(careerHistoryWorkbook.sha256, /^[a-f0-9]{64}$/u);
});

test("only source dropdown entries are exposed for appointment decrees and termination reasons", () => {
  assert.deepEqual(historyReferenceOptions("senior-function", "appointmentDecreeRef", null).map(item => item.value),
    ["مرسوم تنفيذي", "مرسوم رئاسي", "مرسوم تشريعي", "أمر"]);
  assert.deepEqual(historyReferenceOptions("senior-function", "endReason", null).map(item => item.value),
    ["الوفاة", "لإلغاء الهيكل", "لتكليفه بوظيفة أخر", "بدون إشارة", "لإحالته على التقاعد", "بطلب منه"]);
  assert.equal(historyReferenceOptions("senior-function", "endDecreeRef", references).length, 0);
  assert.equal(historyReferenceOptions("senior-position", "title", references).length, 0);
});

test("valid records derive outputs from the supplied snapshot and discard tampered outputs", () => {
  const rankResult = validateCareerHistory("rank", { ...rank, category: "999" }, context);
  assert.equal(rankResult.valid, true);
  assert.equal(rankResult.data.category, 12);
  const result = validateCareerHistory("senior-position", { ...position, indexAllowance: { malicious: true } }, context);
  assert.equal(result.valid, true);
  assert.equal(result.data.indexAllowance, 115);
  assert.equal(result.data.decisionNo, "0001/2021");
  assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, category: "د/2" }, context).errors.category, "REFERENCE_NOT_FOUND");
  assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, title: "A new function" }, context).data.title, "A new function");
  const oldSnapshot = { ...references, seniorPositionAllowanceTable: [{ level: 1, allowance: 99 }] };
  assert.equal(validateCareerHistory("senior-position", position, { ...context, references: oldSnapshot }).data.indexAllowance, 99);
});

test("explicitly missing or unknown reference values never fall back to a guessed output", () => {
  assert.equal(calculateHistoryFields("rank", rank, { references: null }).errors.category, "REFERENCE_UNAVAILABLE");
  assert.equal(validateCareerHistory("rank", rank, { ...context, references: null }).valid, false);
  assert.equal(validateCareerHistory("rank", { ...rank, rank: "Unknown" }, context).errors.category, "REFERENCE_NOT_FOUND");
  assert.equal(validateCareerHistory("senior-position", { ...position, level: "99" }, context).errors.indexAllowance, "REFERENCE_NOT_FOUND");
  assert.equal(calculateHistoryFields("rank", { rank: "" }, { references }).errors.category, "MISSING_INPUT");
  const ambiguous = { ...references, rankCategoryTable: [{ rank: "متصرف", category: 12 }, { rank: "متصرف ", category: 13 }] };
  assert.equal(validateCareerHistory("rank", rank, { ...context, references: ambiguous }).errors.category, "AMBIGUOUS_REFERENCE");
});

test("senior function history accepts free titles but requires a category from its pinned scale", () => {
  for (const title of ["وظيفة جديدة", "Custom senior function"]) {
    const result = validateCareerHistory("senior-function", { ...seniorFunction, title }, context);
    assert.equal(result.valid, true);
    assert.equal(result.data.title, title);
    assert.equal(result.data.category, "ب/2");
  }
  assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, category: "" }, context).valid, false);
  assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, category: "99" }, context).valid, false);
  for (const title of ["<script>", "x".repeat(181), "bad\u0000title"]) {
    assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, title }, context).errors.title, "INVALID_VALUE");
  }
});

test("identity is taken from employee context and unsupported fields cannot be persisted", () => {
  for (const key of ["firstName", "familyName", "employeeId", "appointmentDate"]) {
    assert.equal(validateCareerHistory("senior-position", { ...position, [key]: "2020-01-01" }, context).errors.data, "UNKNOWN_FIELD");
  }
  assert.equal(validateCareerHistory("rank", [], context).errors.data, "INVALID_DATA");
  assert.equal(validateCareerHistory("__proto__", rank, context).valid, false);
  assert.equal(validateCareerHistory("rank", { ...rank, decisionNo: "<script>" }, context).errors.decisionNo, "INVALID_VALUE");
  assert.equal(validateCareerHistory("senior-position", { ...position, title: "x".repeat(181) }, context).errors.title, "INVALID_VALUE");
});

test("all editable dates reject future, invalid calendar, and before-birth values", () => {
  for (const [kind, input] of [["rank", rank], ["senior-position", position], ["senior-function", seniorFunction]]) {
    for (const item of historyFields(kind).filter(item => item.type === "date")) {
      assert.equal(validateCareerHistory(kind, { ...input, [item.name]: "2026-10-20" }, context).errors[item.name], "FUTURE_DATE", item.name);
      assert.ok(validateCareerHistory(kind, { ...input, [item.name]: "2024-02-30" }, context).errors[item.name], item.name);
      assert.ok(validateCareerHistory(kind, { ...input, [item.name]: "1984-12-31" }, context).errors[item.name], item.name);
    }
  }
  assert.equal(validateCareerHistory("rank", { ...rank, appointmentDate: context.today }, context).valid, true);
});

test("ongoing functions leave all termination fields empty and require either appointment document pair", () => {
  const result = validateCareerHistory("senior-function", seniorFunction, context);
  assert.equal(result.valid, true);
  for (const item of historyFields("senior-function").filter(item => item.group === "termination")) {
    assert.equal(result.data[item.name], "");
  }
  const decree = { title: seniorFunction.title, category: seniorFunction.category, appointmentDecreeRef: "مرسوم  تنفيذي", appointmentDecreeDate: "2023-01-01" };
  assert.equal(validateCareerHistory("senior-function", decree, context).valid, true);
  assert.equal(validateCareerHistory("senior-function", { title: seniorFunction.title }, context).errors.interimDecisionDate, "APPOINTMENT_REQUIRED");
  for (const [numberField, dateField] of [["endDecisionNo", "endDecisionDate"], ["endFinancialVisaNo", "endFinancialVisaDate"], ["endDecreeRef", "endDecreeDate"]]) {
    assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, [numberField]: "001" }, context).errors[dateField], "REQUIRED_PAIR");
    assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, [dateField]: "2025-01-01" }, context).errors[numberField], "REQUIRED_PAIR");
  }
  assert.equal(validateCareerHistory("senior-function", { ...seniorFunction, endDecisionNo: "005", endDecisionDate: "2021-01-01" }, context).errors.endDecisionDate, "BEFORE_APPOINTMENT");
});

test("document dates allow visas before decisions and retroactive appointments", () => {
  assert.equal(validateCareerHistory("rank", { ...rank, decisionNo: "005", decisionDate: "2020-05-01",
    financialVisaNo: "006", financialVisaDate: "2020-04-01" }, context).valid, true);
  assert.equal(validateCareerHistory("senior-position", { ...position, financialVisaNo: "006", financialVisaDate: "2021-01-01" }, context).valid, true);
  assert.equal(historyEventDate("rank", rank), "2020-03-01");
  assert.equal(historyEventDate("senior-position", position), "2021-02-01");
  assert.equal(historyEventDate("senior-function", seniorFunction), "2022-03-01");
});
