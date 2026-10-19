import { normalizeWorkbookOption, normalizeSeniorFunctionCategory } from "./career-workbook-logic.js";
import { seniorPositionAllowanceTable } from "./career-workbook-data.js";

const sourceFor = Object.freeze({
  currentGrade: { table: "rankCategoryTable", value: row => row.rank },
  recruitmentGrade: { table: "rankCategoryTable", value: row => row.rank },
  category: { table: "seniorityIndexTable", value: row => normalizeSeniorFunctionCategory(row.category) },
  seniorFunctionCategory: { table: "seniorityIndexTable", value: row => normalizeSeniorFunctionCategory(row.category) },
  seniorFunctionSeniority: { table: "seniorityHeaders", value: value => value },
  seniorPositionLevel: { table: "seniorPositionAllowanceTable", value: row => row.level,
    fallback: seniorPositionAllowanceTable }
});

export function isCareerReferenceField(field) {
  return field?.type === "select" && Object.hasOwn(sourceFor, field?.name);
}

export function resolveCareerReferenceField(field, references, { requireSnapshot = false } = {}) {
  const sourceConfig = Object.hasOwn(sourceFor, field?.name) ? sourceFor[field.name] : null;
  if (!sourceConfig) return field;
  let table = references?.[sourceConfig.table];
  if (!Array.isArray(table)) {
    if (requireSnapshot) return { ...field, options: [] };
    if (sourceConfig.fallback) table = sourceConfig.fallback;
    else return field;
  }
  const source = table.map(sourceConfig.value);
  return { ...field, options: source.map(sourceValue => {
    const value = normalizeWorkbookOption(sourceValue);
    const existing = field.options?.find(option => normalizeWorkbookOption(option.value) === value);
    return { value, sourceValue, label: existing?.label ?? { fr: sourceValue, en: sourceValue, ar: sourceValue } };
  }) };
}
