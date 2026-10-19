import { algeriaToday, isValidCareerDate } from "./career-dates.js";
import { workbookCareerReferences, normalizeWorkbookOption, normalizeSeniorFunctionCategory,
  seniorFunctionCategories } from "../features/hr/career-workbook-logic.js";

export const careerHistoryKinds = Object.freeze(["rank", "senior-position", "senior-function"]);

export const careerHistoryWorkbook = Object.freeze({
  filename: "cours excel.xlsm",
  sha256: "971785f0973f534c4f3fb9b4dcd79f96f54e3e344d1aa974eb5de6b16d094be6",
  sheets: Object.freeze({
    rank: Object.freeze({ name: "المسار المهني في الرتب", sheet: 9, table: "Tableau8", range: "A10:G11" }),
    "senior-position": Object.freeze({ name: "المناصب العليا", sheet: 10, table: "Tableau81123", range: "A9:G10" }),
    "senior-function": Object.freeze({ name: "الوظائف العليا", sheet: 11, table: "Tableau8111331", range: "A10:O11" })
  })
});

const labels = Object.freeze({
  rank: { fr: "Historique des grades", en: "Grade history", ar: "المسار المهني في الرتب" },
  "senior-position": { fr: "Historique des postes supérieurs", en: "Senior position history", ar: "المسار المهني في المناصب العليا" },
  "senior-function": { fr: "Historique des fonctions supérieures", en: "Senior function history", ar: "المسار المهني في الوظائف العليا" }
});

const field = (name, type, fr, en, ar, extra = {}) => Object.freeze({
  name, type, label: Object.freeze({ fr, en, ar }), maxLength: 180, ...extra
});
const category = () => field("category", "text", "Catégorie", "Category", "الصنف", { readonly: true, calculated: true });
const decisionFields = () => [
  field("decisionNo", "text", "Numéro de l’arrêté ou de la décision", "Order or decision number", "رقم القرار أو المقرر "),
  field("decisionDate", "date", "Date de l’arrêté ou de la décision", "Order or decision date", "تاريخ القرار أو المقرر ")
];
const visaFields = () => [
  field("financialVisaNo", "text", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي"),
  field("financialVisaDate", "date", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي")
];

const fieldsByKind = Object.freeze({
  rank: Object.freeze([
    field("rank", "select", "Grade", "Grade", "الرتبة", { required: true }),
    category(),
    field("appointmentDate", "date", "Date de nomination", "Appointment date", "تاريخ التعيين", { required: true }),
    ...decisionFields(), ...visaFields()
  ]),
  "senior-position": Object.freeze([
    field("title", "text", "Poste supérieur", "Senior position", "المنصب العالي", { required: true }),
    field("level", "select", "Niveau", "Level", "المستوى", { required: true }),
    field("indexAllowance", "number", "Bonification indiciaire", "Index allowance", "الزيادة الاستدلالية", { readonly: true, calculated: true }),
    ...decisionFields().map(item => Object.freeze({ ...item, required: true })), ...visaFields()
  ]),
  "senior-function": Object.freeze([
    field("title", "text", "Intitulé de la fonction supérieure", "Senior function title", "تسمية الوظيفة العليا", { required: true }),
    field("category", "select", "Catégorie", "Category", "الصنف", { required: true }),
    field("interimDecisionNo", "text", "Numéro de nomination par intérim", "Interim appointment decision number", "رقم قرار أو مقرر  التعيين بالنيابة"),
    field("interimDecisionDate", "date", "Date de nomination par intérim", "Interim appointment decision date", "تاريخ قرار أو مقرر  التعيين بالنيابة"),
    ...visaFields(),
    field("appointmentDecreeRef", "select", "Référence du décret de nomination", "Appointment decree reference", "مرجع التعيين بمرسوم"),
    field("appointmentDecreeDate", "date", "Date du décret de nomination", "Appointment decree date", "تاريخ مرسوم التعيين"),
    field("endDecisionNo", "text", "Numéro de la décision de fin de fonctions", "Termination decision number", "رقم قرار أو مقرر  إنهاء المهاء", { group: "termination" }),
    field("endDecisionDate", "date", "Date de la décision de fin de fonctions", "Termination decision date", "تاريخ قرار أو مقرر  إنهاء المهاء", { group: "termination" }),
    field("endFinancialVisaNo", "text", "Numéro du visa financier de fin de fonctions", "Termination financial visa number", "رقم تأشيرة المراقب المالي (إنهاء المهاء)", { group: "termination" }),
    field("endFinancialVisaDate", "date", "Date du visa financier de fin de fonctions", "Termination financial visa date", "تاريخ تأشيرة المراقب المالي إنهاء المهاء", { group: "termination" }),
    field("endDecreeRef", "text", "Référence du décret de fin de fonctions", "Termination decree reference", "مرجع إنهاء المهاء بمرسوم", { group: "termination" }),
    field("endDecreeDate", "date", "Date du décret de fin de fonctions", "Termination decree date", "تاريخ مرسوم إنهاء المهاء", { group: "termination" }),
    field("endReason", "select", "Motif de fin de fonctions", "Reason for termination", "أسباب إنهاء المهام", { group: "termination" })
  ])
});

// These are the only two list validations actually attached to the three sheets.
// Source whitespace is kept in the labels; values use the existing normalization.
const decreeSources = Object.freeze(["مرسوم  تنفيذي", "مرسوم رئاسي", "مرسوم تشريعي", "أمر "]);
const endReasonSources = Object.freeze(["الوفاة", "لإلغاء الهيكل", "لتكليفه بوظيفة أخر", "بدون إشارة", "لإحالته على التقاعد", "بطلب منه"]);
const pairsByKind = Object.freeze({
  rank: [["decisionNo", "decisionDate"], ["financialVisaNo", "financialVisaDate"]],
  "senior-position": [["decisionNo", "decisionDate"], ["financialVisaNo", "financialVisaDate"]],
  "senior-function": [["interimDecisionNo", "interimDecisionDate"], ["financialVisaNo", "financialVisaDate"],
    ["appointmentDecreeRef", "appointmentDecreeDate"], ["endDecisionNo", "endDecisionDate"],
    ["endFinancialVisaNo", "endFinancialVisaDate"], ["endDecreeRef", "endDecreeDate"]]
});
const unsafeText = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u;
const hasValue = value => value !== undefined && value !== null && value !== "";
const plainObject = value => value && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export function historyFields(kind) {
  return Object.hasOwn(fieldsByKind, kind) ? fieldsByKind[kind] : [];
}

export function historyLabel(kind, language = "fr") {
  return Object.hasOwn(labels, kind) ? labels[kind][language] ?? labels[kind].fr : "";
}

export function historyReferenceOptions(kind, name, references = workbookCareerReferences) {
  let source;
  if (kind === "rank" && name === "rank") source = references?.rankCategoryTable?.map(row => row.rank);
  else if (kind === "senior-position" && name === "level") source = references?.seniorPositionAllowanceTable?.map(row => row.level);
  else if (kind === "senior-function" && name === "category") source = seniorFunctionCategories(references);
  else if (kind === "senior-function" && name === "appointmentDecreeRef") source = decreeSources;
  else if (kind === "senior-function" && name === "endReason") source = endReasonSources;
  if (!Array.isArray(source)) return [];
  const seen = new Set();
  return source.flatMap(sourceValue => {
    const value = normalizeWorkbookOption(sourceValue);
    if (!value || seen.has(value)) return [];
    seen.add(value);
    return [{ value, sourceValue, label: { fr: String(sourceValue), en: String(sourceValue), ar: String(sourceValue) } }];
  });
}

// Career table bodies contain no formulas. These outputs reuse the application's
// existing exact reference mappings, using the snapshot selected by the server.
export function calculateHistoryFields(kind, input = {}, context = {}) {
  if (!careerHistoryKinds.includes(kind)) return { values: {}, errors: { kind: "INVALID_KIND" } };
  const references = Object.hasOwn(context, "references") ? context.references : workbookCareerReferences;
  if (kind === "senior-function") {
    if (!Array.isArray(references?.seniorityIndexTable)) return { values: {}, errors: { category: "REFERENCE_UNAVAILABLE" } };
    if (!hasValue(input.category)) return { values: {}, errors: { category: "MISSING_INPUT" } };
    return { values: {}, errors: seniorFunctionCategories(references).includes(normalizeSeniorFunctionCategory(input.category))
      ? {} : { category: "REFERENCE_NOT_FOUND" } };
  }
  const [tableName, sourceField, lookupField, outputField] = kind === "rank"
    ? ["rankCategoryTable", "rank", "rank", "category"]
    : ["seniorPositionAllowanceTable", "level", "level", "indexAllowance"];
  if (!Array.isArray(references?.[tableName])) return { values: {}, errors: { [outputField]: "REFERENCE_UNAVAILABLE" } };
  if (!hasValue(input[lookupField])) return { values: {}, errors: { [outputField]: "MISSING_INPUT" } };
  const value = normalizeWorkbookOption(input[lookupField]);
  const matches = references[tableName].filter(row => normalizeWorkbookOption(row[sourceField]) === value);
  if (!matches.length) return { values: {}, errors: { [outputField]: "REFERENCE_NOT_FOUND" } };
  const rowOutput = row => kind === "senior-position" ? row.allowance : row.category;
  if (new Set(matches.map(row => String(rowOutput(row)))).size !== 1) {
    return { values: {}, errors: { [outputField]: "AMBIGUOUS_REFERENCE" } };
  }
  const result = rowOutput(matches[0]);
  if (!hasValue(result)) return { values: {}, errors: { [outputField]: "REFERENCE_NOT_FOUND" } };
  return { values: { [outputField]: result }, errors: {} };
}

export function historyEventDate(kind, data = {}) {
  if (kind === "rank") return data.appointmentDate || "";
  if (kind === "senior-position") return data.decisionDate || "";
  if (kind === "senior-function") return data.interimDecisionDate || data.appointmentDecreeDate || "";
  return "";
}

export function validateCareerHistory(kind, input, context = {}) {
  const fields = historyFields(kind);
  if (!fields.length) return { valid: false, errors: { kind: "INVALID_KIND" }, data: null };
  if (!plainObject(input) || Object.keys(input).length > 32) return { valid: false, errors: { data: "INVALID_DATA" }, data: null };
  const allowed = new Set(fields.map(item => item.name));
  const errors = {};
  if (Object.keys(input).some(name => !allowed.has(name))) errors.data = "UNKNOWN_FIELD";
  const data = {};
  const now = context.today ? new Date(`${context.today}T12:00:00.000Z`) : context.now ?? new Date();
  const today = algeriaToday(now);
  const references = Object.hasOwn(context, "references") ? context.references : workbookCareerReferences;
  for (const item of fields) {
    if (item.calculated) continue;
    let value = input[item.name];
    if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
    if (value === undefined || value === null || value === "") {
      if (item.required) errors[item.name] = "REQUIRED";
      data[item.name] = "";
      continue;
    }
    if (typeof value !== "string") {
      errors[item.name] = "INVALID_VALUE";
      continue;
    }
    value = value.normalize("NFC").trim();
    if (item.type === "select") value = kind === "senior-function" && item.name === "category"
      ? normalizeSeniorFunctionCategory(value) : normalizeWorkbookOption(value);
    data[item.name] = value;
    if (!value && item.required) errors[item.name] = "REQUIRED";
    else if (value.length > item.maxLength || unsafeText.test(value)) errors[item.name] = "INVALID_VALUE";
    else if (value && item.type === "date" && !isValidCareerDate(value, now, context.birthDate)) {
      errors[item.name] = /^\d{4}-\d{2}-\d{2}$/u.test(value) && value > today ? "FUTURE_DATE" : "INVALID_DATE";
    } else if (value && item.type === "select" && !historyReferenceOptions(kind, item.name, references).some(option => option.value === value)) {
      errors[item.name] = "REFERENCE_NOT_FOUND";
    }
  }
  for (const [numberField, dateField] of pairsByKind[kind]) {
    if (hasValue(data[numberField]) && !hasValue(data[dateField])) errors[dateField] = "REQUIRED_PAIR";
    if (hasValue(data[dateField]) && !hasValue(data[numberField])) errors[numberField] = "REQUIRED_PAIR";
  }
  if (kind === "senior-function") {
    if (!data.interimDecisionDate && !data.appointmentDecreeDate) errors.interimDecisionDate = "APPOINTMENT_REQUIRED";
    const start = historyEventDate(kind, data);
    if (start) {
      for (const name of ["endDecisionDate", "endFinancialVisaDate", "endDecreeDate"]) {
        if (data[name] && data[name] < start) errors[name] = "BEFORE_APPOINTMENT";
      }
    }
  }
  const calculated = calculateHistoryFields(kind, data, { references });
  Object.assign(errors, calculated.errors);
  Object.assign(data, calculated.values);
  const valid = Object.keys(errors).length === 0;
  return { valid, errors, data: valid ? data : null };
}
