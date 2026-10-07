// Offline maintenance utility. No employee data or network calls.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";

const reference = new URL("../database/reference/geography/", import.meta.url);
const source = JSON.parse(await readFile(new URL("communes-source.json", reference), "utf8"));
const corrections = JSON.parse(await readFile(new URL("2026-corrections.json", reference), "utf8"));
const originalWilayas = JSON.parse(await readFile(new URL("wilayas-source.json", reference), "utf8"));
const parentCodes = { 59: 3, 60: 5, 61: 7, 62: 12, 63: 13, 64: 14, 65: 17, 66: 17, 67: 26, 68: 28, 69: 32 };
const normalized = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/gu, "");
const corrected = new Map();

for (const row of corrections.julyRows) {
  const candidates = source.filter(commune => (parentCodes[Number(commune.wilaya_code)] ?? Number(commune.wilaya_code)) ===
    (parentCodes[row.wilaya] ?? row.wilaya));
  const mapped = row.communes.map(name => {
    const alias = corrections.transliterationAliases.find(item => item.wilaya === row.wilaya && item.name === name);
    const matches = candidates.filter(commune => alias ? commune.id === alias.id : normalized(commune.commune_name_ascii) === normalized(name));
    assert.equal(matches.length, 1, `Ambiguous/missing reference: ${row.wilaya}:${name}`);
    return { commune: matches[0], name };
  });
  const seat = mapped.find(item => normalized(item.name) === normalized(row.daira));
  assert.ok(seat, `Missing district seat: ${row.daira}`);
  for (const { commune, name } of mapped) {
    assert.ok(!corrected.has(commune.id), `Duplicate official assignment: ${commune.id}`);
    corrected.set(commune.id, { ...commune, wilaya_code: String(row.wilaya).padStart(2, "0"),
      daira_name: seat.commune.commune_name, daira_name_ascii: row.daira, commune_name_ascii: name });
  }
}

for (const row of corrections.algerRows) {
  const members = row.communeIds.map(id => source.find(commune => commune.id === id && commune.wilaya_code === "16"));
  assert.ok(members.every(Boolean), "Missing Alger commune");
  const seat = members.find(commune => normalized(commune.commune_name_ascii) === normalized(row.daira));
  assert.ok(seat, `Missing Alger seat: ${row.daira}`);
  for (const commune of members) {
    assert.ok(!corrected.has(commune.id), "Duplicate Alger assignment");
    corrected.set(commune.id, { ...commune, daira_name: seat.commune_name, daira_name_ascii: row.daira });
  }
}

const all = source.map(commune => corrected.get(commune.id) ?? commune);
assert.equal(new Set(all.map(commune => commune.id)).size, 1541);
assert.equal(corrections.julyRows.reduce((total, row) => total + row.communes.length, 0), 404);
assert.equal(corrections.algerRows.reduce((total, row) => total + row.communeIds.length, 0), 57);

const hierarchy = originalWilayas.map(([code, arabic, french, english], index) => {
  assert.equal(code, String(index + 1).padStart(2, "0"), "Wilaya codes must remain ordered and unique");
  const members = all.filter(commune => commune.wilaya_code === code);
  assert.ok(members.length, `Empty wilaya ${code}`);
  const districts = [...new Set(members.map(commune => commune.daira_name))].sort((a, b) => a.localeCompare(b, "ar"))
    .map(arabic => {
      const communes = members.filter(commune => commune.daira_name === arabic).sort((a, b) => a.commune_name.localeCompare(b.commune_name, "ar"));
      assert.equal(new Set(communes.map(commune => commune.commune_name)).size, communes.length, `Duplicate names in ${code}:${arabic}`);
      return [arabic, communes[0].daira_name_ascii, communes.map(commune => [commune.commune_name, commune.commune_name_ascii])];
    });
  return [code, arabic, french, english, districts];
});
assert.equal(hierarchy.length, 69);
assert.equal(hierarchy.reduce((n, wilaya) => n + wilaya[4].reduce((m, district) => m + district[2].length, 0), 0), 1541);
const lines = hierarchy.map(wilaya => `  [${wilaya.slice(0, 4).map(value => JSON.stringify(value)).join(", ")}, [\n${wilaya[4].map(district => `    ${JSON.stringify(district)}`).join(",\n")}\n  ]]`);
await writeFile(new URL("../src/shared/algeria-geography-data.js", import.meta.url),
  "// Generated offline by scripts/build-geography.mjs. See database/reference/geography/README.md.\n" +
  "// [code, Arabic wilaya value, French label, English label, [[Arabic district, Latin district, [[Arabic commune, Latin commune], ...]], ...]]\n" +
  `export const algeriaGeographyData = [\n${lines.join(",\n")}\n];\n`);
console.log(`Built ${hierarchy.length} wilayas, ${hierarchy.reduce((n, wilaya) => n + wilaya[4].length, 0)} districts and ${all.length} communes.`);
