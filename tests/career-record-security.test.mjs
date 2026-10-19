import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { validateCareerRecord } from "../server/lib/career-record-validation.mjs";
import { civilStatusFields } from "../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../src/features/hr/administrative-status-fields.js";
import { workbookCareerReferences } from "../src/features/hr/career-workbook-logic.js";
import { validateCareerReferenceData } from "../server/lib/career-reference-validation.mjs";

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

test("current records report unmatched senior-position levels as editable field errors", () => {
  const fields = administrativeStatusForms.careerCurrentSituation.fields;
  const references = { ...workbookCareerReferences,
    seniorPositionAllowanceTable: [{ level: 2, allowance: 125 }, { level: 6, allowance: 195 }] };
  const context = { employeeId: 19, internalCode: "000001900123", references,
    civilData: { firstNameLatin: "Amine", familyNameLatin: "Bensaid", birthDate: "1975-01-01" } };
  const submitted = validData(fields);

  for (const level of ["0", "1", "7", "14"]) {
    const result = validateCareerRecord("current", { ...submitted, seniorPositionLevel: level }, context);
    assert.equal(result.data, null);
    assert.deepEqual(result.fields, ["seniorPositionLevel"], `${level} is rejected on its editable field`);
  }
  for (const level of ["2", "6"]) {
    const result = validateCareerRecord("current", { ...submitted, seniorPositionLevel: level }, context);
    assert.deepEqual(result.fields, [], `${level} is present in the pinned allowance table`);
    assert.equal(result.data.indexAllowance, level === "2" ? 125 : 195);
  }
});

test("initial and current administrative text accepts 120 characters and rejects 121", () => {
  const context = { employeeId: 19, internalCode: "000001900123",
    civilData: { firstNameLatin: "Amine", familyNameLatin: "Bensaid", birthDate: "1975-01-01" } };
  for (const [section, page, fieldName] of [
    ["initial", "careerInitialSituation", "recruitmentDecisionNumber"],
    ["current", "careerCurrentSituation", "statusDecisionNumber"]
  ]) {
    const fields = administrativeStatusForms[page].fields;
    const data = { ...validData(fields), ...(page === "careerCurrentSituation" ? { seniorPositionLevel: "1" } : {}) };
    const valid = validateCareerRecord(section, { ...data, [fieldName]: "x".repeat(120) }, context);
    assert.deepEqual(valid.fields, [], `${section} accepts 120 characters`);
    assert.equal(valid.data[fieldName], "x".repeat(120));

    const invalid = validateCareerRecord(section, { ...data, [fieldName]: "x".repeat(121) }, context);
    assert.deepEqual(invalid.fields, [fieldName], `${section} rejects 121 characters`);
  }
});

test("administrative records preserve pinned grade and function labels up to 180 characters", () => {
  const rank = `Te\u0301st-${"R".repeat(174)}`;
  const seniorFunction = `Fami\u0301ly-${"F".repeat(172)}`;
  const references = structuredClone(workbookCareerReferences);
  references.rankCategoryTable[0].rank = rank;
  references.seniorFunctionCategoryTable[0].function = seniorFunction;
  assert.equal(rank.length, 180);
  assert.equal(seniorFunction.length, 180);
  assert.deepEqual(validateCareerReferenceData(references).fields, []);
  const fields = administrativeStatusForms.careerCurrentSituation.fields;
  const data = { ...validData(fields), currentGrade: rank, seniorFunction, seniorPositionLevel: "1" };
  const context = { employeeId: 19, internalCode: "000001900123", references,
    civilData: { firstNameLatin: "Amine", familyNameLatin: "Bensaid", birthDate: "1975-01-01" } };
  const result = validateCareerRecord("current", data, context);

  assert.deepEqual(result.fields, []);
  assert.equal(result.data.currentGrade, rank.normalize("NFC"));
  assert.equal(result.data.seniorFunction, seniorFunction.normalize("NFC"));
  assert.equal(references.rankCategoryTable[0].rank, rank);
  assert.equal(references.seniorFunctionCategoryTable[0].function, seniorFunction);
});

test("server accepts published mixed-case NFC seniority categories for initial and current records", () => {
  const references = structuredClone(workbookCareerReferences);
  const storedCategory = "Te\u0301st-CATEGORY";
  const linkedCategory = "TÉST-category";
  const functionRow = references.seniorFunctionCategoryTable[0];
  const matchingIndexes = references.seniorityIndexTable.find(row => row.category === functionRow.category);
  assert.ok(matchingIndexes);
  references.seniorityIndexTable.push({ ...matchingIndexes, category: storedCategory });
  functionRow.category = linkedCategory;
  const context = { employeeId: 19, internalCode: "000001900123", references,
    civilData: { firstNameLatin: "Amine", familyNameLatin: "Bensaid", birthDate: "1975-01-01" } };

  for (const [section, page, categoryField] of [
    ["initial", "careerInitialSituation", "category"],
    ["current", "careerCurrentSituation", "seniorFunctionCategory"]
  ]) {
    const fields = administrativeStatusForms[page].fields;
    const submitted = { ...validData(fields), seniorFunction: "Freely entered title", [categoryField]: linkedCategory,
      seniorFunctionSeniority: "0", ...(section === "current" ? { seniorPositionLevel: "1" } : {}) };
    const result = validateCareerRecord(section, submitted, context);
    assert.deepEqual(result.fields, [], `${section} accepts the publication-valid category link`);
    assert.equal(result.data[categoryField], linkedCategory.toLowerCase());
    assert.equal(result.data.seniorFunctionIndex, matchingIndexes.values[0]);
  }
  assert.equal(references.seniorityIndexTable.at(-1).category, storedCategory);
  assert.equal(functionRow.category, linkedCategory);
});

test("RH can enter a free function title and select its category while the server owns the index", () => {
  const context = { employeeId: 19, internalCode: "000001900123", references: workbookCareerReferences,
    civilData: { firstNameLatin: "Amine", familyNameLatin: "Bensaid", birthDate: "1975-01-01" } };
  for (const [section, page, categoryField] of [
    ["initial", "careerInitialSituation", "category"], ["current", "careerCurrentSituation", "seniorFunctionCategory"]
  ]) {
    const fields = administrativeStatusForms[page].fields;
    const input = { ...validData(fields), seniorFunction: "وظيفة جديدة غير موجودة في القائمة", [categoryField]: "هـ/1",
      seniorFunctionSeniority: "(2) سنتان", seniorFunctionIndex: 999999, ...(section === "current" ? { seniorPositionLevel: "1" } : {}) };
    const result = validateCareerRecord(section, input, context);
    assert.deepEqual(result.fields, []);
    assert.equal(result.data.seniorFunction, input.seniorFunction);
    assert.equal(result.data[categoryField], "ه/1");
    assert.equal(result.data.seniorFunctionIndex, 5272);
    for (const value of ["Unlisted category", { category: "ه/1" }, "<script>"]) {
      const rejected = validateCareerRecord(section, { ...input, [categoryField]: value }, context);
      assert.equal(rejected.data, null);
      assert.ok(rejected.fields.includes(categoryField));
    }
    for (const title of ["x".repeat(181), "<script>alert(1)</script>", "bad\u0000title"]) {
      assert.ok(validateCareerRecord(section, { ...input, seniorFunction: title }, context).fields.includes("seniorFunction"));
    }
    assert.equal(validateCareerRecord(section, { ...input, seniorFunction: "Freely entered Latin title" }, context).data.seniorFunctionIndex, 5272);
  }
});
