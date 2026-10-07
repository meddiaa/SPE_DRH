import {
  gradeIndexTable,
  seniorityHeaders,
  seniorityIndexTable,
  seniorPositionAllowanceTable,
  rankCategoryTable,
  seniorFunctionCategoryTable
} from "./career-workbook-data.js";
import { isValidNin } from "./career-field-validation.js";

const pageAliases = Object.freeze({
  civilStatus: "civilStatus",
  careerCivilStatus: "civilStatus",
  current: "current",
  careerCurrentSituation: "current",
  initial: "initial",
  careerInitialSituation: "initial"
});

function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function numberValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/u.test(value.trim())) return Number(value.trim());
  return undefined;
}

function validIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined;
}

function getBirthActNumber(nin) {
  if (!isValidNin(nin)) return undefined;
  return nin.slice(10, 14);
}

export function deriveCivilInternalCode(birthDate, sequenceMaximum, nin) {
  const date = validIsoDate(birthDate);
  const birthActNumber = getBirthActNumber(nin);
  if (!date || !birthActNumber || !Number.isSafeInteger(sequenceMaximum) || sequenceMaximum < 0 || sequenceMaximum >= 999999) {
    return undefined;
  }
  const counter = String(sequenceMaximum + 1).padStart(6, "0");
  const birthYear = String(date.getUTCFullYear() % 100).padStart(2, "0");
  return `${counter}${birthYear}${birthActNumber}`;
}

export function normalizeWorkbookOption(value) {
  return String(value).replace(/\u0640/gu, "").replace(/\s+/gu, " ").trim();
}

export function calculateExactSeniorFunctionCategory(value) {
  const canonical = normalizeWorkbookOption(value);
  return seniorFunctionCategoryTable.find(row => normalizeWorkbookOption(row.function) === canonical)?.category;
}

export function calculateGradeIndex(category, step) {
  return lookupGradeIndex(category, step).value;
}

export function calculateSeniorityIndex(category, seniority) {
  return lookupSeniorityIndex(category, seniority).value;
}

function getVerifiedInternalCode(context) {
  if (context?.employeeId !== undefined && context?.employeeId !== null && hasValue(context?.internalCode)) {
    return String(context.internalCode);
  }
  if (hasValue(context?.civilStatusDraft?.internalCode)) return String(context.civilStatusDraft.internalCode);
  return "";
}

function addMissingError(errors, field, value) {
  if (!hasValue(value)) errors[field] = "MISSING_INPUT";
}

function lookupGradeCategory(grade) {
  const canonical = normalizeWorkbookOption(grade);
  const row = rankCategoryTable.find(item => normalizeWorkbookOption(item.rank) === canonical);
  return row ? { value: row.category } : { value: 1, error: "REFERENCE_NOT_FOUND" };
}

function lookupGradeIndex(categoryValue, stepValue) {
  const step = String(stepValue ?? "");
  const category = numberValue(categoryValue);
  const tableRow = gradeIndexTable.find(row => row.category === (category ?? String(categoryValue).trim()));
  const headerIndex = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].indexOf(step);
  if (!tableRow || headerIndex < 0) return { error: "REFERENCE_NOT_FOUND" };
  return { value: tableRow.minimumIndex + tableRow.steps[headerIndex] };
}

function lookupAllowance(levelValue) {
  const level = numberValue(levelValue);
  if (level === undefined) return { value: 1, error: "REFERENCE_NOT_FOUND" };
  const row = seniorPositionAllowanceTable.find(item => item.level === level);
  return row ? { value: row.allowance } : { value: 1, error: "REFERENCE_NOT_FOUND" };
}

function lookupSeniorityIndex(categoryValue, seniorityValue) {
  if (!hasValue(categoryValue) || !hasValue(seniorityValue)) return { error: "MISSING_INPUT" };
  // AD/AE spells ه with tatweel; Tableau7 also spells ج/2 as ج2.
  // Keep source data intact and reconcile only these verified spelling differences.
  const categoryKey = value => normalizeWorkbookOption(value).replace(/^ج2$/u, "ج/2");
  const category = categoryKey(categoryValue);
  const row = seniorityIndexTable.find(item => categoryKey(item.category) === category);
  const column = seniorityHeaders.indexOf(String(seniorityValue));
  if (!row || column < 0) return { error: "REFERENCE_NOT_FOUND" };
  return { value: row.values[column] };
}

function setLookupResult(values, errors, field, result) {
  if (result.value !== undefined) values[field] = result.value;
  if (result.error) errors[field] = result.error;
}

export function calculateCareerFields(page, draft = {}, context = {}) {
  if (!Object.hasOwn(pageAliases, page)) throw new TypeError(`Unsupported career workbook page: ${String(page)}`);
  const kind = pageAliases[page];
  const values = {};
  const errors = {};

  if (kind === "civilStatus") {
    const birthActNumber = getBirthActNumber(draft.nin);
    if (birthActNumber !== undefined) values.birthActNumber = birthActNumber;
    const existing = getVerifiedInternalCode(context);
    if (existing) values.internalCode = existing;
    else {
      const internalCode = deriveCivilInternalCode(draft.birthDate, context.sequenceMaximum, draft.nin);
      values.internalCode = internalCode ?? "";
      if (internalCode === undefined) errors.internalCode = "INTERNAL_CODE_PENDING";
    }
    return { values, errors };
  }

  const internalCode = getVerifiedInternalCode(context);
  values.internalCode = internalCode;
  if (!internalCode) errors.internalCode = "INTERNAL_CODE_PENDING";

  if (kind === "current") {
    if (!hasValue(draft.currentGrade)) addMissingError(errors, "gradeCategory", draft.currentGrade);
    else setLookupResult(values, errors, "gradeCategory", lookupGradeCategory(draft.currentGrade));

    if (!hasValue(draft.gradeStep)) errors.gradeIndex = "MISSING_INPUT";
    else if (values.gradeCategory !== undefined) setLookupResult(values, errors, "gradeIndex", lookupGradeIndex(values.gradeCategory, draft.gradeStep));
    else if (!errors.gradeIndex) errors.gradeIndex = hasValue(draft.currentGrade) ? "REFERENCE_NOT_FOUND" : "MISSING_INPUT";

    if (!hasValue(draft.seniorPositionLevel)) addMissingError(errors, "indexAllowance", draft.seniorPositionLevel);
    else setLookupResult(values, errors, "indexAllowance", lookupAllowance(draft.seniorPositionLevel));
  }

  const categoryField = kind === "current" ? "seniorFunctionCategory" : "category";
  if (!hasValue(draft.seniorFunction)) errors[categoryField] = "MISSING_INPUT";
  else {
    // Correct the workbook's approximate LOOKUP on an unsorted function list.
    // An exact match preserves the category assigned to this function in AD/AE.
    const category = calculateExactSeniorFunctionCategory(draft.seniorFunction);
    setLookupResult(values, errors, categoryField, category !== undefined
      ? { value: category }
      : { error: "REFERENCE_NOT_FOUND" });
  }
  if (!hasValue(draft.seniorFunction) || !hasValue(draft.seniorFunctionSeniority)) errors.seniorFunctionIndex = "MISSING_INPUT";
  else if (values[categoryField] === undefined) errors.seniorFunctionIndex = "REFERENCE_NOT_FOUND";
  else setLookupResult(values, errors, "seniorFunctionIndex", lookupSeniorityIndex(values[categoryField], draft.seniorFunctionSeniority));
  return { values, errors };
}
