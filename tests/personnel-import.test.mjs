import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePersonnelSources } from "../server/db/personnel-import.mjs";

const directions = `code,name,direction_type,parent_code,description
DG,Direction générale,DIRECTION_GENERALE,,
DRH,Direction des ressources humaines,DIRECTION_NORMALE,DG,"Personnel, formation"
SDP,Sous-direction du personnel,SOUS_DIRECTION,DRH,
`;
const employees = `employee_number,first_name,last_name,date_of_birth,place_of_birth,email,phone,recruitment_date,direction_code,employment_status
EMP-10000,Amine,Benali,1990-01-02,Alger,amine@example.com,,2020-03-04,SDP,ACTIVE
`;

test("personnel CSV accepts UTF-8 BOM and quoted fields and orders the direction hierarchy", () => {
  const parsed = parsePersonnelSources(`\uFEFF${directions}`, employees);
  assert.deepEqual(parsed.directions.map(item => item.code), ["DG", "DRH", "SDP"]);
  assert.equal(parsed.directions[1].description, "Personnel, formation");
  assert.equal(parsed.employees[0].employeeNumber, "EMP-10000");
  assert.equal(parsed.employees[0].directionCode, "SDP");
});

test("personnel CSV rejects duplicates, unknown parents, and invalid employee identity", () => {
  assert.throws(() => parsePersonnelSources(directions.replace("SDP,Sous-direction", "DRH,Sous-direction"), employees), /duplicate direction code/i);
  assert.throws(() => parsePersonnelSources(directions.replace("DIRECTION_NORMALE,DG", "DIRECTION_NORMALE,UNKNOWN"), employees), /unknown parent/i);
  assert.throws(() => parsePersonnelSources(directions, employees.replace("1990-01-02", "1990-02-30")), /date_of_birth/i);
  assert.throws(() => parsePersonnelSources(directions, employees.replace("EMP-10000", "EMP-10000\nEMP-10000")), /columns|duplicate|quote/i);
});

test("personnel CSV rejects hierarchy violations and unexpected columns", () => {
  assert.throws(() => parsePersonnelSources(directions.replace("SOUS_DIRECTION,DRH", "DIRECTION_GENERALE,DRH"), employees), /hierarchy/i);
  assert.throws(() => parsePersonnelSources(directions.replace("code,name,", "code,secret,name,"), employees), /header/i);
});

test("optional internal codes preserve leading zeroes and remain separate from matricules", () => {
  const csv = employees.trimEnd().split(/\r?\n/u).map((line, index) => `${line},${index === 0 ? "internal_code" : "00199012"}`).join("\n");
  const parsed = parsePersonnelSources(directions, csv);
  assert.equal(parsed.employees[0].internalCode, "00199012");
  assert.equal(parsed.employees[0].employeeNumber, "EMP-10000");
  assert.equal(parsed.employees[0].internalCodeProvided, true);
  assert.equal(parsePersonnelSources(directions, employees).employees[0].internalCodeProvided, false);
  assert.throws(() => parsePersonnelSources(directions, csv.replace("00199012", "<script>")), /internal_code/u);
  const duplicate = `${csv}\n${csv.split("\n")[1].replace("EMP-10000", "EMP-10001").replace("amine@example.com", "amine2@example.com")}`;
  assert.throws(() => parsePersonnelSources(directions, duplicate), /Duplicate internal code/u);
});
