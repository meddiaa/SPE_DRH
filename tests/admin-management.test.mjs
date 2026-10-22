import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { accountInputErrors, templateInputErrors, fillDocumentText } from "../src/shared/admin-management.js";
import { buildAdminDocument, originalTextTemplate } from "../server/lib/admin-document-template.mjs";
import { readMinistryLetterhead, defaultLetterheadContent } from "../server/lib/ministry-letterhead.mjs";

const template = { language: "fr", title: "Attestation", body: "Employé : {{employeeName}}\nN° : {{outgoingNumber}}\nDate : {{deliveryDate}}" };
test("managed accounts accept only fixed roles, strong passwords and versioned employee links", () => {
  const account = { username: "agent@example.com", password: "Synthetic password 12345", role: "hr", employeeId: 2, expectedCivilVersion: 1 };
  assert.deepEqual(accountInputErrors(account), []);
  for (const [key, value] of [["role", "superuser"], ["password", "short"], ["password", "Contains\ncontrol12345"],
    ["username", "<script>"], ["employeeId", "2"], ["expectedCivilVersion", 0]]) {
    assert.ok(accountInputErrors({ ...account, [key]: value }).length);
  }
});

test("managed passwords accept 12 characters and passphrases without imposing composition rules", () => {
  const account = { username: "agent@example.com", role: "employee", employeeId: 2, expectedCivilVersion: 1 };
  for (const password of ["a".repeat(12), "use a phrase", "A".repeat(128), "\u0645".repeat(12), "\u{1f512}".repeat(12)]) {
    assert.deepEqual(accountInputErrors({ ...account, password }), []);
  }
  for (const password of ["a".repeat(11), "A".repeat(129), "password\nlong", "hidden\u202etext-value"]) {
    assert.ok(accountInputErrors({ ...account, password }).includes("password"));
  }
});
test("template text allows only declared fields and preserves manual serial/date blanks", () => {
  assert.deepEqual(templateInputErrors(template), []);
  assert.equal(fillDocumentText(template, {}).missing[0], "employeeName");
  const result = fillDocumentText(template, { employeeName: "Synthetic Person", outgoingNumber: "SECRET", deliveryDate: "2026-01-01" });
  assert.match(result.body, /Synthetic Person/u); assert.doesNotMatch(result.body, /SECRET|2026/u);
  for (const body of ["{{nin}}", "{{password}}", "{{constructor}}", "{{ employeeName }}", "${process.env.SECRET}", "<script>x</script>", "Hello\u202eWorld"]) {
    assert.ok(templateInputErrors({ ...template, body }).includes("body"), body);
  }
});
test("all four existing document models can initialize the editor from their supplied source text", async () => {
  for (const key of ["work-certificate", "visa-attestation", "employment-declaration", "installation-minutes"]) {
    const result = await originalTextTemplate({ template_key: key, name_fr: "Attestation", name_ar: "شهادة" });
    assert.deepEqual(templateInputErrors(result), [], key);
    assert.match(result.body, /\{\{employee(?:Name|GivenName|FamilyName)\}\}/u);
  }
});
test("custom text is XML-escaped, uses the pinned letterhead, and records the revision checksum", async () => {
  let xml;
  const pdf = await buildAdminDocument({ ...template, id: 4, version: 2 }, { employeeName: "A & B <C>" }, {
    convert: async docx => {
      const archive = unzipSync(docx); xml = strFromU8(archive["word/document.xml"]);
      assert.ok(archive["word/header2.xml"]); assert.ok(archive["word/media/image1.jpeg"]);
      assert.match(xml, /<w:sectPr/u); return Buffer.from("%PDF-1.4\nsynthetic");
    }
  });
  assert.match(xml, /A &amp; B &lt;C&gt;/u); assert.doesNotMatch(xml, /<C>/u);
  assert.equal(pdf.sourceTemplate.templateRevisionId, 4);
  assert.match(pdf.sourceTemplate.contentSha256, /^[a-f0-9]{64}$/u);
  assert.equal(pdf.sourceTemplate.printedReference, "handwritten");
});

test("Word converts administrator text templates in Arabic, French and English", {
  skip: process.env.WORD_PDF_INTEGRATION !== "1" ? "Set WORD_PDF_INTEGRATION=1 for the installed Word converter" : false
}, async () => {
  const source = await readMinistryLetterhead();
  const letterheadOverride = { id: 1, version: 1, sourceSha256: source.metadata.letterheadSha256,
    content: { ...defaultLetterheadContent(source), ministryLatin: "SYNTHETIC SHARED MINISTRY" } };
  for (const language of ["ar", "fr", "en"]) {
    const pdf = await buildAdminDocument({ language, title: language === "ar" ? "شهادة عمل" : "Attestation",
      body: "{{employeeName}}\n{{employeeNumber}}\n{{outgoingNumber}}\n{{deliveryDate}}", id: 1, version: 1 },
    { employeeName: language === "ar" ? "موظف تجريبي" : "Synthetic Employee", employeeNumber: "TEST-001" }, { letterheadOverride });
    assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))); assert.ok(pdf.length > 1000);
    assert.equal(pdf.sourceTemplate.templateRevisionId, 1);
    assert.equal(pdf.sourceTemplate.letterheadRevisionId, 1);
  }
});
