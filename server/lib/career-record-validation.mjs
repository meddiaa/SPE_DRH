import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { isValidCareerField } from "../../src/features/hr/career-field-validation.js";
import { calculateCareerFields, normalizeSeniorFunctionCategory } from "../../src/features/hr/career-workbook-logic.js";
import { resolveCivilStatusField, isSingleMaritalStatus } from "../../src/features/hr/civil-status-rules.js";
import { resolveCareerReferenceField } from "../../src/features/hr/career-reference-fields.js";
import { resolveFormReferenceField } from "../../src/features/hr/form-reference-fields.js";

const formFields = Object.freeze({
  civil: civilStatusFields,
  initial: administrativeStatusForms.careerInitialSituation.fields,
  current: administrativeStatusForms.careerCurrentSituation.fields
});
const adminIdentityFields = new Set(["firstName", "familyName"]);
const adminDerivedFields = Object.freeze({
  firstName: civil => civil.firstNameLatin,
  familyName: civil => civil.familyNameLatin
});
const calculatedPage = Object.freeze({ civil: "civilStatus", initial: "initial", current: "current" });
const maxFields = 128;

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function normalizedFieldValue(field, value, values, now, minDate) {
  if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== "string") return undefined;
  const identifier = Boolean(field.validationRule);
  const normalized = identifier ? value : value.normalize("NFC").trim();
  const boundedField = { ...field, maxLength: Math.min(field.maxLength ?? 120, 1000) };
  return isValidCareerField(boundedField, normalized, values, { now, minDate }) ? normalized : undefined;
}

function getAllowedInputNames(section, fields) {
  return new Set(fields.map(field => field.name)
    .concat(section === "initial" || section === "current" ? [...adminIdentityFields] : []));
}

function deriveCalculatedValues(section, data, context) {
  if (section === "civil") {
    const values = {};
    if (data.nin) values.birthActNumber = data.nin.slice(10, 14);
    if (context.internalCode) values.internalCode = String(context.internalCode);
    return { values, errors: context.internalCode ? {} : { internalCode: "INTERNAL_CODE_PENDING" } };
  }
  const civil = context.civilData;
  if (!isPlainObject(civil)) return { values: {}, errors: { civilData: "MISSING_INPUT" } };
  const values = {
    internalCode: String(context.internalCode ?? ""),
    firstName: String(adminDerivedFields.firstName(civil) ?? ""),
    familyName: String(adminDerivedFields.familyName(civil) ?? "")
  };
  const result = calculateCareerFields(calculatedPage[section], data, {
    employeeId: context.employeeId,
    internalCode: context.internalCode,
    ...(Object.hasOwn(context, "references") ? { references: context.references } : {})
  });
  return { values: { ...values, ...result.values }, errors: result.errors };
}

export function validateCareerRecord(section, input, context = {}) {
  const fields = formFields[section];
  if (!fields) return { data: null, fields: ["section"] };
  if (!isPlainObject(input) || Object.keys(input).length > maxFields) return { data: null, fields: ["data"] };

  const allowed = getAllowedInputNames(section, fields);
  const invalid = new Set(Object.keys(input).some(name => !allowed.has(name)) ? ["data"] : []);
  const result = {};
  const now = context.now ?? new Date();
  for (const field of fields) {
    if (!allowed.has(field.name)) continue;
    if (field.readonly || field.disabled || field.calculated) continue;
    if (section === "civil" && (context.registry
      ? ["birthWilaya", "birthDaira", "birthCommune"].includes(field.name)
      : field.name === "birthRegistryCommuneCode")) continue;
    if ((section === "initial" || section === "current") && adminIdentityFields.has(field.name)) continue;
    const value = input[field.name];
    if (section === "civil" && field.name === "childrenCount" && isSingleMaritalStatus(result.maritalStatus)) {
      if (value !== undefined && value !== null && value !== "" && value !== "0" && value !== 0) invalid.add(field.name);
      result.childrenCount = "0";
      continue;
    }
    if (value === undefined || value === null || value === "") {
      if (field.required) invalid.add(field.name);
      else if (value === "") result[field.name] = "";
      continue;
    }
    const careerField = section === "civil" ? field : resolveCareerReferenceField(field, context.references,
      { requireSnapshot: Object.hasOwn(context, "references") });
    const resolved = section === "civil"
      ? resolveCivilStatusField(careerField, result, context.formReferences, { requireCatalog: Object.hasOwn(context, "formReferences"), registry: context.registry })
      : resolveFormReferenceField(careerField, context.formReferences, result,
        { requireCatalog: Object.hasOwn(context, "formReferences") });
    const selectedValue = section !== "civil" && ["category", "seniorFunctionCategory"].includes(field.name) && typeof value === "string"
      ? normalizeSeniorFunctionCategory(value) : value;
    const normalized = normalizedFieldValue(resolved, selectedValue, result, now,
      section === "civil" ? undefined : context.civilData?.birthDate);
    if (normalized === undefined) invalid.add(field.name);
    else result[field.name] = normalized;
  }

  const derived = deriveCalculatedValues(section, result, context);
  for (const [name, error] of Object.entries(derived.errors)) {
    if (name === "indexAllowance" && invalid.has("seniorPositionLevel")) continue;
    if (error && (name !== "internalCode" || !context.internalCode)) invalid.add(name);
  }
  Object.assign(result, derived.values);
  const fieldNames = [...invalid].sort();
  return { data: fieldNames.length ? null : result, fields: fieldNames };
}
