import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import { unzipSync } from "fflate";
import { readMinistryTemplate } from "../../server/lib/ministry-docx.mjs";
import { readMinistryLetterhead, applyMinistryLetterhead } from "../../server/lib/ministry-letterhead.mjs";

const templateKeys = ["work-certificate", "visa-attestation", "employment-declaration", "installation-minutes",
  "annual-leave", "annual-leave-abroad", "exceptional-leave", "birth-leave", "circumcision-leave",
  "marriage-leave", "death-leave", "maternity-leave", "sick-leave"];

const sameBytes = (left, right) => Buffer.from(left).equals(Buffer.from(right));

async function identifyFilledTemplate(docx) {
  const filled = unzipSync(docx);
  assert.ok(filled["[Content_Types].xml"], "converter input must be an Office Open XML package");
  assert.ok(filled["word/document.xml"], "converter input must contain the Word document body");
  assert.ok(filled["word/styles.xml"], "converter input must retain the source Word styles");
  const names = Object.keys(filled).sort();
  const letterhead = await readMinistryLetterhead();
  for (const templateKey of templateKeys) {
    const source = await readMinistryTemplate(templateKey);
    const original = unzipSync(applyMinistryLetterhead(source.original, letterhead));
    if (JSON.stringify(names) !== JSON.stringify(Object.keys(original).sort())) continue;
    const mappedParts = new Set(Object.keys(source.specification.parts));
    const changed = names.filter(name => !sameBytes(original[name], filled[name]));
    if (!changed.length || changed.some(name => !mappedParts.has(name))) continue;
    if (names.some(name => !mappedParts.has(name) && !sameBytes(original[name], filled[name]))) continue;
    return { templateKey, metadata: { ...source.metadata, ...letterhead.metadata }, changedParts: changed, filled };
  }
  assert.fail("converter must receive a filled copy of one supplied ministry DOCX with all unmapped package parts intact");
}

async function syntheticTestPdf() {
  const pdf = new PDFDocument({ size: "A4", margin: 36, compress: false });
  const chunks = [];
  pdf.on("data", chunk => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    pdf.once("end", resolve);
    pdf.once("error", reject);
  });
  pdf.fontSize(10).text("Synthetic converter output used only by automated tests.");
  pdf.end();
  await done;
  return Buffer.concat(chunks);
}

export function createTestMinistryConverter() {
  const calls = [];
  const converter = async docx => {
    assert.ok(Buffer.isBuffer(docx), "the conversion seam must receive filled DOCX bytes");
    const source = await identifyFilledTemplate(docx);
    calls.push({ templateKey: source.templateKey, metadata: source.metadata, changedParts: source.changedParts,
      xml: Buffer.from(source.filled["word/document.xml"]).toString("utf8") });
    return syntheticTestPdf();
  };
  converter.calls = calls;
  return converter;
}

export async function assertConvertedSource(converter, templateKey, expectedText = [], fromIndex = 0) {
  const call = converter.calls.slice(fromIndex).find(item => item.templateKey === templateKey);
  assert.ok(call, `expected test converter to validate a filled ${templateKey} source template`);
  const xml = call.xml.replace(/&amp;/gu, "&").replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&quot;/gu, '"').replace(/&apos;/gu, "'");
  for (const value of expectedText) assert.ok(xml.includes(value), `filled DOCX source should contain ${value}`);
  return call;
}
