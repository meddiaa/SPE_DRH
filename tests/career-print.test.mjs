import assert from "node:assert/strict";
import test from "node:test";
import { renderCareerDossierHtml } from "../server/lib/career-print.mjs";

const employee = { id: 17, employeeNumber: "EMP-17", internalCode: "0042", firstName: "Amine", lastName: "Example" };
const records = {
  civil: { section: "civil", version: 3, data: { firstNameAr: "أمين", firstNameLatin: "Amine", nin: "123456789012345678",
    birthDate: "1975-01-01", maritalStatus: "married", internalCode: "0042" } },
  initial: { section: "initial", version: 2, data: { recruitmentGrade: "rank-one", seniorFunctionIndex: 17,
    category: 4, internalCode: "0042" } },
  current: { section: "current", version: 5, referenceVersionId: 11, formReferenceVersionId: 21,
    data: { currentGrade: "rank-one", gradeIndex: 123, gradeStep: "step-zero", seniorPosition: "Unlisted value", internalCode: "0042" } }
};

test("renders localized, escaped saved dossier values with semantic sections and safe print document", () => {
  const html = renderCareerDossierHtml({ employee: { ...employee, firstName: '<script>alert("x")</script>' }, records,
    references: { active: { id: 99, data: { rankCategoryTable: [{ rank: "rank-one" }] } }, snapshots: [] },
    formReferences: { active: { versionId: 99, options: {} }, snapshots: [] }, lang: "en" });

  assert.match(html, /<!doctype html>/iu);
  assert.match(html, /Republic of Algeria/u);
  assert.match(html, /Ministry of Hydrocarbons/u);
  assert.match(html, /Internal personnel dossier/u);
  assert.match(html, /<section[^>]+aria-labelledby=/u);
  assert.match(html, /Civil status/u);
  assert.match(html, /Initial administrative situation/u);
  assert.match(html, /Current administrative situation/u);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/u);
  assert.match(html, /<bdi dir="ltr">0042<\/bdi>/u);
  assert.match(html, /123/u, "stored calculated values are printed as saved");
  assert.match(html, /@page\s*\{[^}]*A4/iu);
  assert.match(html, /form-action 'none'/u);
  assert.doesNotMatch(html, /<script\b|https?:\/\/|<iframe\b|version history|revision history/iu);
});

test("uses labels from each record's saved form reference snapshot and leaves unknown options raw", () => {
  const html = renderCareerDossierHtml({ employee, records: { civil: null, initial: null, current: records.current },
    references: { active: { id: 99, data: {} }, snapshots: [] },
    formReferences: { active: { versionId: 99, options: { gradeStep: [{ value: "step-zero", label: { en: "Wrong active label" } }] } },
      snapshots: [{ versionId: 21, options: { gradeStep: [{ value: "step-zero", label: { en: "Saved step label" } }] } }] }, lang: "en" });

  assert.match(html, /Saved step label/u);
  assert.doesNotMatch(html, /Wrong active label/u);
  assert.match(html, /Unlisted value/u, "unknown stored options remain visible as raw values");
  assert.match(html, /No civil status record is saved/u);
  assert.match(html, /No initial administrative record is saved/u);
});

test("supports French, English, and Arabic native right-to-left layout without inventing missing records", () => {
  const french = renderCareerDossierHtml({ employee, records: {}, references: {}, formReferences: {}, lang: "fr" });
  const arabic = renderCareerDossierHtml({ employee, records: {}, references: {}, formReferences: {}, lang: "ar" });

  assert.match(french, /Ministère des Hydrocarbures/u);
  assert.match(french, /Aucun dossier d’état civil enregistré/u);
  assert.match(arabic, /lang="ar" dir="rtl"/u);
  assert.match(arabic, /وزارة المحروقات/u);
  assert.match(arabic, /لا يوجد سجل للحالة المدنية/u);
  assert.equal((french.match(/<section\b/gu) || []).length, 3);
});

test("prints stored administrative option labels from the matching reference snapshot without recalculating", () => {
  const html = renderCareerDossierHtml({ employee, records: { current: records.current },
    references: { active: { id: 99, data: { rankCategoryTable: [{ rank: "rank-one" }] } }, snapshots: [
      { id: 11, data: { rankCategoryTable: [{ rank: "rank-one", label: { fr: "Libellé du grade enregistré" } }] } }
    ] }, formReferences: {}, lang: "fr" });

  assert.match(html, /Libellé du grade enregistré/u);
  assert.match(html, />123</u);
  assert.doesNotMatch(html, /<[^>]*>999</u);
});

test("uses an external stylesheet and the saved yes/no option catalog for a civil record", () => {
  const html = renderCareerDossierHtml({ employee, records: { civil: { ...records.civil, formReferenceVersionId: 31,
    data: { ...records.civil.data, birthDateEstimated: "yes-value" } } }, references: {},
    formReferences: { active: { versionId: 99, options: {} }, snapshots: [{ versionId: 31, options: {
      yesNo: [{ value: "yes-value", label: { en: "Saved yes label" } }]
    } }] }, lang: "en", stylesheetHref: "/src/features/hr/career-print.css?print=1&mode=plain" });

  assert.match(html, /<link rel="stylesheet" href="\/src\/features\/hr\/career-print\.css\?print=1&amp;mode=plain">/u);
  assert.match(html, /style-src 'self'/u);
  assert.doesNotMatch(html, /<style\b/u);
  assert.match(html, /Saved yes label/u);
  assert.doesNotMatch(html, /https?:\/\//u);
});
