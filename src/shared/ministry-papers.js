import { algeriaToday } from "./career-dates.js";

// Source-template field rules shared by the browser and the server. Identity is
// always resolved from the authenticated employee, never from these inputs.
const field = (key, type = "text", required = true) => Object.freeze({
  key, labelKey: `paper${key[0].toUpperCase()}${key.slice(1)}`, type, required,
  ...(type === "text" ? { maxLength: 150 } : {})
});
const rank = field("rank");
const appointment = Object.freeze([rank, field("appointmentDecisionNumber"),
  field("appointmentDecisionDate", "date"), field("appointmentEffectiveDate", "date")]);
const medical = Object.freeze([field("medicalCertificateDate", "date"), field("doctorName"),
  field("medicalCorrespondenceNumber"), field("medicalCorrespondenceDate", "date"), field("medicalSource"),
  field("legalDecreeNumber"), field("legalDecreeDate", "date"), field("coveredEmployeeCategory")]);
const linguisticFields = new Set(["rank", "doctorName", "medicalSource", "coveredEmployeeCategory", "relationship"]);
const templates = Object.freeze({
  "work-certificate": [rank, field("employmentStart", "date"), field("employmentEnd", "date")],
  "visa-attestation": [rank, field("employmentStart", "date")],
  "employment-declaration": [rank, field("employmentStart", "date")],
  "installation-minutes": [rank, field("installationDate", "date")],
  "annual-leave": appointment,
  "annual-leave-abroad": appointment,
  "exceptional-leave": appointment,
  "birth-leave": appointment,
  "circumcision-leave": appointment,
  "marriage-leave": appointment,
  "death-leave": [...appointment, field("relationship")],
  "maternity-leave": medical,
  "sick-leave": medical
});

export function paperIssueFields(templateKey) {
  const script = paperLanguage(templateKey);
  return (templates[templateKey] || []).map(item => linguisticFields.has(item.key) ? { ...item, script } : item);
}

export function paperLanguage(templateKey) {
  return templateKey === "visa-attestation" ? "latin" : "arabic";
}

export function paperValueMatchesScript(value, script) {
  if (typeof value !== "string") return false;
  if (script === "arabic" || script === "latin") {
    const letters = [...value.matchAll(/\p{L}/gu)].map(([letter]) => letter);
    const targetScript = script === "arabic" ? /\p{Script=Arabic}/u : /\p{Script=Latin}/u;
    return letters.length > 0 && letters.every(letter => targetScript.test(letter));
  }
  return true;
}

export function isPaperTemplate(templateKey) {
  return Object.hasOwn(templates, templateKey);
}

const fixedLeaveDurations = Object.freeze({
  "birth-leave": 3,
  "circumcision-leave": 3,
  "marriage-leave": 3,
  "death-leave": 3,
  "maternity-leave": 150
});

export function requiredLeaveDuration(templateKey) {
  return fixedLeaveDurations[templateKey] ?? null;
}

export function validPaperDate(value, today = algeriaToday()) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value < "1900-01-01" || value > today) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validatePaperValues(values, fields, { today } = {}) {
  if (!values || typeof values !== "object" || Array.isArray(values) ||
      Object.keys(values).some(key => !fields.some(item => item.key === key))) return false;
  for (const item of fields) {
    const value = values[item.key];
    if ((value === undefined || value === "") && !item.required) continue;
    if (typeof value !== "string" || value !== value.trim() || !value) return false;
    if (item.type === "date" ? !validPaperDate(value, today) :
      [...value].length > (item.maxLength || 500) || /[\p{Cc}\p{Cf}<>]/u.test(value)) return false;
    if (item.script && !paperValueMatchesScript(value, item.script)) return false;
  }
  if (values.employmentStart && values.employmentEnd && values.employmentEnd < values.employmentStart) return false;
  return true;
}
