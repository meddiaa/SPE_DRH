import { issuedPdfMaxBytes } from "./paper-limits.mjs";
import { createHash } from "node:crypto";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { readMinistryTemplate, fillTemplateXml, templateError } from "./ministry-docx.mjs";
import { readMinistryLetterhead, applyMinistryLetterhead } from "./ministry-letterhead.mjs";
import { convertWordToPdf } from "./word-pdf.mjs";
import { documentTemplateFields, fillDocumentText } from "../../src/shared/admin-management.js";

export const templateDigest = template => createHash("sha256")
  .update(JSON.stringify([template.language, template.title, template.body])).digest();
const escapeXml = value => String(value).replace(/[&<>"']/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]);
const decodeXml = value => value.replace(/&(amp|lt|gt|quot|apos);/gu, (_match, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[entity]);

export async function originalTextTemplate(type) {
  const language = type.template_key === "visa-attestation" ? "fr" : "ar";
  if (!type.template_key) return { language, title: type.name_ar, body: "{{employeeName}}\n{{employeeNumber}}\n{{rank}}\n{{employmentStart}}" };
  const source = await readMinistryTemplate(type.template_key);
  const mappings = source.specification.parts["word/document.xml"] || [];
  const keyFor = key => ({ grade: "rank", reference: "outgoingNumber", issuedAt: "deliveryDate" })[key] || key;
  const values = Object.fromEntries(mappings.map(field => [field.key, documentTemplateFields.includes(keyFor(field.key))
    ? `{{${keyFor(field.key)}}}` : "................"]));
  const xml = fillTemplateXml(strFromU8(unzipSync(source.original)["word/document.xml"]), mappings, values);
  const lines = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gu)].map(paragraph =>
    [...paragraph[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gu)].map(text => decodeXml(text[1])).join("").trim()).filter(Boolean);
  const headings = { "work-certificate": "شهادة عمل", "visa-attestation": "ATTESTATION DE TRAVAIL",
    "employment-declaration": "اقرار بالعمل", "installation-minutes": "محضر تنصيب" };
  const normalized = text => text.replace(/[\p{M}\s\u0640]/gu, "").toLowerCase();
  const headingIndex = lines.findIndex(text => normalized(text) === normalized(headings[type.template_key] || ""));
  const title = headingIndex >= 0 ? lines.splice(headingIndex, 1)[0] : language === "ar" ? type.name_ar : type.name_fr;
  return { language, title, body: lines.join("\n") };
}

export async function buildAdminDocument(template, values, { convert = convertWordToPdf, letterheadOverride = null } = {}) {
  const filled = fillDocumentText(template, values);
  if (filled.missing) throw templateError("Required personnel fields unavailable", "ERR_ADMIN_TEMPLATE_MISSING_FIELDS");
  const source = await readMinistryTemplate("work-certificate");
  const archive = unzipSync(source.original);
  const xml = strFromU8(archive["word/document.xml"]);
  const section = [...xml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/gu)].at(-1)?.[0];
  if (!section) throw templateError("Missing ministry page geometry");
  const rtl = template.language === "ar";
  const paragraph = (text, title = false) => `<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:jc w:val="${title ? "center" : rtl ? "right" : "left"}"/><w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${rtl ? '<w:rtl/>' : ''}${title ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${title ? "32" : "26"}"/><w:szCs w:val="${title ? "32" : "26"}"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  const body = paragraph(filled.title, true) + filled.body.split("\n").map(line => paragraph(line)).join("") + section;
  archive["word/document.xml"] = strToU8(xml.replace(/<w:body\b[^>]*>[\s\S]*?<\/w:body>/u, () => `<w:body>${body}</w:body>`));
  const letterhead = await readMinistryLetterhead(letterheadOverride);
  const docx = applyMinistryLetterhead(Buffer.from(zipSync(archive, { level: 6 })), letterhead);
  const pdf = await convert(docx);
  if (!Buffer.isBuffer(pdf) || pdf.length > issuedPdfMaxBytes || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    throw templateError("Invalid rendered paper", "WORD_PDF_INVALID_OUTPUT");
  }
  Object.defineProperty(pdf, "sourceTemplate", { value: { templateVersion: template.version,
    templateRevisionId: template.id, contentSha256: templateDigest(template).toString("hex"),
    renderer: "Microsoft Word PDF export", ...letterhead.metadata } });
  return pdf;
}
