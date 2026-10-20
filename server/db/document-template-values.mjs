import { paperValueMatchesScript, paperIssueFields } from "../../src/shared/ministry-papers.js";
import { templateFields } from "../../src/shared/admin-management.js";

export function missingTemplateIssueFields(row, template, values) {
  const used = new Set(templateFields(template.body));
  const base = row.template_key ? paperIssueFields(row.template_key) : [
    ...new Map(["work-certificate", "installation-minutes", "annual-leave"].flatMap(paperIssueFields).map(field => [field.key, field])).values()
  ];
  return base.filter(field => used.has(field.key) && !values[field.key]).map(field =>
    field.script ? { ...field, script: template.language === "ar" ? "arabic" : "latin" } : field);
}

export async function documentTemplateValues(db, row, template, protection) {
  if (!protection) throw new Error("Personnel protection unavailable");
  const [rows] = await db.execute(`SELECT section, version, encrypted_payload FROM employee_career_records
    WHERE employee_id = ? AND section IN ('civil', 'initial', 'current')`, [row.employee_id]);
  const saved = Object.fromEntries(rows.map(item => [item.section, protection.decrypt(item.encrypted_payload,
    { employeeId: Number(row.employee_id), section: item.section, version: Number(item.version) })]));
  const civil = saved.civil || {}, initial = saved.initial || {}, current = saved.current || {};
  const arabic = template.language === "ar";
  const script = arabic ? "arabic" : "latin";
  const linguistic = value => typeof value === "string" && paperValueMatchesScript(value, script) ? value : "";
  const givenName = linguistic(arabic ? civil.firstNameAr : civil.firstNameLatin);
  const familyName = linguistic(arabic ? civil.familyNameAr : civil.familyNameLatin);
  const date = value => /^\d{4}-\d{2}-\d{2}$/u.test(value || "") ? value.split("-").reverse().join("/") : "";
  return { employeeName: givenName && familyName ? `${familyName} ${givenName}` : "",
    employeeGivenName: givenName, employeeFamilyName: familyName, employeeNumber: String(row.employee_number || ""),
    birthDate: date(civil.birthDate), birthPlace: linguistic(civil.birthPlace),
    rank: [current.currentGrade, initial.recruitmentGrade].map(linguistic).find(Boolean) || "",
    employmentStart: date(initial.recruitmentStartDate), employmentEnd: "",
    installationDate: date(initial.recruitmentStartDate),
    appointmentDecisionNumber: current.gradeDecisionNumber || initial.recruitmentDecisionNumber || "",
    appointmentDecisionDate: date(current.gradeDecisionDate || initial.recruitmentDecisionDate),
    appointmentEffectiveDate: date(current.gradeEffectiveDate || initial.recruitmentStartDate) };
}
