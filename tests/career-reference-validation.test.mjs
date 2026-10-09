import assert from "node:assert/strict";
import { test } from "node:test";
import { gradeIndexTable, seniorityHeaders, seniorityIndexTable, seniorPositionAllowanceTable,
  rankCategoryTable, seniorFunctionCategoryTable } from "../src/features/hr/career-workbook-data.js";
import { careerReferenceFingerprint, validateCareerReferenceData } from "../server/lib/career-reference-validation.mjs";
import { createCareerReferencesFeature } from "../server/features/career-references.mjs";

const workbookData = () => structuredClone({ gradeIndexTable, seniorityHeaders, seniorityIndexTable,
  seniorPositionAllowanceTable, rankCategoryTable, seniorFunctionCategoryTable });

test("bundled workbook forms a complete provisional reference set with linked categories", () => {
  const result = validateCareerReferenceData(workbookData());
  assert.deepEqual(result.fields, []);
  assert.equal(result.data.gradeIndexTable.length, 24);
  assert.equal(result.data.seniorityIndexTable.length, 13);
  assert.equal(result.data.seniorFunctionCategoryTable[1].category, "ه/1");
});

test("reference validation rejects incomplete, extra-key, and malformed numeric rows", () => {
  const incomplete = workbookData();
  incomplete.seniorityHeaders.pop();
  assert.ok(validateCareerReferenceData(incomplete).fields.includes("seniorityHeaders"));

  const extra = workbookData();
  extra.rankCategoryTable[0].formula = "=IMPORTXML(...)";
  assert.ok(validateCareerReferenceData(extra).fields.includes("rankCategoryTable"));

  const malformed = workbookData();
  malformed.gradeIndexTable[0].steps[5] = "120";
  assert.ok(validateCareerReferenceData(malformed).fields.includes("gradeIndexTable"));
});

test("reference validation rejects duplicate labels and broken category links", () => {
  const duplicate = workbookData();
  duplicate.rankCategoryTable[1].rank = duplicate.rankCategoryTable[0].rank.toLocaleUpperCase("ar");
  assert.ok(validateCareerReferenceData(duplicate).fields.includes("rankCategoryTable"));

  const brokenLink = workbookData();
  brokenLink.seniorFunctionCategoryTable[0].category = "و/99";
  assert.ok(validateCareerReferenceData(brokenLink).fields.includes("seniorFunctionCategoryTable"));
});

test("fingerprints are stable for normalized validated data and change with numeric inputs", () => {
  const first = validateCareerReferenceData(workbookData()).data;
  const second = validateCareerReferenceData(workbookData()).data;
  assert.equal(careerReferenceFingerprint(first), careerReferenceFingerprint(second));
  const reordered = Object.fromEntries(Object.entries(second).reverse().map(([key, value]) => [key,
    Array.isArray(value) && value[0] && typeof value[0] === "object"
      ? value.map(row => Object.fromEntries(Object.entries(row).reverse())) : value]));
  assert.equal(careerReferenceFingerprint(first), careerReferenceFingerprint(reordered),
    "JSON object property order must not make a stored snapshot fail its later fingerprint check");
  second.gradeIndexTable[0].minimumIndex++;
  assert.notEqual(careerReferenceFingerprint(first), careerReferenceFingerprint(second));
});

test("career reference publish rejects cross-origin requests before consuming their body", async () => {
  let consumed = false;
  let status = null;
  const auth = {
    async getSession() { return { session: { userId: 7, csrfToken: "valid", user: { role: "hr" } } }; },
    hasPermission(_current, permission) { return permission === "employees.manage"; }
  };
  const feature = createCareerReferencesFeature(auth, {});
  const request = {
    method: "POST", headers: { origin: "https://attacker.example", host: "portal.test", "x-csrf-token": "valid" },
    socket: { encrypted: false, remoteAddress: "127.0.0.1" },
    async *[Symbol.asyncIterator]() { consumed = true; yield Buffer.from("{}"); }
  };
  const response = { setHeader() {}, writeHead(code) { status = code; }, end() {} };
  assert.equal(await feature.handle(request, response, "/api/hr/career-references"), true);
  assert.equal(status, 403);
  assert.equal(consumed, false);
});
