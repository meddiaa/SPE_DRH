import assert from "node:assert/strict";
import { test } from "node:test";
import { algeriaGeographyData } from "../../src/shared/algeria-geography-data.js";
import { birthWilayaOptions, birthDairaOptions, birthCommuneOptions, geographyVersion } from "../../src/shared/algeria-geography.js";

test("2026 reference covers all 69 wilayas and 1,541 uniquely assigned communes", () => {
  assert.equal(geographyVersion, "2026-07-21");
  assert.equal(birthWilayaOptions.length, 69);
  let total = 0;
  let districts = 0;
  for (const [index, wilaya] of birthWilayaOptions.entries()) {
    assert.match(wilaya.label.fr, new RegExp(`^${String(index + 1).padStart(2, "0")} — `, "u"));
    assert.ok(Object.isFrozen(wilaya));
    const communes = new Set();
    const dairas = birthDairaOptions(wilaya.value);
    assert.ok(dairas.length && Object.isFrozen(dairas));
    assert.equal(new Set(dairas.map(daira => daira.value)).size, dairas.length);
    districts += dairas.length;
    for (const daira of dairas) {
      const choices = birthCommuneOptions(wilaya.value, daira.value);
      assert.ok(choices.length && Object.isFrozen(choices));
      for (const commune of choices) {
        assert.equal(communes.has(commune.value), false, `${wilaya.value}:${commune.value} has two district assignments`);
        communes.add(commune.value);
        assert.ok(commune.label.fr && commune.label.en && commune.label.ar);
        assert.ok(Object.isFrozen(commune.label));
        total += 1;
      }
    }
  }
  assert.equal(districts, 549);
  assert.equal(total, 1541);
});

test("new wilaya commune counts match the April/July official annexes", () => {
  const expected = [12, 8, 5, 4, 4, 6, 10, 8, 21, 23, 7];
  assert.deepEqual(algeriaGeographyData.slice(58).map(wilaya => wilaya[4].reduce((n, daira) => n + daira[2].length, 0)), expected);
});

test("Alger follows the March 2026 administrative district changes", () => {
  const wilaya = birthWilayaOptions[15].value;
  assert.equal(birthDairaOptions(wilaya).length, 13);
  for (const [commune, expectedDaira] of [["عين طاية", "الرويبة"], ["المرسى", "الرويبة"], ["المحمدية", "الحراش"], ["الحمامات", "الشراقة"]]) {
    const match = birthDairaOptions(wilaya).filter(daira => birthCommuneOptions(wilaya, daira.value).some(option => option.value === commune));
    assert.equal(match.length, 1, commune);
    assert.equal(match[0].value, expectedDaira, commune);
  }
});

test("unknown or forged parent values expose no choices", () => {
  for (const value of ["__proto__", "constructor", "unknown", "", null, undefined]) {
    assert.deepEqual(birthDairaOptions(value), []);
    assert.deepEqual(birthCommuneOptions(value, "أدرار"), []);
    assert.deepEqual(birthCommuneOptions("أدرار", value), []);
  }
  assert.deepEqual(birthCommuneOptions("أدرار", "وهران"), []);
});
