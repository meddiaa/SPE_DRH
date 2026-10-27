import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { readMinistryTemplate, fillTemplateXml, fillMinistryDocx } from "../server/lib/ministry-docx.mjs";
import { buildMinistryPaper, prepareMinistryDocx, nextCalendarDay } from "../server/lib/ministry-paper.mjs";
import { readMinistryLetterhead, applyMinistryLetterhead, defaultLetterheadContent } from "../server/lib/ministry-letterhead.mjs";

const manifest = JSON.parse(await readFile(new URL("../server/templates/ministry/fields.json", import.meta.url), "utf8"));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const textMarkup = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/gu;
const sample = {
  reference: "DEM-000123", issuedAt: "2026-10-13", employeeName: "موظف تجريبي", employeeGivenName: "Synthetic", employeeFamilyName: "Employee",
  grade: "مهندس دولة", employmentStart: "2020-01-02", employmentEnd: "2025-12-31", installationDate: "2020-01-02",
  appointmentDecisionNumber: "DEC-1", appointmentDecisionDate: "2020-01-01", appointmentEffectiveDate: "2020-01-02",
  startDate: "2026-10-14", endDate: "2026-10-16", days: 3, remainingBalance: 20,
  medicalCorrespondenceNumber: "MED-1", medicalCorrespondenceDate: "2026-10-12", medicalSource: "مديرية تجريبية",
  medicalCertificateDate: "2026-10-12", doctorName: "طبيب تجريبي", legalDecreeNumber: "LEG-1", legalDecreeDate: "2006-01-01",
  coveredEmployeeCategory: "فئة تجريبية", details: { relationship: "قريب تجريبي" }
};

test("leave paper refuses a stored day total that disagrees with its calendar period", async () => {
  for (const days of [null, 0, 2, 4]) {
    await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: "annual-leave", days }),
      { code: "ERR_MINISTRY_TEMPLATE_FIELDS" });
  }
});

test("all 13 original templates are pinned and remain private with complete verified mappings", async () => {
  assert.equal(Object.keys(manifest.templates).length, 13);
  for (const [key, specification] of Object.entries(manifest.templates)) {
    const { original, metadata } = await readMinistryTemplate(key);
    assert.equal(hash(original), specification.sha256);
    assert.equal(metadata.sourceSha256, specification.sourceSha256 || hash(original));
    assert.equal(metadata.renderedTemplateSha256, hash(original));
    assert.equal(metadata.templateVersion, manifest.version);
    const values = Object.fromEntries(Object.values(specification.parts).flat().map(field => [field.key, `TEST_${field.key}`]));
    const before = unzipSync(original);
    const after = unzipSync(fillMinistryDocx(original, specification, values));
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
    for (const part of Object.keys(before)) {
      if (!Object.hasOwn(specification.parts, part)) assert.deepEqual(after[part], before[part], `${key}: ${part} is byte-for-byte unchanged`);
      else {
        const originalXml = strFromU8(before[part]);
        const filledXml = strFromU8(after[part]);
        assert.equal(filledXml.replace(textMarkup, "TEXT"), originalXml.replace(textMarkup, "TEXT"),
          `${key}: run styles, paragraphs, tables, geometry and all non-text XML stay unchanged`);
        assert.doesNotMatch(filledXml, /DEMONSTRATION|UNSIGNED|RH VERIFICATION REQUIRED|Signature manuscrite DRH/u);
        for (const field of specification.parts[part]) assert.ok(filledXml.includes(`TEST_${field.key}`), `${key}: ${field.key} filled`);
      }
    }
  }
});

test("filling preserves nested paragraphs, split runs, static text and XML escaping", () => {
  const xml = '<w:p><w:r><w:t>Before </w:t></w:r><w:r><w:t>..</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>..</w:t></w:r><w:p><w:r><w:t>Inner</w:t></w:r></w:p><w:r><w:t> after</w:t></w:r></w:p>';
  const mapping = [{ paragraph: 0, start: 7, end: 11, expected: "....", key: "name" }];
  const filled = fillTemplateXml(xml, mapping, { name: 'محمد & "Ali"' });
  assert.match(filled, /محمد &amp; &quot;Ali&quot;/u);
  assert.match(filled, /<w:rPr><w:b\/><\/w:rPr><w:t><\/w:t>/u);
  assert.match(filled, /<w:t>Before <\/w:t>/u);
  assert.match(filled, /<w:t>Inner<\/w:t>/u);
  assert.match(filled, /<w:t> after<\/w:t>/u);
  assert.throws(() => fillTemplateXml(xml, [{ ...mapping[0], expected: "wrong" }], { name: "Test" }), /location changed/u);
  assert.throws(() => fillTemplateXml(xml, mapping, {}), /field unavailable/u);
  assert.throws(() => fillTemplateXml(xml, mapping, { name: "A\u0001B" }), /field unavailable/u);
});

test("saved identities and dates are inserted in original source, including confirmed French name order", async () => {
  const visaSample = { ...sample, grade: "Ingénieur" };
  const { docx, metadata } = await prepareMinistryDocx({ ...visaSample, templateKey: "visa-attestation" });
  const xml = strFromU8(unzipSync(docx)["word/document.xml"]);
  assert.match(xml, /Employee/u);
  assert.match(xml, /Synthetic/u);
  assert.ok(xml.indexOf("Employee") < xml.indexOf("Synthetic"));
  assert.match(xml, /02\/01\/2020/u);
  assert.match(xml, /2018-/u, "fixed source reference year is preserved");
  assert.match(xml, /Ministère de l’Energie/u, "fixed legacy ministry wording is preserved");
  assert.equal(metadata.templateKey, "visa-attestation");
  const local = await prepareMinistryDocx({ ...visaSample, templateKey: "visa-attestation", issuedAt: "2026-10-12T23:30:00Z" });
  assert.doesNotMatch(strFromU8(unzipSync(local.docx)["word/document.xml"]), /13\/10\/2026/u,
    "the issue date remains blank even when a server timestamp is supplied");
  const protectedIdentity = await prepareMinistryDocx({ ...visaSample, templateKey: "visa-attestation",
    details: { employeeFamilyName: "SpoofedFamily", employeeGivenName: "SpoofedGiven" } });
  assert.doesNotMatch(strFromU8(unzipSync(protectedIdentity.docx)["word/document.xml"]), /SpoofedFamily|SpoofedGiven/u,
    "supplementary request fields cannot replace server-resolved employee identity");
});

test("all complete source models fill without reconstructed prose; unfinished model and contradictory periods fail closed", async () => {
  for (const [key, specification] of Object.entries(manifest.templates)) {
    if (!specification.usable) {
      await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: key }), { code: "ERR_MINISTRY_TEMPLATE_PROVISIONAL" });
      continue;
    }
    const input = { ...sample, templateKey: key, ...(key === "visa-attestation" ? { grade: "Ingénieur" } : {}),
      ...(key === "maternity-leave" ? { days: 150, endDate: "2027-03-12" } : {}) };
    const { docx } = await prepareMinistryDocx(input);
    assert.ok(docx.length > 1000);
  }
  await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: "birth-leave", days: 4 }), { code: "ERR_MINISTRY_TEMPLATE_FIELDS" });
  await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: "maternity-leave", days: 98 }), { code: "ERR_MINISTRY_TEMPLATE_FIELDS" });
  await assert.rejects(prepareMinistryDocx({ templateKey: "not-a-template" }), /Unknown ministry template/u);
});

test("conversion receives the filled original DOCX and carries source provenance without changing PDF bytes", async () => {
  const expected = Buffer.from("%PDF-1.7\nSynthetic converter test\n%%EOF");
  const result = await buildMinistryPaper({ ...sample, templateKey: "employment-declaration" }, { convert: async docx => {
    const xml = strFromU8(unzipSync(docx)["word/document.xml"]);
    assert.match(xml, /موظف تجريبي/u);
    return expected;
  } });
  assert.deepEqual(result, expected);
  assert.equal(result.sourceTemplate.sourceSha256, manifest.templates["employment-declaration"].sourceSha256 || manifest.templates["employment-declaration"].sha256);
  await assert.rejects(buildMinistryPaper({ ...sample, templateKey: "employment-declaration" }, {
    convert: async () => Buffer.from("not a PDF") }), { code: "WORD_PDF_INVALID_OUTPUT" });
  assert.equal(nextCalendarDay("2026-12-31"), "2027-01-01");
  assert.equal(nextCalendarDay("invalid"), null);
});

test("source-language validation blocks wrong-script identity and linguistic fields before conversion", async () => {
  for (const override of [{ employeeName: "Test Employee" }, { grade: "Engineer" }, { grade: "مهندس Engineer" }, { employeeName: "محمد Αλέξης" }]) {
    await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: "annual-leave", ...override }),
      { code: "ERR_MINISTRY_TEMPLATE_FIELDS" });
  }
  await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: "visa-attestation", grade: "Ingénieur", employeeGivenName: "محمد" }),
    { code: "ERR_MINISTRY_TEMPLATE_FIELDS" });
  await assert.rejects(prepareMinistryDocx({ ...sample, templateKey: "sick-leave", doctorName: "Test Doctor" }),
    { code: "ERR_MINISTRY_TEMPLATE_FIELDS" });
});

test("shared published headings apply to every complete ministry paper without altering its body or other package parts", async () => {
  const source = await readMinistryLetterhead();
  const letterheadOverride = { id: 3, version: 2, sourceSha256: source.metadata.letterheadSha256,
    content: { ...defaultLetterheadContent(source), ministryLatin: "SYNTHETIC SHARED HEADING" } };
  for (const [templateKey, specification] of Object.entries(manifest.templates)) {
    if (specification.usable === false) continue;
    const input = { ...sample, templateKey, ...(templateKey === "visa-attestation" ? { grade: "Ingénieur" } : {}),
      ...(templateKey === "maternity-leave" ? { days: 150, endDate: "2027-03-12" } : {}) };
    const original = unzipSync((await prepareMinistryDocx(input)).docx);
    const changed = await prepareMinistryDocx(input, { letterheadOverride });
    const parts = unzipSync(changed.docx);
    assert.deepEqual(Object.keys(parts).sort(), Object.keys(original).sort());
    for (const name of Object.keys(original)) if (name !== "word/header2.xml") assert.deepEqual(parts[name], original[name], `${templateKey}: ${name}`);
    assert.match(strFromU8(parts["word/header2.xml"]), /SYNTHETIC SHARED HEADING/u);
    assert.equal(changed.metadata.letterheadRevisionId, 3);
    assert.match(changed.metadata.letterheadContentSha256, /^[a-f0-9]{64}$/u);
  }
});

test("all new papers use the supplied letterhead, exact logo and header fonts, preserving the entire body except filled blanks", async () => {
  const letterhead = await readMinistryLetterhead();
  const sourcesBefore = new Map();
  assert.match(strFromU8(letterhead.header), /Diwani Letter/u);
  assert.match(strFromU8(letterhead.header), /Monotype Corsiva/u);
  const headerText = [...strFromU8(letterhead.header).matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(match => match[1]).join("");
  const originalHeader = strFromU8(unzipSync(letterhead.original)["word/header1.xml"]);
  assert.deepEqual(letterhead.header, unzipSync(letterhead.original)["word/header1.xml"], "header XML is copied byte-for-byte");
  assert.deepEqual(letterhead.relationships, unzipSync(letterhead.original)["word/_rels/header1.xml.rels"], "header relationships are copied byte-for-byte");
  assert.deepEqual(letterhead.logo, unzipSync(letterhead.original)["word/media/image1.jpeg"], "the original embedded seal is not substituted");
  const originalText = [...originalHeader.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(match => match[1]).join("");
  assert.equal(headerText, originalText, "all supplied header text is preserved exactly");
  assert.match(headerText, /MINISTRY OF HYDROCARBONS ET DES MINES/u, "supplied wording is not rewritten");
  for (const [key, specification] of Object.entries(manifest.templates)) {
    const source = await readMinistryTemplate(key);
    sourcesBefore.set(key, hash(source.original));
    if (!specification.usable) continue;
    const { docx, metadata } = await prepareMinistryDocx({ ...sample, templateKey: key,
      ...(key === "visa-attestation" ? { grade: "Ingénieur" } : {}),
      ...(key === "maternity-leave" ? { days: 150, endDate: "2027-03-12" } : {}) });
    const after = unzipSync(docx);
    const before = unzipSync(source.original);
    assert.deepEqual(after["word/header2.xml"], letterhead.header);
    assert.deepEqual(after["word/media/image1.jpeg"], letterhead.logo);
    assert.deepEqual(after["word/_rels/header2.xml.rels"], letterhead.relationships);
    assert.equal(metadata.letterheadSha256, hash(letterhead.original));
    assert.equal(metadata.logoSha256, hash(letterhead.logo));
    assert.equal(metadata.printedReference, "handwritten");
    assert.equal(metadata.printedIssueDate, "handwritten");
    assert.equal(metadata.letterheadVersion, 2);
    assert.equal(metadata.fonts[0].family, "Diwani Letter");
    for (const part of Object.keys(before)) {
      if (["word/header2.xml", "word/_rels/header2.xml.rels", "[Content_Types].xml"].includes(part)) continue;
      if (Object.hasOwn(specification.parts, part)) {
        assert.equal(strFromU8(after[part]).replace(textMarkup, "TEXT"), strFromU8(before[part]).replace(textMarkup, "TEXT"),
          `${key}: body formatting, positions and styles preserved`);
      } else assert.deepEqual(after[part], before[part], `${key}: ${part} unchanged`);
    }
    const xml = strFromU8(after["word/document.xml"]);
    assert.doesNotMatch(xml, /000123|DEM-/u, "the internal serial is never printed");
    // Both exact original blanks must remain unchanged, at their source offsets.
    const manualFields = specification.parts["word/document.xml"].filter(field => ["reference", "issuedAt"].includes(field.key));
    assert.ok(manualFields.some(field => field.key === "reference"), `${key}: serial blank identified`);
    assert.ok(manualFields.some(field => field.key === "issuedAt"), `${key}: issue-date blank identified`);
    const checked = fillTemplateXml(xml, manualFields, { reference: "HANDWRITTEN_NUMBER", issuedAt: "HANDWRITTEN_DATE" });
    assert.match(checked, /HANDWRITTEN_NUMBER/u);
    assert.match(checked, /HANDWRITTEN_DATE/u);
  }
  for (const [key, originalHash] of sourcesBefore) {
    assert.equal(hash((await readMinistryTemplate(key)).original), originalHash, `${key}: source file never overwritten`);
  }
  assert.equal(hash((await readMinistryLetterhead()).original), hash(letterhead.original), "supplied letterhead never overwritten");
});

test("unexpected letterhead targets fail closed rather than editing an unreviewed document", async () => {
  const letterhead = await readMinistryLetterhead();
  const { zipSync } = await import("fflate");
  assert.throws(() => applyMinistryLetterhead(Buffer.from(zipSync({})), letterhead), /Unexpected ministry header/u);
});
