import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCareerFields,
  calculateGradeIndex,
  calculateSeniorityIndex,
  deriveCivilInternalCode,
  normalizeWorkbookOption,
  workbookCareerReferences
} from "../../src/features/hr/career-workbook-logic.js";
import {
  gradeIndexTable,
  rankCategoryTable,
  careerFormulaMetadata,
  careerWorkbookFormulaInventory,
  seniorityHeaders,
  seniorityIndexTable,
  seniorFunctionCategoryTable,
  seniorPositionAllowanceTable
} from "../../src/features/hr/career-workbook-data.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { validateCareerReferenceData } from "../../server/lib/career-reference-validation.mjs";

test("reference exports contain workbook-backed values and exact seniority headers", () => {
  assert.equal(gradeIndexTable.find(row => row.category === 16).minimumIndex, 913);
  assert.equal(seniorityIndexTable.find(row => row.category === "أ/1").values[1], 3729);
  assert.equal(seniorPositionAllowanceTable.find(row => row.level === 3).allowance, 135);
  assert.equal(calculateGradeIndex("ق ف 1", "6"), 1469);
  assert.equal(calculateSeniorityIndex("أ/1", "(2) سنتان"), 3729);
  assert.deepEqual(seniorityHeaders, [
    "0", "(2) سنتان", "(4) سنوات", "(6) سنوات", "(8) سنوات", "(10) سنوات",
    "(12) سنة", "(14) سنة", "(16) سنة", "(18) سنة", "(20) سنة", "(22) سنة", "(24) سنة"
  ]);
});

test("calculation metadata matches the formula inventory without damaged text", () => {
  for (const [page, fields] of Object.entries(careerFormulaMetadata)) {
    for (const [field, metadata] of Object.entries(fields)) {
      assert.equal(metadata.sheet.includes("?"), false, `${page}.${field} sheet name`);
      assert.equal(metadata.formula.includes("?"), false, `${page}.${field} formula`);
      assert.equal(careerWorkbookFormulaInventory[page].find(item => item.cell === metadata.cell)?.formula, metadata.formula);
    }
  }
});

test("civil code uses the padded next counter, birth year, and NIN birth-act positions", () => {
  assert.equal(deriveCivilInternalCode("1990-04-15", 7, "123456789012345678"), "000008901234");
  assert.equal(deriveCivilInternalCode("1990-04-15", undefined, "123456789012345678"), undefined);
  assert.equal(deriveCivilInternalCode("not-a-date", 7, "123456789012345678"), undefined);
  assert.equal(deriveCivilInternalCode("1990-04-15", 999998, "123456789012345678"), "999999901234");
  assert.equal(deriveCivilInternalCode("1990-04-15", 999999, "123456789012345678"), undefined);
  assert.equal(deriveCivilInternalCode("1990-04-15", 7, "1234567890123x5678"), undefined);
  assert.equal(deriveCivilInternalCode("1990-04-15", 7, "1234567890123"), undefined);
});

test("internal code has six counter digits, two birth-year digits and NIN digits 11 through 14", () => {
  const nin = "123456789065430000";
  const first = deriveCivilInternalCode("2004-02-29", 0, nin);
  const second = deriveCivilInternalCode("2004-02-29", 1, nin);
  assert.match(first, /^\d{12}$/u);
  assert.equal(first, "000001046543");
  assert.equal(second, "000002046543");
  assert.equal(deriveCivilInternalCode("2000-01-01", 0, "123456789000120000"), "000001000012");
  for (const nin of ["12345678900012", "1".repeat(17), "1".repeat(19)]) {
    assert.equal(deriveCivilInternalCode("2000-01-01", 0, nin), undefined, "Invalid-length NINs never generate an internal code");
    assert.equal(calculateCareerFields("civilStatus", { nin }).values.birthActNumber, undefined);
  }
  const result = calculateCareerFields("civilStatus", { birthDate: "2004-02-29", nin }, { sequenceMaximum: 0 });
  assert.equal(result.values.birthActNumber, "6543", "The eleventh digit is preserved, not replaced by zero");
  assert.equal(result.values.internalCode, first);
});

test("civil formula ignores forged code and reports pending sequence separately", () => {
  const pending = calculateCareerFields("careerCivilStatus", {
    birthDate: "1990-04-15",
    nin: "123456789012345678",
    birthActNumber: "9999",
    internalCode: "FORGED"
  });
  assert.equal(pending.values.internalCode, "");
  assert.equal(pending.values.birthActNumber, "1234");
  assert.equal(pending.errors.internalCode, "INTERNAL_CODE_PENDING");

  const invalidNin = calculateCareerFields("civilStatus", {
    birthDate: "1990-04-15",
    nin: "not-a-number",
    birthActNumber: "9999"
  }, { sequenceMaximum: 7 });
  assert.equal(invalidNin.values.internalCode, "");
  assert.equal(invalidNin.values.birthActNumber, undefined);
  assert.equal(invalidNin.errors.internalCode, "INTERNAL_CODE_PENDING");

  const calculated = calculateCareerFields("careerCivilStatus", {
    birthDate: "1990-04-15",
    nin: "123456789012345678",
    birthActNumber: "9999",
    internalCode: "FORGED"
  }, { sequenceMaximum: 7 });
  assert.equal(calculated.values.internalCode, "000008901234");
  assert.equal(calculated.values.birthActNumber, "1234");
  assert.equal(calculated.errors.internalCode, undefined);
});

test("derived civil code preserves leading zeroes and verified existing codes win", () => {
  const draftCode = calculateCareerFields("civilStatus", {
    birthDate: "2001-10-12",
    nin: "000000000000100000",
    internalCode: "FORGED"
  }, { sequenceMaximum: 0 });
  assert.equal(draftCode.values.internalCode, "000001010010");
  assert.equal(draftCode.values.birthActNumber, "0010");

  const existingCode = calculateCareerFields("civilStatus", {
    birthDate: "2001-10-12",
    nin: "000000000000100000",
    internalCode: "FORGED"
  }, { employeeId: 7, internalCode: "LEGACY-7", sequenceMaximum: 0 });
  assert.equal(existingCode.values.internalCode, "LEGACY-7");
});

test("current fields use exact grade and step lookups and preserve verified identity", () => {
  const result = calculateCareerFields("careerCurrentSituation", {
    internalCode: "FORGED",
    currentGrade: "رئيس المترجمين التراجمة",
    gradeStep: "0",
    seniorPositionLevel: "3"
  }, { employeeId: 23, internalCode: "HR-023" });
  assert.equal(result.values.internalCode, "HR-023");
  assert.equal(result.values.gradeCategory, 16);
  assert.equal(result.values.gradeIndex, 913);
  assert.equal(result.values.indexAllowance, 135);
  assert.equal(result.errors.gradeIndex, undefined);
});

test("normalized dropdown grade values resolve workbook entries with source padding", () => {
  const padded = gradeIndexTable; // Keep the grade tests anchored to exported source data.
  assert.ok(padded.length > 20);
  const sourceEntry = rankCategoryTable.find(row => row.rank !== row.rank.trim());
  assert.ok(sourceEntry);
  const result = calculateCareerFields("current", {
    currentGrade: sourceEntry.rank.trim(),
    gradeStep: "0"
  });
  assert.equal(result.values.gradeCategory, sourceEntry.category);
  assert.equal(result.errors.gradeCategory, undefined);
});

test("every displayed grade option resolves after workbook text normalization", () => {
  const options = administrativeStatusForms.careerCurrentSituation.fields.find(field => field.name === "currentGrade").options;
  assert.equal(options.length, rankCategoryTable.length);
  for (const option of options) {
    const expected = rankCategoryTable.find(row => normalizeWorkbookOption(row.rank) === normalizeWorkbookOption(option.value));
    assert.ok(expected, `missing normalized workbook grade for ${option.value}`);
    const result = calculateCareerFields("current", { currentGrade: option.value, gradeStep: "0" });
    assert.equal(result.values.gradeCategory, expected.category, `category mismatch for ${option.value}`);
    assert.equal(result.errors.gradeCategory, undefined, `unexpected lookup error for ${option.value}`);
  }
});

test("missing and unsupported current lookup inputs return field errors", () => {
  const missing = calculateCareerFields("current", {});
  assert.equal(missing.errors.internalCode, "INTERNAL_CODE_PENDING");
  assert.equal(missing.errors.gradeCategory, "MISSING_INPUT");

  const forged = calculateCareerFields("current", {
    currentGrade: "unknown grade",
    gradeStep: "0"
  });
  assert.equal(forged.values.gradeCategory, 1);
  assert.equal(forged.errors.gradeCategory, "REFERENCE_NOT_FOUND");
});

test("senior function resolves an exact category and index despite source tatweel differences", () => {
  const result = calculateCareerFields("current", {
    seniorFunction: "الامين العام للمجلس الإسلامي الأعلى",
    seniorFunctionSeniority: "0",
    seniorFunctionCategory: "أ/1",
    seniorFunctionIndex: 9999
  });
  assert.equal(result.values.seniorFunctionCategory, "هـ/1");
  assert.equal(result.values.seniorFunctionIndex, 5021);
  assert.equal(result.errors.seniorFunctionCategory, undefined);
  assert.equal(result.errors.seniorFunctionIndex, undefined);
});

test("initial page derives category and index without trusting a draft category", () => {
  const result = calculateCareerFields("careerInitialSituation", {
    seniorFunction: "الامين العام للمجلس الإسلامي الأعلى",
    category: "أ/1",
    seniorFunctionSeniority: "(2) سنتان"
  }, { civilStatusDraft: { internalCode: "19908" } });
  assert.equal(result.values.internalCode, "19908");
  assert.equal(result.values.category, "هـ/1");
  assert.equal(result.values.seniorFunctionIndex, 5272);
  assert.equal(result.errors.category, undefined);
  assert.equal(result.errors.seniorFunctionIndex, undefined);
});

test("seniority lookup handles only documented source category spelling differences", () => {
  assert.equal(calculateSeniorityIndex("هـ/1", "0"), 5021);
  assert.equal(calculateSeniorityIndex("هـ/2", "(2) سنتان"), 5465);
  assert.equal(calculateSeniorityIndex("ج/2", "0"), 4470);
  assert.equal(calculateSeniorityIndex("ج2", "(24) سنة"), 7152);
  assert.equal(calculateSeniorityIndex("ه1", "0"), undefined, "Other missing slashes are not guessed");
  assert.equal(calculateSeniorityIndex("ج/2", "1 year"), undefined);
});

test("published mixed-case NFC seniority categories resolve in both administrative forms", () => {
  const references = structuredClone(workbookCareerReferences);
  const storedCategory = "Te\u0301st-CATEGORY";
  const linkedCategory = "TÉST-category";
  const functionRow = references.seniorFunctionCategoryTable[0];
  const matchingIndexes = references.seniorityIndexTable.find(row => row.category === functionRow.category);
  assert.ok(matchingIndexes);
  references.seniorityIndexTable.push({ ...matchingIndexes, category: storedCategory });
  functionRow.category = linkedCategory;
  assert.deepEqual(validateCareerReferenceData(references).fields, []);

  for (const [page, categoryField] of [["initial", "category"], ["current", "seniorFunctionCategory"]]) {
    const result = calculateCareerFields(page, {
      seniorFunction: functionRow.function,
      seniorFunctionSeniority: seniorityHeaders[0]
    }, { employeeId: 19, internalCode: "HR-019", references });
    assert.equal(result.values[categoryField], linkedCategory);
    assert.equal(result.values.seniorFunctionIndex, matchingIndexes.values[0]);
    assert.equal(result.errors.seniorFunctionIndex, undefined);
  }
  assert.equal(references.seniorityIndexTable.at(-1).category, storedCategory);
  assert.equal(functionRow.category, linkedCategory);
});

test("every senior function option and seniority header resolves in both administrative forms", () => {
  const categories = new Map(seniorityIndexTable.map(row => [row.category, row.values]));
  const functions = new Map(seniorFunctionCategoryTable.map(row => [normalizeWorkbookOption(row.function), row.category]));
  assert.equal(functions.size, seniorFunctionCategoryTable.length, "Function keys must be unambiguous");
  for (const [page, categoryField] of [["careerInitialSituation", "category"], ["careerCurrentSituation", "seniorFunctionCategory"]]) {
    const options = administrativeStatusForms[page].fields.find(field => field.name === "seniorFunction").options;
    assert.equal(options.length, functions.size);
    for (const option of options) {
      const expectedCategory = functions.get(option.value);
      const indexCategory = normalizeWorkbookOption(expectedCategory).replace(/^ج\/2$/u, "ج2");
      const indices = categories.get(indexCategory);
      assert.ok(indices, `Missing reference category for ${option.value}`);
      for (const [column, header] of seniorityHeaders.entries()) {
        const result = calculateCareerFields(page, { seniorFunction: option.value, seniorFunctionSeniority: header });
        assert.equal(result.values[categoryField], expectedCategory);
        assert.equal(result.values.seniorFunctionIndex, indices[column], `${page}: ${option.value} / ${header}`);
        assert.equal(result.errors[categoryField], undefined);
        assert.equal(result.errors.seniorFunctionIndex, undefined);
      }
    }
  }
});

test("invalid or incomplete senior function inputs never produce a guessed index", () => {
  for (const [page, categoryField] of [["initial", "category"], ["current", "seniorFunctionCategory"]]) {
    const missing = calculateCareerFields(page, { seniorFunctionSeniority: "0" });
    assert.equal(missing.errors[categoryField], "MISSING_INPUT");
    assert.equal(missing.errors.seniorFunctionIndex, "MISSING_INPUT");
    const unknown = calculateCareerFields(page, {
      seniorFunction: "Unknown function",
      seniorFunctionSeniority: "0",
      [categoryField]: "أ/1",
      seniorFunctionIndex: 3552
    });
    assert.equal(unknown.values[categoryField], undefined);
    assert.equal(unknown.values.seniorFunctionIndex, undefined);
    assert.equal(unknown.errors[categoryField], "REFERENCE_NOT_FOUND");
    assert.equal(unknown.errors.seniorFunctionIndex, "REFERENCE_NOT_FOUND");
  }
});

test("forged inherited codes and derived categories are ignored", () => {
  const result = calculateCareerFields("initial", {
    internalCode: "FORGED",
    category: "أ/1",
    seniorFunctionSeniority: "1 year"
  });
  assert.equal(result.values.internalCode, "");
  assert.equal(result.errors.internalCode, "INTERNAL_CODE_PENDING");
  assert.equal(result.values.category, undefined);
  assert.equal(result.errors.category, "MISSING_INPUT");
  assert.equal(result.errors.seniorFunctionIndex, "MISSING_INPUT");
});
