import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { templateError } from "./ministry-docx.mjs";

const assets = new URL("../../assets/", import.meta.url);
const manifestUrl = new URL("../templates/ministry/letterhead.json", import.meta.url);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function verifiedAsset(file, expectedHash) {
  if (typeof file !== "string" || /[\\/]/u.test(file) || file === "." || file === "..") {
    throw templateError("Invalid letterhead asset");
  }
  const bytes = await readFile(new URL(file, assets));
  if (bytes.length > 2 * 1024 * 1024 || digest(bytes) !== expectedHash) throw templateError("Letterhead asset checksum changed");
  return bytes;
}

export async function readMinistryLetterhead() {
  const manifestBytes = await readFile(manifestUrl);
  const manifest = JSON.parse(manifestBytes);
  const original = await verifiedAsset(manifest.file, manifest.sha256);
  for (const font of manifest.fonts) {
    if (!/^[A-Z0-9 .]+\.TTF$/u.test(font.file)) throw templateError("Invalid ministry font");
    const bytes = await readFile(new URL(`fonts/${font.file}`, assets));
    if (digest(bytes) !== font.sha256) throw templateError("Ministry font checksum changed");
  }
  const archive = unzipSync(original);
  const header = archive["word/header1.xml"];
  const relationships = archive["word/_rels/header1.xml.rels"];
  const logo = archive["word/media/image1.jpeg"];
  if (!header || !relationships || !logo) throw templateError("Missing ministry letterhead");
  // This checksum-pinned source has one image and no executable/external content.
  if (/<!DOCTYPE|<!ENTITY|<w:(?:instrText|fldSimple|altChunk)\b/iu.test(strFromU8(header)) ||
      /TargetMode\s*=\s*["']External["']/iu.test(strFromU8(relationships)) ||
      !strFromU8(relationships).includes('Target="media/image1.jpeg"')) throw templateError("Unsupported ministry letterhead");
  return { original, header, logo, relationships,
    metadata: { letterheadVersion: manifest.version, letterheadSha256: manifest.sha256,
      letterheadMappingSha256: digest(manifestBytes), logoSha256: digest(logo),
      fonts: manifest.fonts, printedReference: "handwritten", printedIssueDate: "handwritten" } };
}

// The body, its styles, geometry, fields and original files are deliberately untouched.
// All 13 reviewed ministry models use header2.xml as their first-page letterhead.
export function applyMinistryLetterhead(docx, letterhead) {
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
