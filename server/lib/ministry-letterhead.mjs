import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { templateError } from "./ministry-docx.mjs";
import { letterheadErrors, letterheadFields } from "../../src/shared/document-letterhead.js";
import { docxDigest, LETTERHEAD_DOCX_MAX_BYTES } from "./letterhead-upload.mjs";

const assets = new URL("../../assets/", import.meta.url);
const manifestUrl = new URL("../templates/ministry/letterhead.json", import.meta.url);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
export const letterheadDigest = (content, sourceSha256) => createHash("sha256")
  .update(JSON.stringify([sourceSha256, ...letterheadFields.map(key => content[key])])).digest();
const escapeXml = value => value.replace(/[&<>"']/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]);
const decodeXml = value => value.replace(/&(amp|lt|gt|quot|apos);/gu, (_match, key) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[key]);

export function defaultLetterheadContent(letterhead) {
  const text = [...strFromU8(letterhead.header).matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gu)].map(match => decodeXml(match[1]));
  if (text.length !== 14) throw templateError("Unexpected ministry letterhead mapping");
  return { republicAr: text[1].trim(), republicLatin: text[2].trim(),
    ministryAr: text.slice(3, 6).join("").trim(), ministryLatin: text.slice(12, 14).join("").trim() };
}

async function verifiedAsset(file, expectedHash) {
  if (typeof file !== "string" || /[\\/]/u.test(file) || file === "." || file === "..") {
    throw templateError("Invalid letterhead asset");
  }
  const bytes = await readFile(new URL(file, assets));
  if (bytes.length > 2 * 1024 * 1024 || digest(bytes) !== expectedHash) throw templateError("Letterhead asset checksum changed");
  return bytes;
}

export async function readMinistryLetterhead(override = null) {
  if (override?.format === "docx") {
    if (!Buffer.isBuffer(override.docx) || override.docx.length > LETTERHEAD_DOCX_MAX_BYTES ||
        !Number.isSafeInteger(override.id) || override.id < 1 || !Number.isSafeInteger(override.version) || override.version < 1) throw templateError("Invalid uploaded letterhead");
    return { uploadedDocx: override.docx, metadata: { letterheadVersion: "uploaded-docx",
      letterheadRevisionId: override.id, letterheadRevisionVersion: override.version,
      letterheadSha256: override.sourceSha256, letterheadContentSha256: override.contentSha256,
      sanitizedLetterheadSha256: docxDigest(override.docx).toString("hex"),
      printedReference: "handwritten", printedIssueDate: "handwritten" } };
  }
  const manifestBytes = await readFile(manifestUrl);
  const manifest = JSON.parse(manifestBytes);
  const original = await verifiedAsset(manifest.file, manifest.sha256);
  for (const font of manifest.fonts) {
    if (!/^[A-Z0-9 .]+\.TTF$/u.test(font.file)) throw templateError("Invalid ministry font");
    const bytes = await readFile(new URL(`fonts/${font.file}`, assets));
    if (digest(bytes) !== font.sha256) throw templateError("Ministry font checksum changed");
  }
  const archive = unzipSync(original);
  let header = archive["word/header1.xml"];
  const relationships = archive["word/_rels/header1.xml.rels"];
  const logo = archive["word/media/image1.jpeg"];
  if (!header || !relationships || !logo) throw templateError("Missing ministry letterhead");
  // This checksum-pinned source has one image and no executable/external content.
  if (/<!DOCTYPE|<!ENTITY|<w:(?:instrText|fldSimple|altChunk)\b/iu.test(strFromU8(header)) ||
      /TargetMode\s*=\s*["']External["']/iu.test(strFromU8(relationships)) ||
      !strFromU8(relationships).includes('Target="media/image1.jpeg"')) throw templateError("Unsupported ministry letterhead");
  let revisionMetadata = {};
  if (override) {
    if (letterheadErrors(override.content).length || override.sourceSha256 !== manifest.sha256 ||
        !Number.isSafeInteger(override.id) || override.id < 1 || !Number.isSafeInteger(override.version) || override.version < 1) {
      throw templateError("Invalid published ministry letterhead");
    }
    const text = strFromU8(header);
    if ([...text.matchAll(/<w:t\b/gu)].length !== 14) throw templateError("Unexpected ministry letterhead mapping");
    const replacements = new Map([[1, override.content.republicAr], [2, override.content.republicLatin],
      [3, override.content.ministryAr], [5, ""], [7, override.content.ministryAr], [9, ""],
      [12, override.content.ministryLatin], [13, ""]]);
    let index = 0;
    header = strToU8(text.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/gu, (_match, open, value, close) => {
      const position = index++; return open + (replacements.has(position) ? escapeXml(replacements.get(position)) : value) + close;
    }));
    revisionMetadata = { letterheadRevisionId: override.id, letterheadRevisionVersion: override.version,
      letterheadContentSha256: letterheadDigest(override.content, override.sourceSha256).toString("hex") };
  }
  return { original, header, logo, relationships,
    metadata: { letterheadVersion: manifest.version, letterheadSha256: manifest.sha256,
      letterheadMappingSha256: digest(manifestBytes), logoSha256: digest(logo),
      fonts: manifest.fonts, printedReference: "handwritten", printedIssueDate: "handwritten", ...revisionMetadata } };
}

// The body, its styles, geometry, fields and original files are deliberately untouched.
// All 13 reviewed ministry models use header2.xml as their first-page letterhead.
export function applyMinistryLetterhead(docx, letterhead) {
  if (letterhead.uploadedDocx) {
    const result = Buffer.from(docx);
    Object.defineProperty(result, "letterheadSource", { value: letterhead.uploadedDocx });
    return result;
  }
  const archive = unzipSync(docx);
  const part = "word/header2.xml";
  const relationships = "word/_rels/header2.xml.rels";
  const logo = "word/media/image1.jpeg";
  if (!archive[part] || archive[logo] || !archive["[Content_Types].xml"]) throw templateError("Unexpected ministry header structure");
  archive[part] = letterhead.header;
  archive[relationships] = letterhead.relationships;
  archive[logo] = letterhead.logo;
  const types = strFromU8(archive["[Content_Types].xml"]);
  if (!/<Default\b[^>]*Extension="jpeg"/iu.test(types)) {
    archive["[Content_Types].xml"] = strToU8(types.replace("</Types>", '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>'));
  }
  return Buffer.from(zipSync(archive, { level: 6 }));
}
