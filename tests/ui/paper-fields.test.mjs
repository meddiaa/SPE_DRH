import assert from "node:assert/strict";
import test from "node:test";
import { renderPaperFields, renderPaperDetails, updatePaperDetail, validatePaperDetails } from "../../src/features/documents/paper-fields.js";
import { paperIssueFields } from "../../src/shared/ministry-papers.js";

const fields = [
  { key: "employer", labelKey: "employerLabel", type: "text", required: true, maxLength: 40 },
  { key: "since", labelKey: "sinceLabel", type: "date", required: false }
];

test("paper fields render translated metadata safely and retain values", () => {
  const html = renderPaperFields(fields, { employer: "<Ministère>" }, "fr");
  assert.match(html, /data-paper-detail="employer"/);
  assert.match(html, /value="&lt;Ministère&gt;"/);
  assert.match(html, /maxlength="40"/);
  assert.match(html, /max="\d{4}-\d{2}-\d{2}"/);
  assert.match(html, /required/);
});

test("paper details render only declared fields with escaped values", () => {
  const html = renderPaperDetails(fields, { employer: "<Ministère>", private: "secret" }, "fr");
  assert.match(html, /&lt;Ministère&gt;/);
  assert.doesNotMatch(html, /secret/);
});

test("paper detail updates ignore undeclared keys and validation checks required, length, and future dates", () => {
  let details = updatePaperDetail(fields, {}, "employer", "Direction");
  details = updatePaperDetail(fields, details, "unexpected", "private");
  details = updatePaperDetail(fields, details, "since", "2100-01-01");
  assert.deepEqual(details, { employer: "Direction", since: "2100-01-01" });
  assert.equal(validatePaperDetails(fields, details, { today: "2026-10-12", rejectFuture: true }), "paperDateInvalid");
  assert.equal(validatePaperDetails(fields, { employer: "" }), "paperFieldRequired");
  assert.equal(validatePaperDetails(fields, { employer: "x".repeat(41) }), "paperFieldTooLong");
  assert.equal(validatePaperDetails(fields, { employer: "Direction", since: "2026-02-30" }), "paperDateInvalid");
  assert.equal(validatePaperDetails(fields, { employer: "Direction", since: "2026-10-12" }, { today: "2026-10-12", rejectFuture: true }), "");
});

test("paper linguistic fields use the required script and text direction", () => {
  const arabicFields = paperIssueFields("work-certificate");
  const arabicInput = renderPaperFields(arabicFields, {}, "ar");
  assert.match(arabicInput, /dir="rtl" lang="ar"/u);
  assert.equal(validatePaperDetails(arabicFields, { rank: "مهندس دولة", employmentStart: "2020-01-01", employmentEnd: "2020-01-02" }), "");
  assert.equal(validatePaperDetails(arabicFields, { rank: "State engineer", employmentStart: "2020-01-01", employmentEnd: "2020-01-02" }), "paperFieldInvalid");

  const visaFields = paperIssueFields("visa-attestation");
  const visaInput = renderPaperFields(visaFields, {}, "fr");
  assert.match(visaInput, /dir="ltr" lang="fr"/u);
  assert.equal(validatePaperDetails(visaFields, { rank: "State engineer", employmentStart: "2020-01-01" }), "");
  assert.equal(validatePaperDetails(visaFields, { rank: "مهندس دولة", employmentStart: "2020-01-01" }), "paperFieldInvalid");
});
