import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { validateCareerRecord } from "../server/lib/career-record-validation.mjs";
import { civilStatusFields } from "../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../src/features/hr/administrative-status-fields.js";

const keyEnvironment = () => ({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
const context = { employeeId: 19, section: "civil", version: 3 };

test("personnel payload encryption authenticates envelope and employee, section, and version context", () => {
  const protection = createPersonnelProtection(keyEnvironment());
  const data = { nin: "123456789012345678", name: "Meriem" };
  const envelope = protection.encrypt(data, context);
  assert.equal(protection.decrypt(envelope, context).nin, data.nin);
  assert.notEqual(envelope.includes(data.nin), true);
  assert.throws(() => protection.decrypt(envelope, { ...context, employeeId: 20 }));
  assert.throws(() => protection.decrypt(envelope, { ...context, section: "initial" }));
  assert.throws(() => protection.decrypt(envelope, { ...context, version: 4 }));
  assert.throws(() => protection.decrypt(envelope, { ...context, purpose: "reason" }));
  const reasonEnvelope = protection.encrypt({ reason: "Correction" }, { ...context, purpose: "reason" });
  assert.deepEqual(protection.decrypt(reasonEnvelope, { ...context, purpose: "reason" }), { reason: "Correction" });
  assert.throws(() => protection.decrypt(reasonEnvelope, context));
  const tampered = JSON.parse(envelope);
  tampered.ciphertext = `${tampered.ciphertext.slice(0, -4)}AAAA`;
  assert.throws(() => protection.decrypt(tampered, context));
  assert.throws(() => protection.decrypt({ ...JSON.parse(envelope), extra: true }, context));
});

test("personnel protection requires a strict 32-byte base64 master key", () => {
  assert.throws(() => createPersonnelProtection({}), /PERSONNEL_ENCRYPTION_KEY/u);
  assert.throws(() => createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: "short" }), /PERSONNEL_ENCRYPTION_KEY/u);
});

test("blind indexes are stable, purpose-separated, and binary digests", () => {
  const protection = createPersonnelProtection(keyEnvironment());
  const same = protection.blindIndex("123456789012345678", "nin");
  assert.equal(same.length, 32);
  assert.deepEqual(same, protection.blindIndex("123456789012345678", "nin"));
  assert.notDeepEqual(same, protection.blindIndex("123456789012345678", "socialSecurityNumber"));
  assert.notDeepEqual(same, createPersonnelProtection(keyEnvironment()).blindIndex("123456789012345678", "nin"));
});

function valueFor(field) {
  if (field.name === "birthDate") return "1990-04-03";
  if (field.name === "nin") return "123456789012345678";
  if (field.name === "socialSecurityNumber") return "90000000000000";
  if (field.name === "phone") return "0551234567";
  if (field.nameScript === "Arabic") return "محمد";
  if (field.nameScript === "Latin") return "Meriem";
  if (field.options) return field.options[0].value;
  if (field.type === "date") return "2020-01-01";
  if (field.type === "number") return "0";
  return "x";
}

function validData(fields) {
  return Object.fromEntries(fields.filter(field => !field.readonly && !field.disabled && !field.calculated)
    .map(field => [field.name, valueFor(field)]));
}

test("civil validation checks required fields and regenerates readonly identity values", () => {
  const submitted = { ...validData(civilStatusFields), birthActNumber: "9999", internalCode: "attacker-value" };
  const result = validateCareerRecord("civil", submitted, { internalCode: "000001900123" });
  assert.deepEqual(result.fields, []);
  assert.equal(result.data.birthActNumber, "1234");
  assert.equal(result.data.internalCode, "000001900123");
  assert.equal(validateCareerRecord("civil", { ...submitted, nin: "12" }, { internalCode: "000001900123" }).fields.includes("nin"), true);
  for (const [field, value] of [
    ["nin", ` ${submitted.nin}`], ["nin", `${submitted.nin} `],
    ["socialSecurityNumber", ` ${submitted.socialSecurityNumber}`], ["socialSecurityNumber", `${submitted.socialSecurityNumber} `],
    ["phone", ` ${submitted.phone}`], ["phone", `${submitted.phone} `]
  ]) {
    assert.ok(validateCareerRecord("civil", { ...submitted, [field]: value }, { internalCode: "000001900123" }).fields.includes(field));
  }
  assert.ok(validateCareerRecord("civil", { ...submitted, address: "a".repeat(301) }, { internalCode: "000001900123" }).fields.includes("address"));
  assert.ok(validateCareerRecord("civil", { ...submitted, address: "<script>" }, { internalCode: "000001900123" }).fields.includes("address"));
  assert.ok(validateCareerRecord("civil", { ...submitted, address: "line\u0000break" }, { internalCode: "000001900123" }).fields.includes("address"));
  const unicodeNames = validateCareerRecord("civil", { ...submitted, firstNameAr: "مُحَمَّد", familyNameAr: "مـحمد", firstNameLatin: "Mériem" },
    { internalCode: "000001900123" });
  assert.deepEqual(unicodeNames.fields, []);
  assert.deepEqual(validateCareerRecord("civil", { ...submitted, unexpected: "value" }, { internalCode: "000001900123" }).fields, ["data"]);
});

test("administrative validation derives names and internal code from the linked civil record", () => {
  const fields = administrativeStatusForms.careerInitialSituation.fields;
  const submitted = { ...validData(fields), firstName: "Spoof", familyName: "Spoof", internalCode: "forged" };
  const civilData = { firstNameLatin: "Amine", familyNameLatin: "Bensaid" };
  const result = validateCareerRecord("initial", submitted, { employeeId: 19, internalCode: "000001900123", civilData });
  assert.deepEqual(result.fields, []);
  assert.equal(result.data.firstName, "Amine");
  assert.equal(result.data.familyName, "Bensaid");
  assert.equal(result.data.internalCode, "000001900123");
  assert.deepEqual(validateCareerRecord("initial", { ...submitted, surprise: "x" },
    { employeeId: 19, internalCode: "000001900123", civilData }).fields, ["data"]);
});

test("server rejects future administrative dates and dates before the linked employee's birth", () => {
  const now = new Date("2026-10-08T10:00:00Z");
  for (const [section, page] of [["initial", "careerInitialSituation"], ["current", "careerCurrentSituation"]]) {
    const fields = administrativeStatusForms[page].fields;
    const submitted = validData(fields);
    const context = { employeeId: 19, internalCode: "000001750123", now,
      civilData: { firstNameLatin: "Amine", familyNameLatin: "Bensaid", birthDate: "1975-01-01" } };
    for (const field of fields.filter(field => field.type === "date" && !field.readonly)) {
      for (const value of ["2026-10-09", "1974-12-31", "2025-02-29"]) {
        const result = validateCareerRecord(section, { ...submitted, [field.name]: value }, context);
        assert.equal(result.data, null);
        assert.ok(result.fields.includes(field.name), `${section}/${field.name} rejects ${value}`);
      }
    }
  }
});
