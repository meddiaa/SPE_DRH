import { civilStatusFields } from "./civil-status-fields.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";

const customLabels = Object.freeze({
  sequence: Object.freeze({ fr: "N°", en: "No.", ar: "الرقم" }),
  recordId: Object.freeze({ fr: "N° du dossier", en: "Record no.", ar: "رقم الملف" }),
  workPosition: Object.freeze({ fr: "Poste de travail", en: "Work position", ar: "منصب العمل" }),
  employmentPosition: Object.freeze({ fr: "Poste de travail", en: "Work position", ar: "منصب العمل" })
});
export const careerRegisterDirectoryColumns = Object.freeze([
  Object.freeze({ key: "agentName", property: "fullName", label: Object.freeze({ fr: "Agent", en: "Employee", ar: "الموظف" }) }),
  Object.freeze({ key: "employeeNumber", property: "employeeNumber", label: Object.freeze({ fr: "Matricule", en: "Employee number", ar: "الرقم الوظيفي" }) })
]);

const metadata = new Map([
  ...civilStatusFields,
  ...administrativeStatusForms.careerInitialSituation.fields,
  ...administrativeStatusForms.careerCurrentSituation.fields
].map(field => [field.name, field]));

const columnNumber = letters => {
  let value = 0;
  for (const letter of letters) value = value * 26 + letter.charCodeAt(0) - 64;
  return value;
};
const columnName = number => {
  let value = number;
  let letters = "";
  while (value > 0) {
    value--;
    letters = String.fromCharCode(65 + value % 26) + letters;
    value = Math.floor(value / 26);
  }
  return letters;
};

const defineColumns = (firstColumn, headers, semantics) => Object.freeze(headers.map((sourceHeader, index) => {
  const [key, property = key, customKey, fieldKey = key] = semantics[index];
  const field = metadata.get(fieldKey);
  return Object.freeze({
    key,
    property: property || key,
    sourceHeader,
    sourceColumn: columnName(columnNumber(firstColumn) + index),
    fieldKey: field?.name || null,
    sourceCell: field?.sourceCell || null,
    sourceRange: field?.sourceRange || null,
    calculated: field?.calculated === true,
    label: key !== fieldKey && customLabels[customKey] ? customLabels[customKey] : field?.label || customLabels[customKey]
  });
}));

const civilHeaders = ["N","ID2","الاسم","اللقب","NOM","Prenom","تاريخ الميلاد","مفترض","الولاية","الدائرة","البلدية","المكان","اسم الاب","Prenom du père","اسم الام","Prenom de la  mère","لقب الام","NOM de la mère ","الجنس","الحالة العائلة","عدد الأولاد","رقم التعريف الوطني_x000a_(NIN)","رقم الضمان الاجتماعي","الرقم التعريفي الداخلي"];
const civilSemantics = [
  ["sequence", "", "sequence"], ["recordId", "", "recordId"], ["firstNameAr"], ["familyNameAr"], ["familyNameLatin"], ["firstNameLatin"],
  ["birthDate", "dateOfBirth"], ["birthDateEstimated"], ["birthWilaya"], ["birthDaira"], ["birthCommune"], ["birthPlace"],
  ["fatherFirstNameAr"], ["fatherFirstNameLatin"], ["motherFirstNameAr"], ["motherFirstNameLatin"], ["motherFamilyNameAr"], ["motherFamilyNameLatin"],
  ["gender"], ["maritalStatus"], ["childrenCount"], ["nin"], ["socialSecurityNumber"], ["internalCode"]
];

const initialHeaders = [" ","ID2","الاسم","اللقب","طبيعة علاقة العمل","منصب العمل","الوضعية الإدارية","إبتداء من","رقم القرار أو المقرر","تاريخ  القرار أو المقرر","رقم تأشيرة المراقب المالي","تاريخ تأشيرة المراقب المالي","الوظيفة العليا","إبتداء من (الوظيفة العليا)","رقم القرار أو المقرر (الوظيفة العليا)","تاريخ القرار أو المقرر  (الوظيفة العليا)","رقم تأشيرة م.ع.و.ع (الوظيفة العليا)","تاريخ تأشيرة م.ع.و.ع (الوظيفة العليا)","رقم تأشيرة المراقب المالي (الوظيفة العليا)","تاريخ  تأشيرة المراقب المالي (الوظيفة العليا)","الصنف في الوظيفة العليا","الاقدمية في الوظيفة العليا","الرقم الاستدلالي في الوظيفة العليا"];
const currentSemantics = [
  ["sequence", "", "sequence"], ["recordId", "", "recordId"], ["firstNameAr"], ["familyNameAr"], ["familyNameLatin"],
  ["employmentRelationship"], ["administrativeStatus"], ["statusEffectiveDate"], ["statusDecisionNumber"], ["statusDecisionDate"],
  ["statusFinancialVisaNumber"], ["statusFinancialVisaDate"], ["currentGrade"], ["gradeEffectiveDate"], ["gradeDecisionNumber"], ["gradeDecisionDate"],
  ["gradeFinancialVisaNumber"], ["gradeFinancialVisaDate"], ["gradeCategory"], ["gradeStep"], ["gradeStepEffectiveDate"], ["gradeIndex"],
  ["seniorPosition", "seniorPosition", "workPosition"], ["seniorPositionStartDate"], ["seniorPositionDecisionNumber"], ["seniorPositionDecisionDate"],
  ["seniorPositionFinancialVisaNumber"], ["seniorPositionFinancialVisaDate"], ["seniorPositionLevel"], ["indexAllowance"], ["seniorFunction"],
  ["seniorFunctionStartDate"], ["seniorFunctionDecisionNumber"], ["seniorFunctionDecisionDate"], ["seniorFunctionDgfpVisaNumber"], ["seniorFunctionDgfpVisaDate"],
  ["seniorFunctionFinancialVisaNumber"], ["seniorFunctionFinancialVisaDate"], ["seniorFunctionCategory"], ["seniorFunctionSeniority"], ["seniorFunctionIndex"]
];

const currentHeaders = [" ","ID2","الاسم","اللقب","NOM","طبيعة علاقة العمل","الوضعية الإدارية","إبتداء من","رقم القرار أو المقرر","تاريخ  القرار أو المقرر","رقم تأشيرة المراقب المالي","تاريخ تأشيرة المراقب المالي","الرتبة  الحالية","إبتداء من (الرتبة)","رقم القرار أو المقرر (الرتبة)","تاريخ القرار أو المقرر (الرتبة)","رقم تأشيرة المراقب المالي (الرتبة)","تاريخ  تأشيرة المراقب المالي (الرتبة)","الصنف","الدرجة","إبتداء من(الدرجة)","الرقم الاستدلالي","المنصب العالي","إبتداء من (المنصب العالي)","رقم القرار أو المقرر (المنصب العالي)","تاريخ القرار أو المقرر (المنصب العالي)","رقم تأشيرة المراقب المالي (المنصب العالي)","تاريخ  تأشيرة المراقب المالي  (المنصب العالي)","المستوى","الزيادة الاستدلالية","الوظيفة العليا","إبتداء من (الوظيفة العليا)","رقم القرار أو المقرر (الوظيفة العليا)","تاريخ القرار أو المقرر  (الوظيفة العليا)","رقم تأشيرة م.ع.و.ع (الوظيفة العليا)","تاريخ تأشيرة م.ع.و.ع (الوظيفة العليا)","رقم تأشيرة المراقب المالي (الوظيفة العليا)","تاريخ  تأشيرة المراقب المالي (الوظيفة العليا)","الصنف في الوظيفة العليا","الاقدمية في الوظيفة العليا","الرقم الاستدلالي في الوظيفة العليا"];
const initialSemantics = [
  ["sequence", "sequence", "sequence"], ["recordId", "recordId", "recordId"], ["firstNameAr"], ["familyNameAr"], ["employmentRelationship"],
  ["employmentPosition", "recruitmentGrade", "employmentPosition", "recruitmentGrade"], ["administrativeStatus"], ["statusEffectiveDate", "recruitmentStartDate"],
  ["statusDecisionNumber", "recruitmentDecisionNumber"], ["statusDecisionDate", "recruitmentDecisionDate"],
  ["statusFinancialVisaNumber", "recruitmentFinancialVisaNumber"], ["statusFinancialVisaDate", "recruitmentFinancialVisaDate"], ["seniorFunction"], ["seniorFunctionStartDate"], ["seniorFunctionDecisionNumber"],
  ["seniorFunctionDecisionDate"], ["seniorFunctionDgfpVisaNumber"], ["seniorFunctionDgfpVisaDate"], ["seniorFunctionFinancialVisaNumber"],
  ["seniorFunctionFinancialVisaDate"], ["category"], ["seniorFunctionSeniority"], ["seniorFunctionIndex"]
];

const definitions = Object.freeze({
  careerCivilStatus: Object.freeze({ worksheet: "bas_don_eta_siv", table: "bas_don_eta_siv", ref: "A2:X3", headers: civilHeaders, firstColumn: "A", semantics: civilSemantics }),
  careerInitialSituation: Object.freeze({ worksheet: "bas_situ_adm_pre_recru", table: "bas_don_eta_siv139", ref: "A2:W4", headers: initialHeaders, firstColumn: "A", semantics: initialSemantics }),
  careerCurrentSituation: Object.freeze({ worksheet: "bas_situ_adm_actu", table: "bas_don_eta_siv13", ref: "A2:AO4", headers: currentHeaders, firstColumn: "A", semantics: currentSemantics })
});

export const careerRegisterColumns = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([section, definition]) => [
  section,
  defineColumns(definition.firstColumn, definition.headers, definition.semantics)
])));

export const careerRegisterFieldMapping = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([section, definition]) => [section, Object.freeze({
  worksheet: definition.worksheet,
  table: definition.table,
  ref: definition.ref,
  columns: careerRegisterColumns[section]
})])));
