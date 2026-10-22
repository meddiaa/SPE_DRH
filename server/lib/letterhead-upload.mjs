import { createHash } from "node:crypto";
import { posix } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { zipSync, strToU8 } from "fflate";
import { letterheadUploadMaxBytes } from "../../src/shared/document-letterhead.js";

export const LETTERHEAD_DOCX_MAX_BYTES = letterheadUploadMaxBytes;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const P = "http://schemas.openxmlformats.org/package/2006/relationships";
const C = "http://schemas.openxmlformats.org/package/2006/content-types";
const decoder = new TextDecoder("utf-8", { fatal: true });
const MAX_UNPACKED_BYTES = 16 * 1024 * 1024;
export const docxDigest = value => createHash("sha256").update(value).digest();
export const uploadedLetterheadDigest = (docx, fileName, sourceSha256, content) => createHash("sha256")
  .update(JSON.stringify([fileName, sourceSha256, content.summary.source, content.summary.fonts]))
  .update(docx).digest();

export async function readDocxUpload(request) {
  const chunks = []; let size = 0;
  if (Number(request.headers["content-length"]) > LETTERHEAD_DOCX_MAX_BYTES) return { error: 413 };
  for await (const chunk of request) {
    if ((size += chunk.length) > LETTERHEAD_DOCX_MAX_BYTES) return { error: 413 };
    chunks.push(chunk);
  }
  return size ? { value: Buffer.concat(chunks) } : { error: 400 };
}
const invalid = cause => { throw Object.assign(new Error("Unsupported letterhead DOCX", cause instanceof Error ? { cause } : undefined), { code: "INVALID_LETTERHEAD_DOCX" }); };
const nodes = (element, name) => Array.from(element.getElementsByTagNameNS(W, name));
const serialize = element => {
  for (const child of Array.from(element.childNodes)) if (child.nodeType === 7 && child.target?.toLowerCase() === "xml") element.removeChild(child);
  return strToU8(new XMLSerializer().serializeToString(element, { requireWellFormed: true }));
};

// Only ordinary, single-disk ZIPs are supported. Check local/central records,
// bound actual inflation in zlib, then verify the expanded size and checksum.
function unpack(buffer) {
  let end = buffer.length - 22;
  while (end >= Math.max(0, buffer.length - 65557) && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || buffer.readUInt32LE(end) !== 0x06054b50 || end + 22 + buffer.readUInt16LE(end + 20) !== buffer.length ||
      buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) invalid();
  const count = buffer.readUInt16LE(end + 10), central = buffer.readUInt32LE(end + 16);
  if (!count || count > 256 || count !== buffer.readUInt16LE(end + 8) || central + buffer.readUInt32LE(end + 12) !== end) invalid();
  const archive = Object.create(null), seen = new Set(), ranges = [];
  let offset = central, total = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50) invalid();
    const flags = buffer.readUInt16LE(offset + 8), method = buffer.readUInt16LE(offset + 10);
    const checksum = buffer.readUInt32LE(offset + 16), size = buffer.readUInt32LE(offset + 20), expanded = buffer.readUInt32LE(offset + 24);
    const nameSize = buffer.readUInt16LE(offset + 28), extraSize = buffer.readUInt16LE(offset + 30), commentSize = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42), next = offset + 46 + nameSize + extraSize + commentSize;
    if (next > end || flags & ~0x080e || ![0, 8].includes(method) || buffer.readUInt16LE(offset + 34) || expanded > MAX_UNPACKED_BYTES - total) invalid();
    const nameBytes = buffer.subarray(offset + 46, offset + 46 + nameSize), name = decoder.decode(nameBytes);
    if (!name || name.length > 220 || /[\\:\u0000]/u.test(name) || name.startsWith("/") || name.split("/").includes("..") ||
        seen.has(name.toLowerCase()) || /(?:vbaProject|activeX|embeddings|customUI|\.bin$|\.exe$|\.dll$|\.js$)/iu.test(name)) invalid();
    seen.add(name.toLowerCase());
    if (local + 30 > central || buffer.readUInt32LE(local) !== 0x04034b50 || buffer.readUInt16LE(local + 6) !== flags ||
        buffer.readUInt16LE(local + 8) !== method || buffer.readUInt16LE(local + 26) !== nameSize) invalid();
    const start = local + 30 + nameSize + buffer.readUInt16LE(local + 28), dataEnd = start + size;
    if (dataEnd > central || !buffer.subarray(local + 30, local + 30 + nameSize).equals(nameBytes)) invalid();
    if (!(flags & 8)) {
      if (buffer.readUInt32LE(local + 14) !== checksum || buffer.readUInt32LE(local + 18) !== size || buffer.readUInt32LE(local + 22) !== expanded) invalid();
    } else if ([14, 18, 22].some((position, index) => ![0, [checksum, size, expanded][index]].includes(buffer.readUInt32LE(local + position)))) invalid();
    let rangeEnd = dataEnd;
    if (flags & 8) {
      const descriptor = dataEnd + (dataEnd + 4 <= central && buffer.readUInt32LE(dataEnd) === 0x08074b50 ? 4 : 0);
      rangeEnd = descriptor + 12;
      if (rangeEnd > central || buffer.readUInt32LE(descriptor) !== checksum || buffer.readUInt32LE(descriptor + 4) !== size ||
          buffer.readUInt32LE(descriptor + 8) !== expanded) invalid();
    }
    ranges.push([local, rangeEnd]);
    const compressed = buffer.subarray(start, dataEnd);
    let bytes;
    if (method === 0) {
      if (size !== expanded) invalid();
      bytes = compressed;
    } else {
      const result = inflateRawSync(compressed, { maxOutputLength: Math.max(1, expanded), info: true });
      if (result.engine.bytesWritten !== compressed.length) invalid();
      bytes = result.buffer;
    }
    if (bytes.length !== expanded || crc32(bytes) !== checksum) invalid();
    total += bytes.length; archive[name] = bytes; offset = next;
  }
  if (offset !== end) invalid();
  ranges.sort((left, right) => left[0] - right[0]);
  if (ranges.some((range, index) => index && range[0] < ranges[index - 1][1])) invalid();
  return archive;
}

// Count markup before allocating a DOM. Quoted attributes, comments, CDATA and
// processing instructions do not contribute fake element boundaries.
function checkXmlBudget(text) {
  let cursor = 0, depth = 0, count = 0;
  while ((cursor = text.indexOf("<", cursor)) !== -1) {
    let terminator;
    if (text.startsWith("<!--", cursor)) terminator = "-->";
    else if (text.startsWith("<![CDATA[", cursor)) terminator = "]]>";
    else if (text.startsWith("<?", cursor)) terminator = "?>";
    if (terminator) {
      const end = text.indexOf(terminator, cursor + 2);
      if (end === -1 || ++count > 60000) invalid();
      cursor = end + terminator.length; continue;
    }
    if (text.startsWith("<!", cursor)) invalid();
    const closing = text[cursor + 1] === "/";
    let quote = "", end = cursor + 1;
    for (; end < text.length; end++) {
      const character = text[end];
      if (quote) { if (character === quote) quote = ""; }
      else if (character === '"' || character === "'") { quote = character; if (++count > 60000) invalid(); }
      else if (character === ">") break;
    }
    if (end === text.length) invalid();
    if (closing) { if (--depth < 0) invalid(); }
    else {
      if (++count > 60000 || depth + 1 > 96) invalid();
      if (text[end - 1] !== "/") depth++;
    }
    cursor = end + 1;
  }
  if (depth) invalid();
}

function parse(bytes) {
  const text = decoder.decode(bytes);
  if (/<!DOCTYPE|<!ENTITY|[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/iu.test(text)) invalid();
  checkXmlBudget(text);
  const document = new DOMParser({ onError: invalid }).parseFromString(text, "application/xml");
  const stack = [[document.documentElement, 0]];
  let count = 0;
  while (stack.length) {
    const [element, depth] = stack.pop();
    if (!element || depth > 96 || ++count > 60000) invalid();
    if ((element.namespaceURI === W && ["object", "altChunk", "subDoc", "control"].includes(element.localName)) ||
        element.localName === "OLEObject") invalid();
    if (element.namespaceURI === W && (/Change$/u.test(element.localName) || /^(?:ins|del|delText|delInstrText|moveFrom|moveTo|cellIns|cellDel|cellMerge|conflictIns|conflictDel)$/u.test(element.localName) ||
        /^(?:customXml)?(?:Ins|Del|MoveFrom|MoveTo|moveFrom|moveTo)Range(?:Start|End)$/u.test(element.localName))) invalid();
    for (const attribute of Array.from(element.attributes)) {
      if ((attribute.namespaceURI === W && /^rsid/u.test(attribute.localName)) ||
          (/^http:\/\/schemas\.microsoft\.com\/office\/word\/\d+\/wordml$/u.test(attribute.namespaceURI || "") && ["paraId", "textId"].includes(attribute.localName))) element.removeAttributeNode(attribute);
    }
    if (element.namespaceURI === W && ["instrText", "fldSimple"].includes(element.localName)) {
      const instruction = (element.localName === "fldSimple" ? element.getAttributeNS(W, "instr") : element.textContent).trim();
      if (!/^(PAGE|NUMPAGES)$/iu.test(instruction)) invalid();
    }
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === 7 || child.nodeType === 8 || (child.namespaceURI === W && ["commentRangeStart", "commentRangeEnd", "commentReference"].includes(child.localName))) element.removeChild(child);
      else if (child.nodeType === 1) stack.push([child, depth + 1]);
    }
  }
  for (const child of Array.from(document.childNodes)) if (child.nodeType === 7 || child.nodeType === 8) document.removeChild(child);
  return document;
}

function relationships(archive, part) {
  const name = posix.join(posix.dirname(part), "_rels", posix.basename(part) + ".rels");
  if (!archive[name]) return { name, rows: [] };
  const document = parse(archive[name]);
  if (document.documentElement.namespaceURI !== P || document.documentElement.localName !== "Relationships") invalid();
  const ids = new Set();
  const rows = Array.from(document.getElementsByTagNameNS(P, "Relationship")).map(element => {
    const id = element.getAttribute("Id"), target = element.getAttribute("Target"), type = element.getAttribute("Type");
    if (!id || ids.has(id) || !target || element.getAttribute("TargetMode") || /[\\:#?\u0000]/u.test(target) || target.startsWith("/")) invalid();
    ids.add(id);
    const resolved = posix.normalize(posix.join(posix.dirname(part), target));
    if (!resolved.startsWith("word/") || !archive[resolved]) invalid();
    return { id, target, type, resolved, element };
  });
  return { name, rows, document };
}

function filteredRelationships(rows) {
  const document = new DOMParser().parseFromString(`<Relationships xmlns="${P}"/>`, "application/xml");
  for (const row of rows) document.documentElement.appendChild(document.importNode(row.element, true));
  return serialize(document);
}

// Keep only a header and its reachable image/style/font dependencies. Never
// persist the uploaded document body, properties, comments or unrelated media.
export function extractLetterheadDocx(buffer) {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.length < 22 || buffer.length > LETTERHEAD_DOCX_MAX_BYTES || buffer.readUInt32LE(0) !== 0x04034b50) invalid();
    const archive = unpack(buffer);
    if (!archive["word/document.xml"] || !archive["[Content_Types].xml"]) invalid();
    // Validate even unused XML/relationships before extracting any dependency.
    for (const [name, bytes] of Object.entries(archive)) {
      if (/\.(xml|rels)$/iu.test(name)) {
        const document = parse(bytes);
        if (name.endsWith(".rels") && Array.from(document.getElementsByTagNameNS(P, "Relationship"))
          .some(element => element.getAttribute("TargetMode") || /^(?:https?|file|ftp):/iu.test(element.getAttribute("Target")))) invalid();
        archive[name] = serialize(document);
      }
    }
    const source = parse(archive["word/document.xml"]);
    if (source.documentElement.namespaceURI !== W || source.documentElement.localName !== "document") invalid();
    const body = nodes(source, "body")[0], sections = nodes(source, "sectPr");
    if (!body || sections.length !== 1) invalid();
    const section = sections[0], rels = relationships(archive, "word/document.xml");
    const references = nodes(section, "headerReference");
    const first = references.find(node => node.getAttributeNS(W, "type") === "first");
    const primary = references.find(node => node.getAttributeNS(W, "type") === "default");
    const useFirst = nodes(section, "titlePg").some(node => !["0", "false", "off"].includes(node.getAttributeNS(W, "val")));
    const chosen = useFirst ? first || primary : primary || first;
    let header, headerPart, headerRels, fromBody = false;
    if (chosen) {
      const relation = rels.rows.find(row => row.id === chosen.getAttributeNS(R, "id") && row.type === R + "/header");
      if (!relation) invalid();
      headerPart = relation.resolved; header = parse(archive[headerPart]);
      if (header.documentElement.namespaceURI !== W || header.documentElement.localName !== "hdr") invalid();
      headerRels = relationships(archive, headerPart);
    } else {
      fromBody = true; headerPart = "word/header1.xml";
      header = new DOMParser().parseFromString(`<w:hdr xmlns:w="${W}" xmlns:r="${R}"/>`, "application/xml");
      for (const attribute of Array.from(source.documentElement.attributes)) if (attribute.name.startsWith("xmlns")) {
        header.documentElement.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
      }
      for (const child of Array.from(body.childNodes)) if (child !== section) header.documentElement.appendChild(header.importNode(child, true));
      headerRels = rels;
    }
    if (!nodes(header, "t").some(node => node.textContent.trim()) && !nodes(header, "drawing").length && !nodes(header, "pict").length) invalid();
    if ((header.documentElement.textContent || "").length > 50000) invalid();
    const usedIds = new Set();
    for (const element of Array.from(header.getElementsByTagName("*"))) {
      for (const attribute of Array.from(element.attributes)) if (attribute.namespaceURI === R || attribute.localName === "relid") usedIds.add(attribute.value);
    }
    const selected = headerRels.rows.filter(row => usedIds.has(row.id));
    if ([...usedIds].some(id => !selected.some(row => row.id === id))) invalid();
    if (selected.some(row => row.type !== R + "/image")) invalid();
    const output = Object.create(null);
    const copy = (part, depth = 0) => {
      if (output[part]) return;
      if (depth > 8 || !/^word\/[\w./-]+\.(?:xml|png|jpe?g|gif|bmp|tiff?|emf|wmf|odttf|ttf)$/iu.test(part)) invalid();
      output[part] = archive[part];
      const dependencies = relationships(archive, part);
      if (dependencies.rows.length) {
        if (dependencies.rows.some(row => ![R + "/image", R + "/font", R + "/theme"].includes(row.type))) invalid();
        output[dependencies.name] = filteredRelationships(dependencies.rows);
        for (const row of dependencies.rows) copy(row.resolved, depth + 1);
      }
    };
    for (const row of selected) copy(row.resolved);
    output["word/header1.xml"] = serialize(header);
    if (selected.length) output["word/_rels/header1.xml.rels"] = filteredRelationships(selected);
    const context = rels.rows.filter(row => ["styles", "numbering", "fontTable", "theme"].some(name => row.type === R + "/" + name));
    for (const row of context) copy(row.resolved);
    const mainRels = new DOMParser().parseFromString(`<Relationships xmlns="${P}"/>`, "application/xml");
    for (const row of context) mainRels.documentElement.appendChild(mainRels.importNode(row.element, true));
    const relation = mainRels.createElementNS(P, "Relationship");
    relation.setAttribute("Id", "drhUploadedHeader"); relation.setAttribute("Type", R + "/header"); relation.setAttribute("Target", "header1.xml");
    mainRels.documentElement.appendChild(relation);
    output["word/_rels/document.xml.rels"] = serialize(mainRels);
    const clean = new DOMParser().parseFromString(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body/></w:document>`, "application/xml");
    const cleanBody = nodes(clean, "body")[0], cleanSection = clean.createElementNS(W, "w:sectPr");
    for (const child of Array.from(section.childNodes)) if (child.namespaceURI === W && ["pgSz", "pgMar", "bidi", "docGrid"].includes(child.localName)) cleanSection.appendChild(clean.importNode(child, true));
    for (const type of ["default"]) {
      const reference = clean.createElementNS(W, "w:headerReference");
      reference.setAttributeNS(W, "w:type", type); reference.setAttributeNS(R, "r:id", "drhUploadedHeader");
      cleanSection.insertBefore(reference, cleanSection.firstChild);
    }
    cleanBody.appendChild(clean.createElementNS(W, "w:p")); cleanBody.appendChild(cleanSection);
    output["word/document.xml"] = serialize(clean);
    output["_rels/.rels"] = strToU8(`<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`);
    const types = parse(archive["[Content_Types].xml"]);
    if (!Array.from(types.getElementsByTagNameNS(C, "Override")).some(node => node.getAttribute("PartName") === "/word/document.xml" && node.getAttribute("ContentType") === "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml")) invalid();
    for (const node of Array.from(types.documentElement.childNodes)) if (node.nodeType === 1 && node.localName === "Override" && !output[node.getAttribute("PartName").slice(1)]) types.documentElement.removeChild(node);
    const headerType = Array.from(types.getElementsByTagNameNS(C, "Override")).find(node => node.getAttribute("PartName") === "/word/header1.xml");
    if (!headerType) {
      const node = types.createElementNS(C, "Override"); node.setAttribute("PartName", "/word/header1.xml");
      node.setAttribute("ContentType", "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"); types.documentElement.appendChild(node);
    }
    output["[Content_Types].xml"] = serialize(types);
    const docx = Buffer.from(zipSync(output, { level: 6 }));
    if (docx.length > LETTERHEAD_DOCX_MAX_BYTES) invalid();
    return { docx, sha256: docxDigest(docx), summary: { source: fromBody ? "body" : "header",
      fonts: [...new Set(nodes(header, "rFonts").flatMap(node => ["ascii", "hAnsi", "cs"].map(key => node.getAttributeNS(W, key))).filter(value => value && value.length <= 100))].slice(0, 24) } };
  } catch (error) {
    if (error.code === "INVALID_LETTERHEAD_DOCX") throw error;
    invalid(error);
  }
}
