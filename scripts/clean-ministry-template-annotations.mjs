import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const root = resolve(import.meta.dirname, "../server/templates/ministry");
const manifestPath = resolve(root, "fields.json");
const documentationPath = resolve(import.meta.dirname, "../docs/ministry-template-fields.json");
const digest = value => createHash("sha256").update(value).digest("hex");
const decode = value => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (_match, entity) => {
  if (entity.startsWith("#")) {
    const hex = entity[1].toLowerCase() === "x";
    return String.fromCodePoint(parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10));
  }
  return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[entity];
});

function paragraphSpans(xml) {
  const paragraphs = [];
  const stack = [];
  for (const match of xml.matchAll(/<\/?w:p(?:\s[^>]*)?>/gu)) {
    if (match[0].startsWith("</")) {
      const paragraph = stack.pop();
      if (!paragraph) throw new Error("Invalid Word paragraph structure");
      paragraph.end = match.index + match[0].length;
    } else {
      const paragraph = { start: match.index, end: null };
      paragraphs.push(paragraph);
      stack.push(paragraph);
    }
  }
  if (stack.length) throw new Error("Invalid Word paragraph structure");
  return paragraphs;
}

function paragraphTexts(xml) {
  return paragraphSpans(xml).map(({ start, end }) => [...xml.slice(start, end).matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
    .map(match => decode(match[1])).join(""));
}

function annotationText(alternateContent) {
  return [...alternateContent.matchAll(/<w:txbxContent\b[^>]*>([\s\S]*?)<\/w:txbxContent>/gu)]
    .flatMap(match => [...match[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(text => decode(text[1])))
    .join(" ").replace(/\s+/gu, " ").trim();
}

function hasRedLineObject(alternateContent) {
  const redDrawingLine = [...alternateContent.matchAll(/<wps:wsp\b[\s\S]*?<\/wps:wsp>/giu)].some(([shape]) =>
    /<a:prstGeom\b[^>]*prst="line(?:Inv)?"/iu.test(shape) &&
    [...shape.matchAll(/<a:ln\b[^>]*(?:\/>|>[\s\S]*?<\/a:ln>)/giu)].some(([line]) =>
      /<(?:a:srgbClr\b[^>]*val=["'](?:FF0000|C00000|E60000)["']|a:schemeClr\b[^>]*val=["'](?:red|accent2)["'])/iu.test(line)));
  const redVmlLine = [...alternateContent.matchAll(/<v:line\b[^>]*(?:\/>|>[\s\S]*?<\/v:line>)/giu)]
    .some(([line]) => /(?:strokecolor\s*=\s*["']red["']|<v:stroke\b[^>]*strokecolor\s*=\s*["']red["'])/iu.test(line));
  return redDrawingLine || redVmlLine;
}

function sharedSuffixLength(left, right) {
  let count = 0;
  while (count < left.length && count < right.length && left[left.length - 1 - count] === right[right.length - 1 - count]) count += 1;
  return count;
}

function sharedPrefixLength(left, right) {
  let count = 0;
  while (count < left.length && count < right.length && left[count] === right[count]) count += 1;
  return count;
}

function locateField(paragraphs, mapping) {
  const oldText = mapping.paragraphText;
  const oldPrefix = oldText.slice(Math.max(0, mapping.start - 48), mapping.start);
  const oldSuffix = oldText.slice(mapping.end, mapping.end + 48);
  const candidates = [];
  for (let paragraph = 0; paragraph < paragraphs.length; paragraph += 1) {
    let offset = paragraphs[paragraph].indexOf(mapping.expected);
    while (offset !== -1) {
      const before = paragraphs[paragraph].slice(Math.max(0, offset - 48), offset);
      const after = paragraphs[paragraph].slice(offset + mapping.expected.length, offset + mapping.expected.length + 48);
      const score = sharedSuffixLength(oldPrefix, before) + sharedPrefixLength(oldSuffix, after);
      candidates.push({ paragraph, offset, score });
      offset = paragraphs[paragraph].indexOf(mapping.expected, offset + 1);
    }
  }
  candidates.sort((left, right) => right.score - left.score);
  if (!candidates.length || (candidates.length > 1 && candidates[0].score === candidates[1].score)) return null;
  return candidates[0];
}

function isAnnotation(alternateContent) {
  const text = annotationText(alternateContent);
  const instructionalText = /(?:police de caract[eè]re|taille\s*[:：]|sauts? de lignes?|\b\d+(?:[,.]\d+)?\s*cm\b|espace signature|param[eè]tre de police|paragraphe\s*[:：]|espacement\s*[:：]|option d['’]alignement)/iu.test(text);
  const redLine = hasRedLineObject(alternateContent);
  return instructionalText || redLine;
}

export function cleanXml(xml) {
  let removedAnnotationText = 0;
  let removedRedLines = 0;
  let output = xml.replace(/<mc:AlternateContent\b[\s\S]*?<\/mc:AlternateContent>/gu, alternateContent => {
    if (!isAnnotation(alternateContent)) return alternateContent;
    const text = annotationText(alternateContent);
    if (text) removedAnnotationText += [...alternateContent.matchAll(/<w:txbxContent\b/gu)].length;
    if (hasRedLineObject(alternateContent)) removedRedLines += 1;
    return "";
  });

  // A few annotation labels are standalone text paragraphs in the source.
  // Strip only leaf paragraphs containing annotation-only wording.
  const removals = [];
  const spans = paragraphSpans(output);
  for (let index = 0; index < spans.length; index += 1) {
    const { start, end } = spans[index];
    const paragraph = output.slice(start, end);
    if (/<w:p\b/u.test(paragraph.slice(paragraph.indexOf(">") + 1))) continue;
    const text = [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(match => decode(match[1])).join("").trim();
    if (!text || !/(?:police de caract[eè]re|taille\s*[:：]|sauts? de lignes?|\b\d+(?:[,.]\d+)?\s*cm\b|espace signature|param[eè]tre de police|option d['’]alignement)/iu.test(text)) continue;
    if (!/FF0000|C00000|E60000/iu.test(paragraph)) continue;
    removedAnnotationText += 1;
    removals.push({ start, end });
  }
  for (const { start, end } of removals.sort((left, right) => right.start - left.start)) {
    output = output.slice(0, start) + output.slice(end);
  }
  return { xml: output, removedAnnotationText, removedRedLines };
}

async function replaceFile(path, bytes) {
  const temporary = `${path}.cleanup-tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, path);
}

async function cleanTemplates() {
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (![2, 3].includes(manifest.version)) throw new Error(`Unsupported ministry manifest version: ${manifest.version}`);
const totals = { files: 0, annotationText: 0, redLines: 0 };
const pendingFiles = [];
for (const [key, specification] of Object.entries(manifest.templates)) {
  const path = resolve(root, specification.file);
  const original = await readFile(path);
  const originalSha256 = specification.sourceSha256 ?? specification.sha256;
  const currentSha256 = digest(original);
  if (currentSha256 === specification.sha256 && specification.cleanup?.version === 1) continue;
  if (currentSha256 !== originalSha256) throw new Error(`${key}: source checksum mismatch; refusing to rewrite ${specification.file}`);

  const archive = unzipSync(original);
  let removedAnnotationText = 0;
  let removedRedLines = 0;
  for (const [name, bytes] of Object.entries(archive)) {
    if (!/^word\/(?:document|header\d+|footer\d+)\.xml$/u.test(name)) continue;
    const result = cleanXml(strFromU8(bytes));
    archive[name] = strToU8(result.xml);
    removedAnnotationText += result.removedAnnotationText;
    removedRedLines += result.removedRedLines;
  }
  if (!removedAnnotationText && !removedRedLines) throw new Error(`${key}: no annotation shapes found`);

  const cleaned = Buffer.from(zipSync(archive, { level: 6 }));
  const cleanedSha256 = digest(cleaned);
  const afterParagraphs = paragraphTexts(strFromU8(unzipSync(cleaned)["word/document.xml"]));
  const oldToNewParagraph = new Map();
  for (const [part, mappings] of Object.entries(specification.parts)) {
    if (part !== "word/document.xml") continue;
    for (const mapping of mappings) {
      const oldParagraph = mapping.paragraph;
      const found = locateField(afterParagraphs, mapping);
      if (!found) throw new Error(`${key}: could not uniquely locate ${mapping.key} after removing annotations`);
      const priorMapping = oldToNewParagraph.get(oldParagraph);
      if (priorMapping !== undefined && priorMapping !== found.paragraph) {
        throw new Error(`${key}: fields from paragraph ${oldParagraph} mapped to different paragraphs`);
      }
      oldToNewParagraph.set(oldParagraph, found.paragraph);
      mapping.paragraph = found.paragraph;
      mapping.start = found.offset;
      mapping.end = found.offset + mapping.expected.length;
      mapping.paragraphText = afterParagraphs[found.paragraph];
    }
  }
  const oldParagraphs = specification.paragraphs ?? {};
  specification.paragraphs = Object.fromEntries(Object.entries(oldParagraphs).flatMap(([oldIndex, text]) => {
    const mappedIndex = oldToNewParagraph.get(Number(oldIndex));
    if (mappedIndex !== undefined) return [[String(mappedIndex), afterParagraphs[mappedIndex]]];
    let candidates = afterParagraphs.flatMap((actual, index) => actual === text ? [index] : []);
    if (candidates.length !== 1) return [];
    return [[String(candidates[0]), afterParagraphs[candidates[0]]]];
  }));
  specification.sourceSha256 = originalSha256;
  specification.sha256 = cleanedSha256;
  specification.cleanup = { version: 1, removedAnnotationText, removedRedLines };
  pendingFiles.push({ path, original, cleaned });
  totals.files += 1;
  totals.annotationText += removedAnnotationText;
  totals.redLines += removedRedLines;
  console.log(`${key}: removed ${removedAnnotationText} annotation text blocks and ${removedRedLines} red-line shapes; ${originalSha256} -> ${cleanedSha256}`);
}

manifest.version = 3;
for (const issue of manifest.requiresAdditionalIssueFields ?? []) {
  const mapped = manifest.templates[issue.templateKeys[0]]?.parts?.["word/document.xml"]?.find(field => field.key === issue.key);
  if (mapped) issue.paragraph = mapped.paragraph;
}
const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
const oldManifest = await readFile(manifestPath);
const oldDocumentation = await readFile(documentationPath).catch(() => null);
try {
  for (const { path, cleaned } of pendingFiles) await replaceFile(path, cleaned);
  await replaceFile(manifestPath, serialized);
  await replaceFile(documentationPath, serialized);
} catch (error) {
  for (const { path, original } of pendingFiles) await replaceFile(path, original);
  await replaceFile(manifestPath, oldManifest);
  if (oldDocumentation) await replaceFile(documentationPath, oldDocumentation);
  throw error;
}
console.log(`Cleaned ${totals.files} source templates (${totals.annotationText} annotation text blocks; ${totals.redLines} red line/arrow objects).`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await cleanTemplates();
}
