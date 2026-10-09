import { normalizeWorkbookOption } from "./career-workbook-logic.js";

const sourceFor = Object.freeze({
  currentGrade: { table: "rankCategoryTable", value: row => row.rank },
  recruitmentGrade: { table: "rankCategoryTable", value: row => row.rank },
  seniorFunction: { table: "seniorFunctionCategoryTable", value: row => row.function },
  seniorFunctionSeniority: { table: "seniorityHeaders", value: value => value }
});

export function isCareerReferenceField(field) {
  return Object.hasOwn(sourceFor, field?.name);
}

export function resolveCareerReferenceField(field, references, { requireSnapshot = false } = {}) {
  const sourceConfig = Object.hasOwn(sourceFor, field?.name) ? sourceFor[field.name] : null;
  if (!sourceConfig) return field;
  const table = references?.[sourceConfig.table];
  if (!Array.isArray(table)) return requireSnapshot ? { ...field, options: [] } : field;
  const source = table.map(sourceConfig.value);
  return { ...field, options: source.map(sourceValue => {
    const value = normalizeWorkbookOption(sourceValue);
    const existing = field.options?.find(option => normalizeWorkbookOption(option.value) === value);
    return { value, sourceValue, label: existing?.label ?? { fr: sourceValue, en: sourceValue, ar: sourceValue } };
  }) };
}
