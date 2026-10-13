import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { cleanXml } from "../scripts/clean-ministry-template-annotations.mjs";

const manifestBytes = await readFile(new URL("../server/templates/ministry/fields.json", import.meta.url));
const manifest = JSON.parse(manifestBytes);
const documentation = JSON.parse(await readFile(new URL("../docs/ministry-template-fields.json", import.meta.url), "utf8"));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const textValues = xml => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(match => match[1]);

test("cleanup removes red annotation shapes while retaining body text and masthead", () => {
  const source = '<w:p><w:r><w:t>Administrative text kept</w:t></w:r>' +
    '<mc:AlternateContent><mc:Choice><w:drawing><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>Police de caractère : Arial</w:t></w:r></w:p></w:txbxContent><wps:spPr><a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></wps:spPr></wps:wsp></w:drawing></mc:Choice></mc:AlternateContent>' +
    '<mc:AlternateContent><mc:Choice><w:drawing><wps:wsp><wps:spPr><a:prstGeom prst="line"/><a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:headEnd type="triangle"/></a:ln></wps:spPr></wps:wsp></w:drawing></mc:Choice></mc:AlternateContent>' +
    '<mc:AlternateContent><mc:Choice><w:drawing><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>وزارة الطاقة</w:t></w:r></w:p></w:txbxContent><wps:spPr><a:ln><a:noFill/></a:ln></wps:spPr></wps:wsp></w:drawing></mc:Choice></mc:AlternateContent></w:p>';
  const result = cleanXml(source);
  assert.equal(result.removedAnnotationText, 1);
  assert.equal(result.removedRedLines, 1);
  assert.match(result.xml, /Administrative text kept/u);
  assert.match(result.xml, /وزارة الطاقة/u);
  assert.doesNotMatch(result.xml, /Police de caractère|FF0000/u);
});

test("all ministry runtime templates are annotation-clean derivatives with verified provenance", async () => {
  assert.equal(manifest.version, 3);
  assert.deepEqual(documentation, manifest);
  assert.equal(Object.keys(manifest.templates).length, 13);

  for (const [key, specification] of Object.entries(manifest.templates)) {
    const bytes = await readFile(new URL(`../server/templates/ministry/${specification.file}`, import.meta.url));
    assert.equal(hash(bytes), specification.sha256, `${key}: cleaned derivative checksum`);
    assert.match(specification.sourceSha256, /^[a-f\d]{64}$/u, `${key}: original source checksum retained`);
    assert.ok(specification.sourceSha256 !== specification.sha256, `${key}: source and derivative hashes are distinct`);
    assert.ok(specification.cleanup.removedAnnotationText > 0, `${key}: annotation text removals recorded`);
    assert.ok(specification.cleanup.removedRedLines > 0, `${key}: red line removals recorded`);

    const archive = unzipSync(bytes);
    for (const [name, content] of Object.entries(archive)) {
      if (!/^word\/(?:document|header\d+|footer\d+)\.xml$/u.test(name)) continue;
      const xml = strFromU8(content);
      const text = textValues(xml).join(" ");
      assert.doesNotMatch(text, /(?:Police de caract[eè]re|Taille\s*:|sauts? de lignes?|\b\d+(?:[,.]\d+)?\s*cm\b|Espace signature|Param[eè]tre de police)/iu,
        `${key}: annotation wording removed from ${name}`);
      assert.doesNotMatch(xml, /<(?:a:ln\b[^>]*>[\s\S]*?<a:srgbClr\b[^>]*val=["'](?:FF0000|C00000|E60000)["'][\s\S]*?<\/a:ln>|v:line\b[^>]*strokecolor=["']red["'])/iu,
        `${key}: red line/arrow removed from ${name}`);
    }
    const combinedText = Object.entries(archive).filter(([name]) => /^word\/(?:document|header\d+|footer\d+)\.xml$/u.test(name))
      .flatMap(([, content]) => textValues(strFromU8(content))).join("");
    assert.match(combinedText, /وزارة/u, `${key}: ministry masthead text retained`);
  }
});
