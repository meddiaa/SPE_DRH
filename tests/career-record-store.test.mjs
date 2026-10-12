import assert from "node:assert/strict";
import test from "node:test";
import { saveCareerRecord, listCareerRecords } from "../server/db/career-records.mjs";
import { civilStatusFields } from "../src/features/hr/civil-status-fields.js";
import { algeriaGeographyData } from "../src/shared/algeria-geography-data.js";
import { formReferenceFingerprint, getInitialFormReferenceCatalog } from "../server/db/form-references.mjs";

const formCatalog = getInitialFormReferenceCatalog();
const formCatalogFingerprint = formReferenceFingerprint(formCatalog);

function formCatalogResult(sql) {
  if (sql.includes("active_form_reference_version")) return [[{ id: 9, version: 1,
    source: "approved-form-baseline", source_reference: formCatalog.sourceReference,
    fingerprint: formCatalogFingerprint }], []];
  if (sql.includes("FROM form_reference_options")) return [Object.entries(formCatalog.options).flatMap(([catalog_key, options]) =>
    options.map(option => ({ catalog_key, value: option.value, label_fr: option.label.fr, label_en: option.label.en, label_ar: option.label.ar }))), []];
  const wilayas = algeriaGeographyData.flatMap(([code, value, fr, en]) => [{ wilaya_code: code, value,
    label_fr: `${code} — ${fr}`, label_en: `${code} — ${en}`, label_ar: `${code} — ${value}` }]);
  if (sql.includes("FROM form_reference_wilayas")) return [wilayas, []];
  if (sql.includes("FROM form_reference_dairas")) return [algeriaGeographyData.flatMap(([wilaya_code, , , , dairas]) =>
    dairas.map(([value, fr], index) => ({ wilaya_code, position: index + 1, value, label_fr: fr, label_en: fr, label_ar: value }))), []];
  if (sql.includes("FROM form_reference_communes")) return [algeriaGeographyData.flatMap(([wilaya_code, , , , dairas]) =>
    dairas.flatMap(([, daira, communes], dairaIndex) => communes.map(([value, fr], index) => ({ wilaya_code,
      daira_position: dairaIndex + 1, position: index + 1, value, label_fr: fr, label_en: fr, label_ar: value })))), []];
  return null;
}

const civilData = () => Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
  field.options?.[0].value ?? (field.name.endsWith("Ar") ? "أمين" : field.name.endsWith("Latin") ? "Amine" :
    field.name === "nin" ? "000000000091230000" : field.name === "socialSecurityNumber" ? "75000000000001" :
      field.name === "phone" ? "0500000001" : field.type === "date" ? "1975-01-01" : field.type === "number" ? 0 : "Synthetic example")]));

function protectionStub() {
  return {
    encrypt(data) { return JSON.stringify(data); },
    decrypt(value) { return JSON.parse(value); },
    blindIndex(value, purpose) { return Buffer.from(`${purpose}:${value}`.padEnd(32, "x").slice(0, 32)); }
  };
}

test("career record creation rolls back employee, sequence, and payload when revision insert fails", async () => {
  const operations = [];
  const inserts = [];
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async execute(sql, params = []) {
      operations.push(sql.split(/\s+/u).slice(0, 4).join(" "));
      const catalog = formCatalogResult(sql);
      if (catalog) return catalog;
      if (sql.startsWith("INSERT INTO employees")) inserts.push(params);
      if (sql.startsWith("SELECT GREATEST(last_counter")) return [[{ last_counter: 27 }], []];
      if (sql.startsWith("INSERT INTO employees")) return [{ insertId: 81 }, []];
      if (sql.startsWith("SELECT employee_id")) return [[{ employee_id: 81, employee_number: "000028759123",
        internal_code: "000028759123", first_name: "Amine", last_name: "Amine", employment_status: "ACTIVE" }], []];
      if (sql.startsWith("INSERT INTO employee_career_record_revisions")) throw new Error("forced revision failure");
      return [{ affectedRows: 1 }, []];
    },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); }
  };
  const pool = { async getConnection() { return connection; } };

  await assert.rejects(saveCareerRecord(pool, { section: "civil", employeeId: null, data: civilData(),
    expectedVersion: 0, userId: 42, ip: "127.0.0.1" }, protectionStub()), /forced revision failure/u);
  assert.equal(operations[0], "begin");
  assert.equal(operations.at(-2), "rollback");
  assert.equal(operations.at(-1), "release");
  assert.equal(operations.includes("commit"), false);
  assert.ok(operations.some(value => value.startsWith("INSERT INTO employees")));
  assert.ok(operations.some(value => value.startsWith("UPDATE employee_internal_code_sequence")));
  assert.deepEqual(inserts[0].slice(0, 2), ["000028759123", "000028759123"]);
});

test("attaching civil status to an imported employee checks identity before reserving a code", async () => {
  const operations = [];
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async execute(sql) {
      operations.push(sql);
      if (sql.startsWith("SELECT employee_id, employee_number")) return [[{ employee_id: 12, employee_number: "OFFICIAL-12",
        internal_code: "LEGACY-12", first_name: "Amine", last_name: "Amine", employment_status: "ACTIVE",
        date_of_birth: new Date("1975-01-02T00:00:00.000Z") }], []];
      const catalog = formCatalogResult(sql);
      if (catalog) return catalog;
      if (sql.startsWith("SELECT section, version")) return [[], []];
      throw new Error(`Unexpected query: ${sql}`);
    },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); }
  };
  const pool = { async getConnection() { return connection; } };
  const result = await saveCareerRecord(pool, { section: "civil", employeeId: 12, data: civilData(),
    expectedVersion: 0, userId: 42, ip: "127.0.0.1" }, protectionStub());

  assert.equal(result.status, 409);
  assert.match(result.error, /identity conflict/u);
  assert.deepEqual(operations.slice(-2), ["commit", "release"]);
  assert.equal(operations.some(sql => sql.startsWith("SELECT last_counter")), false);
  assert.equal(operations.some(sql => /^(?:INSERT|UPDATE) /u.test(sql)), false);
});

test("register projection includes workbook fields, links administrative Arabic identity and excludes non-register secrets", async () => {
  for (const section of ["civil", "initial", "current"]) {
    const data = { ...civilData(), address: "PRIVATE_ADDRESS", phone: "PRIVATE_PHONE", birthActNumber: "PRIVATE_ACT",
      arbitraryExtra: "PRIVATE_EXTRA", firstNameAr: "قديم", familyNameAr: "قديم" };
    const civil = { ...civilData(), firstNameAr: "أمين", familyNameAr: "مثال" };
    const row = { employee_id: 17, employee_number: "000028759123", internal_code: "000028759123", first_name: "Amine", last_name: "Example",
      version: 2, code_counter: 28, civil_counter: 28, encrypted_payload: JSON.stringify(section === "civil" ? civil : data),
      civil_payload: JSON.stringify(civil), civil_version: 3 };
    const audits = [];
    const connection = { async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
      async execute(sql, params) {
        if (sql.startsWith("SELECT COUNT")) return [[{ total: 1 }], []];
        if (sql.startsWith("SELECT e.employee_id")) return [[row], []];
        if (sql.startsWith("INSERT INTO audit_logs")) { audits.push(params); return [{ affectedRows: 1 }, []]; }
        throw new Error("Unexpected register query");
      }
    };
    const result = await listCareerRecords({ async getConnection() { return connection; } },
      { section, page: 1, userId: 42 }, protectionStub());
    const item = result.employees[0];
    assert.equal(item.firstNameAr, "أمين");
    assert.equal(item.familyNameAr, "مثال");
    assert.equal(item.recordId, 17);
    assert.equal(item.sequence, 28);
    if (section === "civil") {
      assert.equal(item.dateOfBirth, civil.birthDate);
      assert.equal(item.fatherFirstNameAr, civil.fatherFirstNameAr);
      assert.equal(item.nin, civil.nin, "Authorized RH register must receive the complete 18-digit NIN");
      assert.equal(item.socialSecurityNumber, civil.socialSecurityNumber, "Authorized RH register must receive the complete 14-digit NSS");
    } else {
      assert.equal(Object.hasOwn(item, "nin"), false);
      assert.equal(Object.hasOwn(item, "socialSecurityNumber"), false);
    }
    for (const name of ["address", "phone", "birthActNumber", "arbitraryExtra"]) assert.equal(Object.hasOwn(item, name), false);
    assert.ok(!JSON.stringify(result).includes("PRIVATE_"));
    assert.deepEqual(JSON.parse(audits[0][9]).employeeIds, [17]);
    assert.ok(!JSON.stringify(audits).includes(civil.nin));
    assert.ok(!JSON.stringify(audits).includes(civil.socialSecurityNumber));
  }
});

test("a failed register read audit prevents a successful response and rolls back", async () => {
  const operations = [];
  const connection = { async beginTransaction() {}, async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); }, release() { operations.push("release"); },
    async execute(sql) {
      if (sql.startsWith("SELECT COUNT")) return [[{ total: 0 }], []];
      if (sql.startsWith("SELECT e.employee_id")) return [[], []];
      throw new Error("Audit unavailable");
    }
  };
  await assert.rejects(listCareerRecords({ async getConnection() { return connection; } },
    { section: "civil", page: 1, userId: 42 }, protectionStub()), /Audit unavailable/u);
  assert.deepEqual(operations, ["rollback", "release"]);
});
