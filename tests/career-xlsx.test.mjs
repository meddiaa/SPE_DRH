import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import test from "node:test";
import { buildCareerRegisterXlsx } from "../server/lib/career-xlsx.mjs";

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZip(buffer) {
  const files = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const expectedCrc = buffer.readUInt32LE(offset + 14);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = buffer.toString("utf8", nameStart, nameStart + nameLength);
    const dataStart = nameStart + nameLength + extraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 8 ? inflateRawSync(compressed) : compressed;
    assert.equal(method === 0 || method === 8, true, `unsupported ZIP method ${method}`);
    assert.equal(crc32(data), expectedCrc, `bad CRC for ${name}`);
    files.set(name, data.toString("utf8"));
    offset = dataStart + compressedSize;
  }
  const directoryStart = offset;
  let directoryCount = 0;
  while (buffer.readUInt32LE(offset) === 0x02014b50) {
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    offset += 46 + nameLength + extraLength + commentLength;
    directoryCount += 1;
  }
  assert.equal(directoryCount, files.size, "central directory lists every part");
  assert.equal(buffer.readUInt32LE(offset), 0x06054b50, "ZIP end record follows central directory");
  assert.equal(buffer.readUInt16LE(offset + 8), files.size);
  assert.equal(buffer.readUInt32LE(offset + 12), offset - directoryStart);
  assert.equal(buffer.readUInt32LE(offset + 16), directoryStart);
  return files;
}

const columns = [
  { property: "nin", label: { fr: "NIN", en: "NIN", ar: "رقم التعريف" } },
  { property: "name", label: { fr: "Nom & prénom", en: "Name <Employee>", ar: "الاسم" } },
  { property: "comment", label: { fr: "Note", en: "Note", ar: "ملاحظة" } }
];

test("buildCareerRegisterXlsx returns valid localized OOXML with inline string cells", () => {
  const samples = [
    { lang: "fr", sheet: "État civil", heading: "Nom &amp; prénom", rtl: false },
    { lang: "en", sheet: "Civil Status", heading: "Name &lt;Employee&gt;", rtl: false },
    { lang: "ar", sheet: "الحالة المدنية", heading: "رقم التعريف", rtl: true }
  ];
  for (const { lang, sheet, heading, rtl } of samples) {
    const workbook = buildCareerRegisterXlsx({ section: "civil", lang, columns, rows: [{
      nin: "001234567890123456",
      name: "A & B <Staff>",
      comment: "=HYPERLINK(\"https://example.invalid\",\"x\")"
    }] });
    assert.ok(Buffer.isBuffer(workbook));
    const files = readZip(workbook);
    assert.deepEqual([...files.keys()].sort(), [
      "[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels",
      "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"
    ]);
    const workbookXml = files.get("xl/workbook.xml");
    const sheetXml = files.get("xl/worksheets/sheet1.xml");
    assert.match(workbookXml, new RegExp(`name="${sheet}"`, "u"));
    assert.match(sheetXml, rtl ? /rightToLeft="1"/u : /sheetViews/u);
    assert.ok(sheetXml.includes(heading));
    assert.match(sheetXml, /<autoFilter ref="A1:C2"\/>/u);
    assert.match(sheetXml, /<pane ySplit="1" topLeftCell="A2"/u);
    assert.match(sheetXml, /<col min="1" max="1" width="\d+(?:\.\d+)?" customWidth="1"\/>/u);
    assert.match(sheetXml, /<pageSetup orientation="landscape" fitToWidth="1"/u);
    assert.match(sheetXml, /<c r="A1" s="1" t="inlineStr">/u);
    assert.match(sheetXml, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">001234567890123456<\/t><\/is><\/c>/u);
    assert.match(sheetXml, /A &amp; B &lt;Staff&gt;/u);
    assert.match(sheetXml, /=HYPERLINK/u);
    assert.equal(/<f(?:\s|>)/u.test(sheetXml), false, "untrusted text must not become a formula");
    assert.match(sheetXml, /<c r="C2" t="inlineStr">/u);
  }
});

test("buildCareerRegisterXlsx removes invalid XML characters and uses a safe fallback sheet name", () => {
  const workbook = buildCareerRegisterXlsx({ section: "a/b:*?c", lang: "en", columns: [
    { property: "value", label: { en: "Value" } }
  ], rows: [{ value: `safe\u0001 text\u000b and 1234567890123456789012345` }] });
  const files = readZip(workbook);
  const worksheet = files.get("xl/worksheets/sheet1.xml");
  const workbookXml = files.get("xl/workbook.xml");
  assert.equal(/[\u0001\u000b]/u.test(worksheet), false);
  assert.match(workbookXml, /name="[^\[\]:*?\\/]{1,31}"/u);
  assert.ok(worksheet.includes("safe text and 1234567890123456789012345"));
});

test("buildCareerRegisterXlsx keeps all formula-like prefixes as inline strings", () => {
  const workbook = buildCareerRegisterXlsx({ section: "civil", lang: "en", columns: [
    { property: "equals", label: { en: "Equals" } },
    { property: "plus", label: { en: "Plus" } },
    { property: "minus", label: { en: "Minus" } },
    { property: "at", label: { en: "At" } }
  ], rows: [{ equals: "=1+1", plus: "+SUM(A1:A2)", minus: "-1+2", at: "@SUM(A1:A2)" }] });
  const worksheet = readZip(workbook).get("xl/worksheets/sheet1.xml");
  for (const [column, value] of [["A", "=1+1"], ["B", "+SUM(A1:A2)"], ["C", "-1+2"], ["D", "@SUM(A1:A2)"]]) {
    assert.ok(worksheet.includes(`<c r="${column}2" t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`));
  }
  assert.equal(/<f(?:\s|>)/u.test(worksheet), false);
});
