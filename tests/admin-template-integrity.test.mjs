import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { buildAdminDocument } from "../server/lib/admin-document-template.mjs";
import { readMinistryLetterhead } from "../server/lib/ministry-letterhead.mjs";
import { letterheadErrors } from "../src/shared/document-letterhead.js";

const literal = "literal $$ $& $` $'";
const expectedText = '<w:t xml:space="preserve">literal $$ $&amp; $` $&apos;</w:t>';

test("shared headings reject invalid XML scalar values before publication", () => {
  const valid = { republicAr: "الجمهورية الجزائرية", republicLatin: "Republic & State", ministryAr: "وزارة المحروقات", ministryLatin: "Ministry" };
  assert.deepEqual(letterheadErrors(valid), []);
  for (const value of ["Invalid\ufffe", "Invalid\uffff", "Invalid\ud800", "Invalid\udfff"]) {
    assert.deepEqual(letterheadErrors({ ...valid, ministryLatin: value }), ["ministryLatin"]);
  }
});

test("published shared headings replace only header text and preserve its supplied logo and source bytes", async () => {
  const original = await readMinistryLetterhead();
  const content = { republicAr: "الجمهورية الجزائرية", republicLatin: "Republic & State", ministryAr: "وزارة المحروقات", ministryLatin: "MINISTRY $$ $&" };
  const revised = await readMinistryLetterhead({ id: 2, version: 1, content, sourceSha256: original.metadata.letterheadSha256 });
  assert.match(strFromU8(revised.header), /Republic &amp; State/u);
  assert.match(strFromU8(revised.header), /MINISTRY \$\$ \$&amp;/u);
  assert.deepEqual(revised.logo, original.logo);
  assert.deepEqual(revised.original, original.original);
  assert.equal(revised.metadata.letterheadRevisionId, 2);
  await assert.rejects(readMinistryLetterhead({ id: 2, version: 1, content: { ...content, ministryLatin: "<script>" }, sourceSha256: original.metadata.letterheadSha256 }));
});

for (const source of ["title", "body", "employeeName"]) {
  test(`administrator document preserves replacement tokens in ${source} as literal text`, async () => {
    const template = { language: "fr", title: "Synthetic document", body: "{{employeeName}}", id: 1, version: 1 };
    const values = { employeeName: "Synthetic Employee" };
    if (source === "employeeName") values.employeeName = literal;
    else template[source] = literal;
    let xml;

    await buildAdminDocument(template, values, {
      convert: async docx => {
        xml = strFromU8(unzipSync(docx)["word/document.xml"]);
        return Buffer.from("%PDF-1.7\nSynthetic converter result\n%%EOF");
      }
    });

    assert.ok(xml.includes(expectedText), "template and personnel text must survive XML generation literally");
    assert.equal([...xml.matchAll(/<w:document\b/gu)].length, 1, "text must not duplicate the document element");
    assert.equal([...xml.matchAll(/<w:body\b/gu)].length, 1, "text must not reinsert the original document body");
  });
}
