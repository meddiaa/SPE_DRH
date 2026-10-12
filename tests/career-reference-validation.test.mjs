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

test("reference rank and function labels accept the full 180-character limit", () => {
  const labels = workbookData();
  labels.rankCategoryTable[0].rank = "R".repeat(180);
  labels.seniorFunctionCategoryTable[0].function = "F".repeat(180);
  assert.deepEqual(validateCareerReferenceData(labels).fields, []);

  labels.rankCategoryTable[0].rank = "R".repeat(181);
  assert.ok(validateCareerReferenceData(labels).fields.includes("rankCategoryTable"));
  labels.rankCategoryTable[0].rank = "R".repeat(180);
  labels.seniorFunctionCategoryTable[0].function = "F".repeat(181);
  assert.ok(validateCareerReferenceData(labels).fields.includes("seniorFunctionCategoryTable"));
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
    async getSession() { return { session: { userId: 7, csrfToken: "valid", user: { role: "admin" } } }; },
    hasPermission(_current, permission) { return permission === "career_references.manage"; }
  };
  const feature = createCareerReferencesFeature(auth, {});
  const request = {
    method: "POST", headers: { origin: "https://attacker.example", host: "portal.test", "x-csrf-token": "valid" },
    socket: { encrypted: false, remoteAddress: "127.0.0.1" },
    async *[Symbol.asyncIterator]() { consumed = true; yield Buffer.from("{}"); }
  };
  const response = { setHeader() {}, writeHead(code) { status = code; }, end() {} };
  assert.equal(await feature.handle(request, response, "/api/admin/career-references"), true);
  assert.equal(status, 403);
  assert.equal(consumed, false);
});


test("career reference management is admin-only, including forged HR permissions and historical snapshots", async () => {
  for (const role of ["employee", "hr", "admin", null]) for (const method of ["GET", "POST"]) {
    for (const historical of [false, true]) {
      if (historical && method === "POST") continue;
      let status, consumed=false;
      const auth={ getSession:async()=>role ? {session:{userId:7,user:{role},csrfToken:"valid"}} : null,
        hasPermission:()=>role!=="admin" };
      const db={getConnection(){throw new Error("Unauthorized database access");}};
      const feature=createCareerReferencesFeature(auth,db);
      const request={method,headers:{origin:"http://portal.test",host:"portal.test","x-csrf-token":"valid"},socket:{remoteAddress:"127.0.0.1"},
        async *[Symbol.asyncIterator](){consumed=true;yield Buffer.from("{}");}};
      const response={setHeader(){},writeHead(code){status=code;},end(){}};
      assert.equal(await feature.handle(request,response,"/api/admin/career-references"+(historical?"/1":"")),true);
      assert.equal(status,role?403:401);
      assert.equal(consumed,false);
    }
  }
});

test("authorized admin publication requires CSRF and validates its body before touching the database", async () => {
 const validToken = "a".repeat(43);
 for(const token of ["invalid", validToken]){
  let status, consumed=false;
  const feature=createCareerReferencesFeature({getSession:async()=>({session:{userId:7,user:{role:"admin"},csrfToken:validToken}}),hasPermission:(_session,p)=>p==="career_references.manage"},{});
  const request={method:"POST",headers:{origin:"http://portal.test",host:"portal.test","content-type":"application/json","x-csrf-token":token},socket:{remoteAddress:"127.0.0.1"},async *[Symbol.asyncIterator](){consumed=true;yield Buffer.from("{}");}};
  const response={setHeader(){},writeHead(code){status=code;},end(){}};
  assert.equal(await feature.handle(request,response,"/api/admin/career-references"),true);
  assert.equal(status,token===validToken?400:403);
  assert.equal(consumed,token===validToken);
 }
});
