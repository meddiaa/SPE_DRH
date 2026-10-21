import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { buildAdminDocument } from "../server/lib/admin-document-template.mjs";

const literal = "literal $$ $& $` $'";
const expectedText = '<w:t xml:space="preserve">literal $$ $&amp; $` $&apos;</w:t>';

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
