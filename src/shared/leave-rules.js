import { algeriaToday } from "./career-dates.js";
import { requiredLeaveDuration } from "./ministry-papers.js";

const DAY_MS = 86400000;

export function parseLeaveDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value < "1900-01-01" || value > "2100-12-31") return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function calendarCharges(startDate, endDate) {
  const start = parseLeaveDate(startDate), end = parseLeaveDate(endDate);
  if (!start || !end || end < start) return null;
  const days = Math.round((end - start) / DAY_MS) + 1;
  if (days > 3650) return null;
  const charges = [];
  for (let year = start.getUTCFullYear(); year <= end.getUTCFullYear(); year += 1) {
    const lower = Math.max(start.getTime(), Date.UTC(year, 0, 1));
    const upper = Math.min(end.getTime(), Date.UTC(year + 1, 0, 1) - DAY_MS);
    charges.push({ year, days: Math.round((upper - lower) / DAY_MS) + 1 });
  }
  return { days, charges };
}

export function leaveDurationPolicy(type = {}) {
  const templateKey = type?.templateKey ?? type?.template_key ?? null;
  const fixedDays = requiredLeaveDuration(templateKey);
  const configuredMaximum = type?.maxDays ?? type?.defaultDays ?? type?.default_days ?? null;
  const maxDays = fixedDays ?? configuredMaximum;
  return { templateKey, fixedDays, maxDays,
    configured: Number.isInteger(maxDays) && maxDays >= 1 && maxDays <= 3650 };
}

const failure = (code, error, fields) => ({ ok: false, code, error, fields });

export function validateLeavePeriod({ startDate, endDate, type, details = {}, submittedOn = algeriaToday() }) {
  const duration = calendarCharges(startDate, endDate);
  if (!duration || !parseLeaveDate(submittedOn)) return failure("LEAVE_DATES_INVALID", "Verify leave dates", ["startDate", "endDate"]);
  const policy = leaveDurationPolicy(type);
  if (policy.templateKey === "exceptional-leave")
    return failure("LEAVE_TEMPLATE_UNAVAILABLE", "Approved source template unavailable", ["typeId"]);
  if (!policy.configured) return failure("LEAVE_TYPE_UNCONFIGURED", "Leave maximum is not configured", ["typeId"]);
  if ((policy.fixedDays !== null && duration.days !== policy.fixedDays) || duration.days > policy.maxDays)
    return failure("LEAVE_DURATION_EXCEEDED", "Verify leave duration", ["endDate"]);
  const retrospective = startDate < submittedOn;
  const medical = ["sick-leave", "maternity-leave"].includes(policy.templateKey);
  if (retrospective && !medical) return failure("LEAVE_DATES_INVALID", "Verify leave dates", ["startDate"]);
  const certificateDate = details?.medicalCertificateDate;
  if (medical && ((retrospective && !certificateDate) || (certificateDate &&
      (!parseLeaveDate(certificateDate) || certificateDate > submittedOn))))
    return failure("LEAVE_MEDICAL_DATE_REQUIRED", "Verify the supporting medical date", ["medicalCertificateDate"]);
  return { ok: true, ...duration, retrospective, policy };
}

export function normalizeLeaveReason(value) {
  return typeof value === "string" ? value.normalize("NFC").replace(/\r\n?/gu, "\n").trim() : value;
}

export function validLeaveReason(value, min = 0, max = 1000) {
  return typeof value === "string" && value === normalizeLeaveReason(value) && [...value].length >= min &&
    [...value].length <= max && !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\p{Cf}\p{Zl}\p{Zp}<>]/u.test(value);
}

export function leaveNameErrors(names) {
  const languages = ["fr", "en", "ar"];
  if (!names || typeof names !== "object" || Array.isArray(names) || Object.keys(names).length !== 3 ||
      Object.keys(names).some(key => !languages.includes(key))) return languages.map(lang => `names.${lang}`);
  return languages.filter(lang => typeof names[lang] !== "string" || names[lang] !== names[lang].trim() ||
    [...names[lang]].length < 3 || [...names[lang]].length > 120 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(names[lang]))
    .map(lang => `names.${lang}`);
}

export const validLeaveNames = names => leaveNameErrors(names).length === 0;
