import { createHash } from "node:crypto";
import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { algeriaGeographyData } from "../../src/shared/algeria-geography-data.js";

const catalogVersion = 1;
const catalogSource = "approved-form-baseline";
const catalogSourceReference = "src/features/hr/civil-status-fields.js; src/features/hr/administrative-status-fields.js; src/shared/algeria-geography-data.js (geographyVersion 2026-07-21)";
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === "object"
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const hash = value => createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");
const fieldOptions = (fields, name) => fields.find(field => field.name === name)?.options ?? [];
const currentFields = administrativeStatusForms.careerCurrentSituation.fields;
const initialFields = administrativeStatusForms.careerInitialSituation.fields;

function optionRows(options) {
  return options.map(option => ({ value: String(option.value), label: {
    fr: String(option.label?.fr ?? option.value),
    en: String(option.label?.en ?? option.value),
    ar: String(option.label?.ar ?? option.value)
  } }));
}

function baselineCatalog() {
  const options = {
    gender: optionRows(fieldOptions(civilStatusFields, "gender")),
    maritalStatus: optionRows(fieldOptions(civilStatusFields, "maritalStatus")),
    yesNo: optionRows(fieldOptions(civilStatusFields, "birthDateEstimated")),
    administrativeStatus: optionRows(fieldOptions(currentFields, "administrativeStatus")),
    employmentRelationship: optionRows(fieldOptions(initialFields, "employmentRelationship")),
    gradeStep: optionRows(fieldOptions(currentFields, "gradeStep"))
  };
  const geography = algeriaGeographyData.map(([code, wilaya, fr, en, dairas]) => ({
    code, wilaya, label: { fr: `${code} — ${fr}`, en: `${code} — ${en}`, ar: `${code} — ${wilaya}` },
    dairas: dairas.map(([daira, dairaLabel, communes]) => ({
      value: daira, label: { fr: dairaLabel, en: dairaLabel, ar: daira },
      communes: communes.map(([commune, communeLabel]) => ({
        value: commune, label: { fr: communeLabel, en: communeLabel, ar: commune }
      }))
    }))
  }));
  return { options, geography };
}

function choice(value, label) { return { value, label }; }

function publicCatalog(baseline) {
  const wilayas = baseline.geography.map(row => choice(row.wilaya, row.label));
  const dairasByWilaya = {};
  const communesByWilayaAndDaira = {};
  for (const wilaya of baseline.geography) {
    dairasByWilaya[wilaya.wilaya] = wilaya.dairas.map(daira => choice(daira.value, daira.label));
    communesByWilayaAndDaira[wilaya.wilaya] = Object.fromEntries(wilaya.dairas.map(daira => [daira.value,
      daira.communes.map(commune => choice(commune.value, commune.label))]));
  }
  return { options: baseline.options, geography: { wilayas, dairasByWilaya, communesByWilayaAndDaira } };
}

export function getInitialFormReferenceCatalog() {
  const catalog = publicCatalog(baselineCatalog());
  return { versionId: 1, version: catalogVersion, source: catalogSource, sourceReference: catalogSourceReference,
    fingerprint: formReferenceFingerprint(catalog), ...catalog };
}

export function formReferenceFingerprint(catalog) {
  return hash({ options: catalog?.options, geography: catalog?.geography });
}

export async function ensureInitialFormReferenceCatalog(pool) {
  const baseline = baselineCatalog();
  const fingerprint = formReferenceFingerprint(publicCatalog(baseline));
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [versions] = await connection.execute("SELECT id, fingerprint, source, source_reference FROM form_reference_versions WHERE version = ? FOR UPDATE", [catalogVersion]);
    let versionId;
    if (versions.length) {
      if (versions[0].fingerprint !== fingerprint || versions[0].source !== catalogSource || versions[0].source_reference !== catalogSourceReference) {
        throw new Error("Initial form reference catalog changed; publish a new version instead of replacing it");
      }
      versionId = Number(versions[0].id);
    } else {
      const [created] = await connection.execute("INSERT INTO form_reference_versions (version, source, source_reference, fingerprint) VALUES (?, ?, ?, ?)",
        [catalogVersion, catalogSource, catalogSourceReference, fingerprint]);
      versionId = Number(created.insertId);
      for (const [catalogKey, options] of Object.entries(baseline.options)) {
        for (let index = 0; index < options.length; index++) {
          const option = options[index];
          await connection.execute(`INSERT INTO form_reference_options
            (version_id, catalog_key, position, value, label_fr, label_en, label_ar) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [versionId, catalogKey, index + 1, option.value, option.label.fr, option.label.en, option.label.ar]);
        }
      }
      for (let wi = 0; wi < baseline.geography.length; wi++) {
        const wilaya = baseline.geography[wi];
        await connection.execute(`INSERT INTO form_reference_wilayas
          (version_id, wilaya_code, position, value, label_fr, label_en, label_ar) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [versionId, wilaya.code, wi + 1, wilaya.wilaya, wilaya.label.fr, wilaya.label.en, wilaya.label.ar]);
        for (let di = 0; di < wilaya.dairas.length; di++) {
          const daira = wilaya.dairas[di];
          await connection.execute(`INSERT INTO form_reference_dairas
            (version_id, wilaya_code, position, value, label_fr, label_en, label_ar) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [versionId, wilaya.code, di + 1, daira.value, daira.label.fr, daira.label.en, daira.label.ar]);
          for (let ci = 0; ci < daira.communes.length; ci++) {
            const commune = daira.communes[ci];
            await connection.execute(`INSERT INTO form_reference_communes
              (version_id, wilaya_code, daira_position, position, value, label_fr, label_en, label_ar)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [versionId, wilaya.code, di + 1, ci + 1,
              commune.value, commune.label.fr, commune.label.en, commune.label.ar]);
          }
        }
      }
    }
    await connection.execute(`INSERT IGNORE INTO active_form_reference_version (singleton_id, version_id) VALUES (1, ?)`, [versionId]);
    await connection.commit();
    return { versionId, version: catalogVersion, fingerprint };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getFormReferenceCatalog(db, versionId = null) {
  const [activeRows] = versionId === null
    ? await db.execute(`SELECT v.id, v.version, v.source, v.source_reference, v.fingerprint
      FROM active_form_reference_version a JOIN form_reference_versions v ON v.id = a.version_id
      WHERE a.singleton_id = 1`)
    : await db.execute("SELECT id, version, source, source_reference, fingerprint FROM form_reference_versions WHERE id = ?", [versionId]);
  const version = activeRows[0];
  if (!version) return null;
  const savedVersionId = Number(version.id);
  const [optionRowsResult] = await db.execute(`SELECT catalog_key, value, label_fr, label_en, label_ar
    FROM form_reference_options WHERE version_id = ? ORDER BY catalog_key, position`, [savedVersionId]);
  const [wilayaRows] = await db.execute(`SELECT wilaya_code, value, label_fr, label_en, label_ar
    FROM form_reference_wilayas WHERE version_id = ? ORDER BY position`, [savedVersionId]);
  const [dairaRows] = await db.execute(`SELECT wilaya_code, position, value, label_fr, label_en, label_ar
    FROM form_reference_dairas WHERE version_id = ? ORDER BY wilaya_code, position`, [savedVersionId]);
  const [communeRows] = await db.execute(`SELECT wilaya_code, daira_position, position, value, label_fr, label_en, label_ar
    FROM form_reference_communes WHERE version_id = ? ORDER BY wilaya_code, daira_position, position`, [savedVersionId]);
  const options = {};
  for (const row of optionRowsResult) {
    (options[row.catalog_key] ??= []).push(choice(row.value, { fr: row.label_fr, en: row.label_en, ar: row.label_ar }));
  }
  const wilayas = wilayaRows.map(row => choice(row.value, { fr: row.label_fr, en: row.label_en, ar: row.label_ar }));
  const wilayaByCode = new Map(wilayaRows.map(row => [row.wilaya_code, row.value]));
  const dairasByWilaya = {};
  const dairaByPosition = new Map();
  for (const row of dairaRows) {
    const wilaya = wilayaByCode.get(row.wilaya_code);
    (dairasByWilaya[wilaya] ??= []).push(choice(row.value, { fr: row.label_fr, en: row.label_en, ar: row.label_ar }));
    dairaByPosition.set(`${row.wilaya_code}:${row.position}`, row.value);
  }
  const communesByWilayaAndDaira = {};
  for (const row of communeRows) {
    const wilaya = wilayaByCode.get(row.wilaya_code);
    const daira = dairaByPosition.get(`${row.wilaya_code}:${row.daira_position}`);
    (((communesByWilayaAndDaira[wilaya] ??= {})[daira] ??= [])).push(
      choice(row.value, { fr: row.label_fr, en: row.label_en, ar: row.label_ar }));
  }
  const catalog = { options, geography: { wilayas, dairasByWilaya, communesByWilayaAndDaira } };
  if (formReferenceFingerprint(catalog) !== version.fingerprint || version.source !== catalogSource || version.source_reference !== catalogSourceReference) {
    throw new Error("Form reference catalog integrity check failed");
  }
  return { versionId: savedVersionId, version: Number(version.version), source: version.source,
    sourceReference: version.source_reference, fingerprint: version.fingerprint, ...catalog };
}

export function getActiveFormReferenceCatalog(db) {
  return getFormReferenceCatalog(db);
}

export function getFormReferenceCatalogById(db, versionId) {
  if (!Number.isSafeInteger(Number(versionId)) || Number(versionId) < 1) return Promise.resolve(null);
  return getFormReferenceCatalog(db, Number(versionId));
}
