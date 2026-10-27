import { issuedPdfMaxBytes } from "./paper-limits.mjs";
import { readMinistryTemplate, fillMinistryDocx, templateError } from "./ministry-docx.mjs";
import { convertWordToPdf } from "./word-pdf.mjs";
import { readMinistryLetterhead, applyMinistryLetterhead } from "./ministry-letterhead.mjs";
import { paperLanguage, paperIssueFields, paperValueMatchesScript, requiredLeaveDuration } from "../../src/shared/ministry-papers.js";
import { calendarCharges } from "../../src/shared/leave-rules.js";

function dateText(value) {
  const iso = typeof value === "string" ? value.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return "";
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) return "";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function calendarDays(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) return "";
  const unit = number >= 3 && number <= 10 ? "أيام" : "يوما";
  return `${String(number).padStart(2, "0")} ${unit}`;
}

export function nextCalendarDay(value) {
  if (!dateText(value)) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export async function prepareMinistryDocx(input, { letterheadOverride = null } = {}) {
  const template = await readMinistryTemplate(input.templateKey);
  if (template.specification.usable === false) throw templateError("Source template is unfinished", "ERR_MINISTRY_TEMPLATE_PROVISIONAL");
  const fixedDays = requiredLeaveDuration(input.templateKey);
  const duration = input.templateKey.includes("leave") ? calendarCharges(input.startDate, input.endDate) : null;
  if (input.templateKey.includes("leave") && (!duration || duration.days !== input.days ||
      (fixedDays !== null && input.days !== fixedDays))) {
    throw templateError("Approved period disagrees with fixed source duration", "ERR_MINISTRY_TEMPLATE_FIELDS");
  }
  const details = input.details || {};
  const script = paperLanguage(input.templateKey);
  const identityKeys = input.templateKey === "visa-attestation" ? ["employeeGivenName", "employeeFamilyName"] : ["employeeName"];
  const checkedFields = paperIssueFields(input.templateKey).filter(field => field.script);
  if (identityKeys.some(key => !paperValueMatchesScript(input[key], script)) ||
      checkedFields.some(field => !paperValueMatchesScript(field.key === "rank" ? input.grade ?? input.rank : input[field.key] ?? details[field.key], field.script))) {
    throw templateError("Verify source-language fields", "ERR_MINISTRY_TEMPLATE_FIELDS");
  }
  const values = { ...details, ...input, grade: input.grade ?? input.rank,
    returnDate: dateText(nextCalendarDay(input.endDate)),
    remainingBalance: input.remainingBalance === undefined ? "" : String(input.remainingBalance),
    days: Number.isSafeInteger(input.days) ? String(input.days) : "" };
  if (["annual-leave", "annual-leave-abroad"].includes(input.templateKey)) {
    values.days = calendarDays(input.days);
    values.remainingBalance = input.remainingBalance === undefined ? "" : calendarDays(input.remainingBalance);
  }
  for (const key of ["employmentStart", "employmentEnd", "installationDate", "appointmentDecisionDate", "appointmentEffectiveDate",
    "startDate", "endDate", "medicalCertificateDate", "medicalCorrespondenceDate", "legalDecreeDate"]) {
    if (values[key] !== undefined) values[key] = dateText(values[key]);
  }
  // Leave the outgoing number and delivery date for handwriting. The actual
  // reference and issuance timestamp remain in the database and audit records.
  const specification = { ...template.specification, parts: Object.fromEntries(
    Object.entries(template.specification.parts).map(([part, fields]) => [part,
      fields.filter(field => !["reference", "issuedAt"].includes(field.key))])) };
  const filled = fillMinistryDocx(template.original, specification, values);
  const letterhead = await readMinistryLetterhead(letterheadOverride);
  const docx = applyMinistryLetterhead(filled, letterhead);
  return { docx, metadata: { ...template.metadata, ...letterhead.metadata } };
}

export async function buildMinistryPaper(input, { convert = convertWordToPdf, letterheadOverride = null } = {}) {
  const { docx, metadata } = await prepareMinistryDocx(input, { letterheadOverride });
  const pdf = await convert(docx);
  if (!Buffer.isBuffer(pdf) || pdf.length > issuedPdfMaxBytes || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    throw templateError("Invalid rendered paper", "WORD_PDF_INVALID_OUTPUT");
  }
  Object.defineProperty(pdf, "sourceTemplate", { value: metadata });
  return pdf;
}
