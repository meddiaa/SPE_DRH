import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

const templateRoot = new URL("../templates/ministry/", import.meta.url);
const digest = value => createHash("sha256").update(value).digest("hex");
const textPattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu;
const xmlEscape = value => value.replace(/[&<>"']/gu, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]);
const xmlDecode = value => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (_match, entity) => {
  if (entity.startsWith("#")) return String.fromCodePoint(parseInt(entity.slice(entity[1].toLowerCase() === "x" ? 2 : 1), entity[1].toLowerCase() === "x" ? 16 : 10));
  return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[entity];
});

export function templateError(message, code = "ERR_MINISTRY_TEMPLATE_INVALID") {
  return Object.assign(new Error(message), { code });
}

export async function readMinistryTemplate(templateKey) {
  const manifestBytes = await readFile(new URL("fields.json", templateRoot));
  const manifest = JSON.parse(manifestBytes);
  if (!Object.hasOwn(manifest.templates, templateKey)) throw templateError("Unknown ministry template");
  const specification = manifest.templates[templateKey];
  if (!/^[a-z-]+\.docx$/u.test(specification.file)) throw templateError("Invalid ministry template file");
  const original = await readFile(new URL(specification.file, templateRoot));
  if (original.length > 2 * 1024 * 1024 || digest(original) !== specification.sha256) {
    throw templateError("Ministry template checksum changed");
  }
  return { original, specification, metadata: { templateKey, templateVersion: manifest.version,
    sourceSha256: specification.sourceSha256 || specification.sha256,
    renderedTemplateSha256: specification.sha256,
    mappingSha256: digest(manifestBytes), renderer: "Microsoft Word PDF export" } };
}

// Preserve every run, paragraph, table, style, header, footer and section property.
// Only the text ranges reviewed for this exact template checksum can change.
export function fillTemplateXml(xml, mappings, values) {
  if (!Array.isArray(mappings)) throw templateError("Invalid template mapping");
  const paragraphs = [];
  const stack = [];
  for (const match of xml.matchAll(/<\/?w:p(?:\s[^>]*)?>/gu)) {
    if (match[0].startsWith("</")) {
      const paragraph = stack.pop();
      if (!paragraph) throw templateError("Invalid paragraph structure");
      paragraph.end = match.index + match[0].length;
    } else {
      const paragraph = { start: match.index, end: null };
      paragraphs.push(paragraph);
      stack.push(paragraph);
    }
  }
  if (stack.length) throw templateError("Invalid paragraph structure");
  const replacements = new Map();
  for (let index = 0; index < paragraphs.length; index += 1) {
    const ranges = mappings.filter(mapping => mapping.paragraph === index).sort((a, b) => a.start - b.start);
    if (!ranges.length) continue;
    const span = paragraphs[index];
    const paragraph = xml.slice(span.start, span.end);
    const nodes = [...paragraph.matchAll(textPattern)].map(match => ({ match, value: xmlDecode(match[1]) }));
    const text = nodes.map(node => node.value).join("");
    let previousEnd = 0;
    for (const range of ranges) {
      if (!Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) || range.start < previousEnd ||
          range.end <= range.start || range.end > text.length || text.slice(range.start, range.end) !== range.expected) {
        throw templateError("Template field location changed");
      }
      const value = values[range.key];
      if (typeof value !== "string" || !value.trim() || value.length > 1000 || /[\p{Cc}\p{Cf}]/u.test(value)) {
        throw templateError("Required template field unavailable", "ERR_MINISTRY_TEMPLATE_FIELDS");
      }
      previousEnd = range.end;
    }
    let textOffset = 0;
    for (const node of nodes) {
      const element = node.match[0];
      const originalValue = node.value;
      const start = textOffset;
      const end = start + originalValue.length;
      textOffset = end;
      let value = originalValue;
      for (const range of [...ranges].reverse()) {
        if (range.end <= start || range.start >= end) continue;
        const lower = Math.max(0, range.start - start);
        const upper = Math.min(originalValue.length, range.end - start);
        value = value.slice(0, lower) + (range.start >= start ? values[range.key] : "") + value.slice(upper);
      }
      if (value !== originalValue) {
        const offset = span.start + node.match.index;
        if (replacements.has(offset)) throw templateError("Overlapping template paragraph mapping");
        const textStart = element.indexOf(">") + 1;
        replacements.set(offset, { length: element.length,
          value: element.slice(0, textStart) + xmlEscape(value) + "</w:t>" });
      }
    }
  }
  if (mappings.some(mapping => !paragraphs[mapping.paragraph])) throw templateError("Template paragraph mapping incomplete");
  let filled = xml;
  for (const [offset, replacement] of [...replacements].sort((a, b) => b[0] - a[0])) {
    filled = filled.slice(0, offset) + replacement.value + filled.slice(offset + replacement.length);
  }
  return filled;
}

export function fillMinistryDocx(original, specification, values) {
  const archive = unzipSync(original);
  if (!archive["word/document.xml"] || !archive["[Content_Types].xml"]) throw templateError("Invalid Word template");
  let total = 0;
  for (const [name, data] of Object.entries(archive)) {
    total += data.length;
    if (total > 10 * 1024 * 1024 || /(?:^|\/)\.\.(?:\/|$)|vbaProject|embeddings\//iu.test(name)) {
      throw templateError("Unsupported Word package");
    }
    if (name.endsWith(".rels") && /TargetMode\s*=\s*["']External["']/iu.test(strFromU8(data))) {
      throw templateError("External template relationship rejected");
    }
  }
  for (const [part, mappings] of Object.entries(specification.parts)) {
    if (!/^word\/(?:document|header\d+|footer\d+)\.xml$/u.test(part) || !archive[part]) throw templateError("Unsupported Word part");
    const xml = strFromU8(archive[part]);
    if (/<!DOCTYPE|<!ENTITY|<(?:w:)?(?:instrText|fldSimple|altChunk)\b/iu.test(xml)) throw templateError("Active Word field rejected");
    archive[part] = strToU8(fillTemplateXml(xml, mappings, values));
  }
  return Buffer.from(zipSync(archive, { level: 6 }));
}
