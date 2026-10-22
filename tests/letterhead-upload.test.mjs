import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, zipSync, strToU8, strFromU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import * as uploads from "../server/lib/letterhead-upload.mjs";
import { readMinistryLetterhead } from "../server/lib/ministry-letterhead.mjs";
import { DOMParser } from "@xmldom/xmldom";

function changeZipEntry(buffer, name, change) {
  const archive = Buffer.from(buffer);
  for (let offset = 0; offset < archive.length - 46; offset++) {
    if (archive.readUInt32LE(offset) !== 0x02014b50) continue;
    const length = archive.readUInt16LE(offset + 28);
    if (archive.subarray(offset + 46, offset + 46 + length).toString() === name) {
      change(archive, offset, archive.readUInt32LE(offset + 42));
      return archive;
    }
  }
  throw new Error("Missing synthetic ZIP entry");
}

test("DOCX extraction retains the supplied header, images and fonts while removing body and metadata", async () => {
  const source = await readMinistryLetterhead();
  const parts = unzipSync(source.original);
  parts["word/document.xml"] = strToU8(strFromU8(parts["word/document.xml"]).replace(/<w:body[^>]*>/u,
    '<w:body><w:p><w:r><w:t>PRIVATE BODY MUST NOT BE STORED</w:t></w:r></w:p>'));
  const extracted = uploads.extractLetterheadDocx(Buffer.from(zipSync(parts)));
  const clean = unzipSync(extracted.docx);
  assert.doesNotMatch(strFromU8(clean["word/document.xml"]), /PRIVATE BODY/u);
  assert.match(strFromU8(clean["word/header1.xml"]), /وزارة/u);
  assert.ok(Object.keys(clean).some(name => name.startsWith("word/media/")));
  assert.ok(clean["word/styles.xml"]);
  assert.ok(!Object.keys(clean).some(name => name.startsWith("docProps/")));
});

test("DOCX upload rejects executable packages, external relationships and malformed XML", async () => {
  assert.equal(typeof uploads.extractLetterheadDocx, "function");
  const source = await readMinistryLetterhead();
  for (const change of [
    parts => { parts["word/vbaProject.bin"] = new Uint8Array([1]); },
    parts => { parts["word/_rels/header1.xml.rels"] = strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="image" Target="https://example.test/private" TargetMode="External"/></Relationships>'); },
    parts => { parts["word/header1.xml"] = strToU8('<!DOCTYPE x [<!ENTITY x SYSTEM "file:///secret">]><x>&x;</x>'); }
  ]) {
    const parts = unzipSync(source.original); change(parts);
    assert.throws(() => uploads.extractLetterheadDocx(Buffer.from(zipSync(parts))));
  }
  assert.throws(() => uploads.extractLetterheadDocx(Buffer.from("not a Word file")));
});

test("DOCX upload bounds actual inflation and verifies entry integrity", async () => {
  const parts = unzipSync((await readMinistryLetterhead()).original);
  parts["padding.dat"] = new Uint8Array(128 * 1024).fill(65);
  const packed = Buffer.from(zipSync(parts));
  const forgedSize = changeZipEntry(packed, "padding.dat", (archive, central, local) => {
    archive.writeUInt32LE(1, central + 24);
    archive.writeUInt32LE(1, local + 22);
  });
  assert.throws(() => uploads.extractLetterheadDocx(forgedSize), { code: "INVALID_LETTERHEAD_DOCX" });
  const forgedCrc = changeZipEntry(packed, "padding.dat", (archive, central, local) => {
    archive.writeUInt32LE(0, central + 16);
    archive.writeUInt32LE(0, local + 14);
  });
  assert.throws(() => uploads.extractLetterheadDocx(forgedCrc), { code: "INVALID_LETTERHEAD_DOCX" });
});

test("DOCX extraction accepts stored and deflated ZIP entries with data descriptors", async () => {
  const parts = unzipSync((await readMinistryLetterhead()).original);
  for (const Entry of [ZipPassThrough, ZipDeflate]) {
    const chunks = [];
    const archive = new Zip((error, chunk) => { if (error) throw error; chunks.push(Buffer.from(chunk)); });
    for (const [name, bytes] of Object.entries(parts)) {
      const entry = new Entry(name); archive.add(entry); entry.push(bytes, true);
    }
    archive.end();
    const clean = unzipSync(uploads.extractLetterheadDocx(Buffer.concat(chunks)).docx);
    assert.match(strFromU8(clean["word/header1.xml"]), /وزار/u);
    assert.ok(clean["word/styles.xml"]);
  }
});

test("DOCX extraction removes XML comments and document root metadata", async () => {
  const parts = unzipSync((await readMinistryLetterhead()).original);
  parts["word/document.xml"] = strToU8(strFromU8(parts["word/document.xml"])
    .replace("<w:body", '<!--SYNTHETIC_PRIVATE--><private xmlns="urn:synthetic">SYNTHETIC_PRIVATE</private><w:body'));
  for (const name of ["word/header1.xml", "word/styles.xml", "[Content_Types].xml"]) {
    parts[name] = strToU8(strFromU8(parts[name]).replace(/(<[^!?][^>]*>)/u, "$1<!--SYNTHETIC_PRIVATE-->"));
  }
  const clean = unzipSync(uploads.extractLetterheadDocx(Buffer.from(zipSync(parts))).docx);
  for (const [name, bytes] of Object.entries(clean)) if (/\.(?:xml|rels)$/u.test(name)) {
    assert.doesNotMatch(strFromU8(bytes), /SYNTHETIC_PRIVATE/u, name);
  }
});

test("DOCX upload rejects tracked text and formatting revisions", async () => {
  for (const revision of [
    '<w:del w:author="SYNTHETIC_AUTHOR"><w:r><w:delText>SYNTHETIC_PRIVATE</w:delText></w:r></w:del>',
    '<w:ins w:author="SYNTHETIC_AUTHOR"><w:r><w:t>Inserted</w:t></w:r></w:ins>',
    '<w:pPr><w:pPrChange w:author="SYNTHETIC_AUTHOR"><w:pPr/></w:pPrChange></w:pPr>'
  ]) {
    const parts = unzipSync((await readMinistryLetterhead()).original);
    parts["word/header1.xml"] = strToU8(strFromU8(parts["word/header1.xml"]).replace(/(<w:p(?:\s[^>]*)?>)/u, "$1" + revision));
    assert.throws(() => uploads.extractLetterheadDocx(Buffer.from(zipSync(parts))), { code: "INVALID_LETTERHEAD_DOCX" });
  }
});

test("DOCX upload rejects excessive XML nodes and depth before constructing a DOM", async t => {
  const parse = DOMParser.prototype.parseFromString;
  let oversizedParsed = false;
  t.mock.method(DOMParser.prototype, "parseFromString", function (text, ...args) {
    if (text.includes("urn:synthetic-budget")) oversizedParsed = true;
    return parse.call(this, text, ...args);
  });
  for (const content of ["<n/>".repeat(60001), "<n>".repeat(97) + "</n>".repeat(97)]) {
    const parts = unzipSync((await readMinistryLetterhead()).original);
    parts["unused.xml"] = strToU8('<root xmlns="urn:synthetic-budget">' + content + "</root>");
    assert.throws(() => uploads.extractLetterheadDocx(Buffer.from(zipSync(parts))), { code: "INVALID_LETTERHEAD_DOCX" });
    assert.equal(oversizedParsed, false, "resource limits must apply before DOM allocation");
  }
});
