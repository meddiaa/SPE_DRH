import { issuedPdfMaxBytes } from "../lib/paper-limits.mjs";
import { createHash } from "node:crypto";
import { paperIssueFields, paperValueMatchesScript, validatePaperValues } from "../../src/shared/ministry-papers.js";

export const paperContext = (employeeId, section, id) => ({ employeeId: Number(employeeId), section, version: Number(id) });

const inScript = (value, language) => typeof value === "string" && value.trim() &&
  paperValueMatchesScript(value, language === "ar" ? "arabic" : "latin");

export const requestFields = row => {
  const fields = typeof row.request_fields === "string" ? JSON.parse(row.request_fields) : row.request_fields;
  return Array.isArray(fields) ? fields : [];
};

export function readPaperPayload(row, section, id, protection) {
  if (!row.protected_details) return {};
  if (!protection) throw new Error("Personnel protection unavailable");
  return protection.decrypt(row.protected_details, paperContext(row.employee_id, section, id));
}

export function readPaperDetails(row, section, id, protection) {
  return readPaperPayload(row, section, id, protection).details || {};
}

// Only the fields printed on a paper are exposed to RH. Never return the entire
// decrypted career record, NIN, NSS, or medical supporting documents.
export async function paperPrefill(db, employeeId, templateKey, protection) {
  const fields = paperIssueFields(templateKey);
  if (!fields.length) return {};
  const language = templateKey === "visa-attestation" ? "fr" : "ar";
  const [employees] = await db.execute(`SELECT e.recruitment_date, g.grade_name
    FROM employees e LEFT JOIN grades g ON g.grade_id = e.grade_id WHERE e.employee_id = ?`, [employeeId]);
  const employee = employees[0] || {};
  const date = value => value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : "";
  let data = { rank: employee.grade_name || "", employmentStart: date(employee.recruitment_date) };
  if (protection) {
    const [rows] = await db.execute(`SELECT section, version, encrypted_payload FROM employee_career_records
      WHERE employee_id = ? AND section IN ('initial', 'current')`, [employeeId]);
    const records = Object.fromEntries(rows.map(row => [row.section,
      protection.decrypt(row.encrypted_payload, paperContext(employeeId, row.section, row.version))]));
    const initial = records.initial || {};
    const current = records.current || {};
    const savedRank = language === "ar" ?
      [current.currentGrade, initial.recruitmentGrade].find(value => inScript(value, "ar")) :
      [current.currentGrade, initial.recruitmentGrade].find(value => inScript(value, "fr"));
    data = { ...data,
      rank: savedRank || (inScript(employee.grade_name, language) ? employee.grade_name : ""),
      employmentStart: initial.recruitmentStartDate || data.employmentStart,
      installationDate: initial.recruitmentStartDate || data.employmentStart,
      appointmentDecisionNumber: current.gradeDecisionNumber || initial.recruitmentDecisionNumber || "",
      appointmentDecisionDate: current.gradeDecisionDate || initial.recruitmentDecisionDate || "",
      appointmentEffectiveDate: current.gradeEffectiveDate || initial.recruitmentStartDate || "" };
  } else {
    data.rank = inScript(employee.grade_name, language) ? employee.grade_name : "";
  }
  if (!inScript(data.rank, language)) data.rank = "";
  return Object.fromEntries(fields.filter(item => data[item.key]).map(item => [item.key, data[item.key]]));
}

export async function paperEmployeeName(db, row, templateKey, protection) {
  return (await paperEmployeeIdentity(db, row, templateKey, protection)).employeeName;
}

export async function paperEmployeeIdentity(db, row, templateKey, protection) {
  const language = templateKey === "visa-attestation" ? "fr" : "ar";
  const fallbackIdentity = inScript(row.first_name, language) && inScript(row.last_name, language) ?
    { employeeName: `${row.first_name} ${row.last_name}`, employeeGivenName: row.first_name, employeeFamilyName: row.last_name } :
    { employeeName: "", employeeGivenName: "", employeeFamilyName: "" };
  if (!protection) return fallbackIdentity;
  const [records] = await db.execute("SELECT version, encrypted_payload FROM employee_career_records WHERE employee_id = ? AND section = 'civil'",
    [row.employee_id]);
  if (!records.length) return fallbackIdentity;
  const civil = protection.decrypt(records[0].encrypted_payload, paperContext(row.employee_id, "civil", records[0].version));
  const names = templateKey === "visa-attestation" ? [civil.firstNameLatin, civil.familyNameLatin] : [civil.firstNameAr, civil.familyNameAr];
  return names.every(value => inScript(value, language)) ?
    { employeeName: names.join(" "), employeeGivenName: names[0], employeeFamilyName: names[1] } : fallbackIdentity;
}

export function validateIssueData(templateKey, paperData) {
  return validatePaperValues(paperData, paperIssueFields(templateKey));
}

export async function saveProtectedPaper(db, { employeeId, documentId, fileName, pdf, protection }) {
  if (!protection) throw new Error("Personnel protection unavailable");
  if (!Buffer.isBuffer(pdf) || pdf.length < 1 || pdf.length > issuedPdfMaxBytes) throw new Error("Generated paper too large");
  const envelope = protection.encrypt({ content: pdf.toString("base64") }, paperContext(employeeId, "issued-document", documentId));
  const sha256 = createHash("sha256").update(pdf).digest();
  await db.execute(`INSERT INTO document_files
    (document_id, mime_type, file_name, byte_length, sha256, content, protected_content)
    VALUES (?, 'application/pdf', ?, ?, ?, ?, TRUE)`,
  [documentId, fileName, pdf.length, sha256, Buffer.from(envelope)]);
  return sha256.toString("hex");
}

export function readStoredPaper(row, protection, documentId) {
  let content = row.content;
  if (row.protected_content) {
    if (!protection) throw new Error("Personnel protection unavailable");
    const data = protection.decrypt(content.toString("utf8"), paperContext(row.employee_id, "issued-document", documentId));
    if (!data || typeof data.content !== "string" || data.content.length > Math.ceil(issuedPdfMaxBytes / 3) * 4) throw new Error("Stored paper is invalid");
    content = Buffer.from(data.content, "base64");
    if (content.toString("base64") !== data.content) throw new Error("Stored paper is invalid");
  }
  if (content.length > issuedPdfMaxBytes || row.byte_length !== content.length || !createHash("sha256").update(content).digest().equals(row.sha256)) {
    throw new Error("Stored document integrity check failed");
  }
  return { content, fileName: row.file_name, mimeType: row.mime_type };
}
