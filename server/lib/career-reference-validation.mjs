import { createHash } from "node:crypto";
import { seniorityHeaders as expectedSeniorityHeaders } from "../../src/features/hr/career-workbook-data.js";

export const CAREER_REFERENCE_KEYS = Object.freeze([
  "gradeIndexTable", "seniorityHeaders", "seniorityIndexTable",
  "seniorPositionAllowanceTable", "rankCategoryTable", "seniorFunctionCategoryTable"
]);

const MAX_ROWS = 500;
const MAX_TEXT = 180;
const MAX_NUMBER = 1000000;
const exactKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const text = (value, limit = MAX_TEXT) => typeof value === "string" && value.trim().length > 0 &&
  value.length <= limit && !/[\u0000-\u001f\u007f<>]/u.test(value) &&
  !/[\u202a-\u202e\u2066-\u2069]/u.test(value);
const number = (value, min = 0, max = MAX_NUMBER) => Number.isSafeInteger(value) && value >= min && value <= max;
const normalized = value => String(value).trim().normalize("NFC").toLocaleLowerCase("ar");
const duplicate = values => new Set(values.map(normalized)).size !== values.length;
const category = value => number(value, 1, 17) || (typeof value === "string" && /^ق ف [1-7]$/u.test(value));
const categoryKey = value => String(value);
const functionCategoryAliases = new Map([["هـ/1", "ه/1"], ["هـ/2", "ه/2"], ["ج/2", "ج2"]]);
const canonicalFunctionCategory = value => functionCategoryAliases.get(value) || value;

function validRows(value, min, max, rowValid, uniqueKey) {
  return Array.isArray(value) && value.length >= min && value.length <= max &&
    value.every(rowValid) && !duplicate(value.map(uniqueKey));
}

export function validateCareerReferenceData(data) {
  const fields = [];
  if (!exactKeys(data, CAREER_REFERENCE_KEYS)) return { fields: ["data"] };

  const gradeRows = data.gradeIndexTable;
  const gradeValid = validRows(gradeRows, 24, MAX_ROWS, row => exactKeys(row, ["group", "category", "minimumIndex", "steps"]) &&
    ["أ", "ب", "ج", "د"].includes(row.group) && category(row.category) && number(row.minimumIndex, 1) &&
    Array.isArray(row.steps) && row.steps.length === 13 && row.steps.every(step => number(step)),
  row => categoryKey(row.category));
  if (!gradeValid) fields.push("gradeIndexTable");
  const numericGradeCategories = new Set(Array.isArray(gradeRows)
    ? gradeRows.filter(row => number(row?.category, 1, 17)).map(row => row.category) : []);
  const categoryLabels = data.seniorityIndexTable;
  const seniorityValid = validRows(categoryLabels, 13, MAX_ROWS, row => exactKeys(row, ["category", "values"]) &&
    text(row.category, 24) && Array.isArray(row.values) && row.values.length === data.seniorityHeaders?.length &&
    row.values.every(value => number(value, 1)) && row.values.every((value, index) => index === 0 || value >= row.values[index - 1]),
  row => normalized(row.category));
  if (!seniorityValid) fields.push("seniorityIndexTable");
  const headers = data.seniorityHeaders;
  if (!Array.isArray(headers) || headers.length !== expectedSeniorityHeaders.length ||
      headers.some((item, index) => !text(item, 40) || item !== expectedSeniorityHeaders[index])) fields.push("seniorityHeaders");
  if (Array.isArray(categoryLabels) && Array.isArray(headers) && categoryLabels.some(row => row?.values?.length !== headers.length)) {
    if (!fields.includes("seniorityIndexTable")) fields.push("seniorityIndexTable");
  }
  const allowanceValid = validRows(data.seniorPositionAllowanceTable, 13, MAX_ROWS,
    row => exactKeys(row, ["level", "allowance"]) && number(row.level, 1, 99) && number(row.allowance, 1), row => row.level) &&
    data.seniorPositionAllowanceTable[0].level === 1 && data.seniorPositionAllowanceTable.every((row, index, rows) =>
      index === 0 || row.level === rows[index - 1].level + 1);
  if (!allowanceValid) fields.push("seniorPositionAllowanceTable");
  const rankValid = validRows(data.rankCategoryTable, 1, MAX_ROWS,
    row => exactKeys(row, ["rank", "category"]) && text(row.rank) && number(row.category, 1, 17), row => normalized(row.rank)) &&
    data.rankCategoryTable.every(row => numericGradeCategories.has(row.category));
  if (!rankValid) fields.push("rankCategoryTable");
  const seniorityCategories = new Set(Array.isArray(categoryLabels) ? categoryLabels.map(row => normalized(row.category)) : []);
  const functionValid = validRows(data.seniorFunctionCategoryTable, 1, MAX_ROWS,
    row => exactKeys(row, ["function", "category"]) && text(row.function) && text(row.category, 24), row => normalized(row.function)) &&
    data.seniorFunctionCategoryTable.every(row => seniorityCategories.has(normalized(canonicalFunctionCategory(row.category))));
  if (!functionValid) fields.push("seniorFunctionCategoryTable");
  if (fields.length) return { fields };
  const normalizedData = structuredClone(data);
  normalizedData.seniorFunctionCategoryTable = normalizedData.seniorFunctionCategoryTable.map(row => ({
    ...row, category: canonicalFunctionCategory(row.category)
  }));
  return { fields: [], data: normalizedData };
}

export function careerReferenceFingerprint(data) {
  const stableJson = value => {
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
    return JSON.stringify(value);
  };
  return createHash("sha256").update(stableJson(data)).digest("hex");
}

export function safeCareerReferenceData(data) {
  const result = validateCareerReferenceData(data);
  return result.fields.length ? null : result.data;
}
