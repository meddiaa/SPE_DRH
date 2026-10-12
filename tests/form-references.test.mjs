import assert from "node:assert/strict";
import test from "node:test";
import { ensureInitialFormReferenceCatalog, formReferenceFingerprint, getActiveFormReferenceCatalog,
  getInitialFormReferenceCatalog } from "../server/db/form-references.mjs";
import { validateCareerRecord } from "../server/lib/career-record-validation.mjs";
import { civilStatusFields } from "../src/features/hr/civil-status-fields.js";
import { resolveFormReferenceField } from "../src/features/hr/form-reference-fields.js";

test("initial form reference catalog preserves choice labels, order, and geography parents", () => {
  const initial = getInitialFormReferenceCatalog();
  assert.equal(initial.options.gender.length, 2);
  assert.equal(initial.options.maritalStatus.length, 6);
  assert.deepEqual(initial.options.gradeStep.map(option => option.value), Array.from({ length: 13 }, (_, i) => String(i)));
  const wilaya = initial.geography.wilayas[0];
  assert.equal(wilaya.value, civilStatusFields.find(field => field.name === "birthWilaya").options[0].value);
  const daira = initial.geography.dairasByWilaya[wilaya.value][0];
  assert.equal(daira.value, wilaya.value);
  assert.equal(initial.geography.communesByWilayaAndDaira[wilaya.value][daira.value][0].value,
    civilStatusFields.find(field => field.name === "birthCommune").options[0].value);
  assert.equal(initial.geography.wilayas.length, 69);
});

test("form option resolver uses database options and disables a select when its catalog is missing", () => {
  const gender = civilStatusFields.find(field => field.name === "gender");
  const catalog = { options: { gender: [{ value: "DB_VALUE", label: { fr: "DB", en: "Database", ar: "قاعدة" } }] } };
  assert.deepEqual(resolveFormReferenceField(gender, catalog).options, catalog.options.gender);
  const unavailable = resolveFormReferenceField(gender, null, {}, { requireCatalog: true });
  assert.deepEqual(unavailable.options, []);
  assert.equal(unavailable.disabled, true);
  assert.equal(unavailable.referenceUnavailable, true);
});

test("normal career record validation rejects dropdown data without its database catalog", () => {
  const gender = civilStatusFields.find(field => field.name === "gender").options[0].value;
  const result = validateCareerRecord("civil", { gender }, { formReferences: { options: {}, geography: {} } });
  assert.ok(result.fields.includes("gender"));
});

test("active form catalog reads ordered options and reconstructs geographic parent links", async () => {
  const catalog = { options: { gender: [
    { value: "F", label: { fr: "Femme", en: "Female", ar: "أنثى" } },
    { value: "M", label: { fr: "Homme", en: "Male", ar: "ذكر" } }
  ] }, geography: {
    wilayas: [{ value: "W", label: { fr: "Wilaya", en: "Wilaya", ar: "ولاية" } }],
    dairasByWilaya: { W: [{ value: "D", label: { fr: "Daira", en: "Daira", ar: "دائرة" } }] },
    communesByWilayaAndDaira: { W: { D: [{ value: "C", label: { fr: "Commune", en: "Commune", ar: "بلدية" } }] } }
  } };
  const db = { async execute(sql) {
    if (sql.includes("active_form_reference_version")) return [[{ id: 3, version: 1, source: "approved-form-baseline",
      source_reference: "src/features/hr/civil-status-fields.js; src/features/hr/administrative-status-fields.js; src/shared/algeria-geography-data.js (geographyVersion 2026-07-21)",
      fingerprint: formReferenceFingerprint(catalog) }]];
    if (sql.includes("FROM form_reference_options")) return [[
      { catalog_key: "gender", value: "F", label_fr: "Femme", label_en: "Female", label_ar: "أنثى" },
      { catalog_key: "gender", value: "M", label_fr: "Homme", label_en: "Male", label_ar: "ذكر" }
    ]];
    if (sql.includes("FROM form_reference_wilayas")) return [[
      { wilaya_code: "01", value: "W", label_fr: "Wilaya", label_en: "Wilaya", label_ar: "ولاية" }
    ]];
    if (sql.includes("FROM form_reference_dairas")) return [[
      { wilaya_code: "01", position: 1, value: "D", label_fr: "Daira", label_en: "Daira", label_ar: "دائرة" }
    ]];
    if (sql.includes("FROM form_reference_communes")) return [[
      { wilaya_code: "01", daira_position: 1, position: 1, value: "C", label_fr: "Commune", label_en: "Commune", label_ar: "بلدية" }
    ]];
    throw new Error(`Unexpected query: ${sql}`);
  } };
  const result = await getActiveFormReferenceCatalog(db);
  assert.equal(result.versionId, 3);
  assert.deepEqual(result.options.gender.map(option => option.value), ["F", "M"]);
  assert.equal(result.geography.communesByWilayaAndDaira.W.D[0].value, "C");
});

test("initial form catalog seeding is repeatable and inserts baseline rows once", async () => {
  let version = null;
  let inserts = 0;
  let commits = 0;
  const connection = {
    async beginTransaction() {}, async commit() { commits++; }, async rollback() { throw new Error("unexpected rollback"); }, release() {},
    async execute(sql, params = []) {
      if (sql.startsWith("SELECT id, fingerprint, source")) return [version ? [version] : []];
      if (sql.startsWith("INSERT INTO form_reference_versions")) {
        version = { id: 9, fingerprint: params[3], source: params[1], source_reference: params[2] };
        return [{ insertId: 9 }];
      }
      if (sql.startsWith("INSERT IGNORE INTO active_form_reference_version")) { inserts++; return [{ affectedRows: 1 }]; }
      if (sql.startsWith("INSERT INTO form_reference_")) { inserts++; return [{ affectedRows: 1 }]; }
      throw new Error(`Unexpected query: ${sql}`);
    }
  };
  const pool = { async getConnection() { return connection; } };
  const first = await ensureInitialFormReferenceCatalog(pool);
  const seededInsertCount = inserts;
  const second = await ensureInitialFormReferenceCatalog(pool);
  assert.equal(first.versionId, second.versionId);
  assert.equal(inserts, seededInsertCount + 1); // only the active pointer is reasserted
  assert.equal(commits, 2);
});
