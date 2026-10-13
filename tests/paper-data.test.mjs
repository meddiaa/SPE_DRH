import assert from "node:assert/strict";
import test from "node:test";
import { paperEmployeeIdentity, paperPrefill, validateIssueData } from "../server/db/paper-data.mjs";
import { paperValueMatchesScript } from "../src/shared/ministry-papers.js";

const arabicRank = "مهندس دولة";
const latinRank = "State engineer";
const protectionFor = records => ({
  decrypt(_payload, context) { return records[context.section]; }
});

function paperDb({ gradeName = null, recruitmentDate = "2012-03-04", records = [] } = {}) {
  return { async execute(sql) {
    if (sql.includes("SELECT e.recruitment_date")) return [[{ recruitment_date: recruitmentDate, grade_name: gradeName }]];
    if (sql.includes("FROM employee_career_records") && sql.includes("section IN")) return [records];
    if (sql.includes("section = 'civil'")) return [records];
    throw new Error(`Unexpected SQL: ${sql}`);
  } };
}

test("Arabic ministry papers prefill identity, rank, appointment details and dates from protected records", async () => {
  const db = paperDb({ records: [
    { section: "initial", version: 2, encrypted_payload: "initial" },
    { section: "current", version: 3, encrypted_payload: "current" }
  ] });
  const protection = protectionFor({
    initial: { recruitmentGrade: arabicRank, recruitmentStartDate: "2012-03-04", recruitmentDecisionNumber: "DEC-1",
      recruitmentDecisionDate: "2012-03-01" },
    current: { currentGrade: "", gradeDecisionNumber: "DEC-2", gradeDecisionDate: "2020-01-02", gradeEffectiveDate: "2020-01-01" }
  });
  const values = await paperPrefill(db, 7, "annual-leave", protection);
  assert.deepEqual(values, { rank: arabicRank, appointmentDecisionNumber: "DEC-2",
    appointmentDecisionDate: "2020-01-02", appointmentEffectiveDate: "2020-01-01" });
  assert.deepEqual(await paperPrefill(db, 7, "installation-minutes", protection),
    { rank: arabicRank, installationDate: "2012-03-04" });
  const identity = await paperEmployeeIdentity({ async execute() { return [[{ version: 1, encrypted_payload: "civil" }]]; } },
    { employee_id: 7, first_name: "John", last_name: "Doe" }, "annual-leave",
    protectionFor({ civil: { firstNameAr: "محمد", familyNameAr: "بن صالح", firstNameLatin: "Mohamed", familyNameLatin: "Ben Salah" } }));
  assert.deepEqual(identity, { employeeName: "محمد بن صالح", employeeGivenName: "محمد", employeeFamilyName: "بن صالح" });
});

test("French visa rank uses only an existing Latin source and never Arabic fallback", async () => {
  const db = paperDb({ gradeName: arabicRank, records: [
    { section: "initial", version: 1, encrypted_payload: "initial" },
    { section: "current", version: 2, encrypted_payload: "current" }
  ] });
  const noTranslation = await paperPrefill(db, 8, "visa-attestation", protectionFor({
    initial: { recruitmentGrade: arabicRank, recruitmentStartDate: "2012-03-04" },
    current: { currentGrade: arabicRank }
  }));
  assert.deepEqual(noTranslation, { employmentStart: "2012-03-04" });

  const translatedStoredValue = await paperPrefill(db, 8, "visa-attestation", protectionFor({
    initial: { recruitmentGrade: latinRank, recruitmentStartDate: "2012-03-04" },
    current: { currentGrade: arabicRank }
  }));
  assert.equal(translatedStoredValue.rank, latinRank);

  const latinGrade = await paperPrefill(paperDb({ gradeName: latinRank }), 8, "visa-attestation");
  assert.equal(latinGrade.rank, latinRank);
});

test("paper issue validation requires the template's script for linguistic fields and permits Latin references", () => {
  assert.equal(validateIssueData("annual-leave", { rank: arabicRank, appointmentDecisionNumber: "DEC-1",
    appointmentDecisionDate: "2020-01-01", appointmentEffectiveDate: "2020-01-02" }), true);
  assert.equal(validateIssueData("annual-leave", { rank: latinRank, appointmentDecisionNumber: "DEC-1",
    appointmentDecisionDate: "2020-01-01", appointmentEffectiveDate: "2020-01-02" }), false);
  assert.equal(validateIssueData("visa-attestation", { rank: latinRank, employmentStart: "2020-01-01" }), true);
  assert.equal(validateIssueData("visa-attestation", { rank: arabicRank, employmentStart: "2020-01-01" }), false);
});

test("script validation requires letters in one target script while allowing digits and punctuation", () => {
  assert.equal(paperValueMatchesScript("مهندس ٢-1", "arabic"), true);
  assert.equal(paperValueMatchesScript("DEC-1", "arabic"), false);
  assert.equal(paperValueMatchesScript("مهندس A", "arabic"), false);
  assert.equal(paperValueMatchesScript("Ingénieur 2", "latin"), true);
  assert.equal(paperValueMatchesScript("Инженер", "latin"), false);
  assert.equal(paperValueMatchesScript("Μηχανικός", "arabic"), false);
});

test("identity fallback never returns names from the wrong script", async () => {
  const db = { async execute() { return [[]]; } };
  assert.deepEqual(await paperEmployeeIdentity(db, { employee_id: 1, first_name: "John", last_name: "Doe" }, "annual-leave", null),
    { employeeName: "", employeeGivenName: "", employeeFamilyName: "" });
  assert.deepEqual(await paperEmployeeIdentity(db, { employee_id: 1, first_name: "John", last_name: "Doe" }, "visa-attestation", null),
    { employeeName: "John Doe", employeeGivenName: "John", employeeFamilyName: "Doe" });
});
