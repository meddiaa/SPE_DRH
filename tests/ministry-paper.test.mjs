import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { readMinistryTemplate, fillTemplateXml, fillMinistryDocx } from "../server/lib/ministry-docx.mjs";
import { buildMinistryPaper, prepareMinistryDocx, nextCalendarDay } from "../server/lib/ministry-paper.mjs";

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
  assert.match(strFromU8(unzipSync(local.docx)["word/document.xml"]), /13\/10\/2026/u,
    "issue date follows the ministry's Algeria timezone, including the UTC midnight boundary");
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
