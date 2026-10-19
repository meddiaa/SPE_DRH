import assert from "node:assert/strict";
import test from "node:test";
import { careerRegister } from "../../src/features/hr/career-register-views.js";
import { careerRegisterColumns, careerRegisterDirectoryColumns, careerRegisterFieldMapping } from "../../src/features/hr/career-register-fields.js";

const stateFor = (overrides = {}) => ({
  lang: "fr", signedIn: true, role: "hr", page: "careerCivilStatus", presentationMode: true,
  user: { permissions: ["employees.manage"] }, careerEmployees: [], careerTotal: 0, careerPage: 1, careerPageSize: 20,
  careerSearch: "", careerNameFilter: "", careerCodeFilter: "", careerStatusFilter: "", ...overrides
});

test("career register preserves each workbook table schema and maps calculated fields", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(careerRegisterFieldMapping).map(([page, mapping]) => [page, [mapping.worksheet, mapping.table, mapping.ref]])), {
    careerCivilStatus: ["bas_don_eta_siv", "bas_don_eta_siv", "A2:X3"],
    careerInitialSituation: ["bas_situ_adm_pre_recru", "bas_don_eta_siv139", "A2:W4"],
    careerCurrentSituation: ["bas_situ_adm_actu", "bas_don_eta_siv13", "A2:AO4"]
  });
  assert.deepEqual(Object.fromEntries(Object.entries(careerRegisterColumns).map(([page, columns]) => [page, columns.length])), {
    careerCivilStatus: 24, careerInitialSituation: 23, careerCurrentSituation: 41
  });
  assert.deepEqual(careerRegisterColumns.careerCivilStatus.slice(0, 6).map(column => column.sourceHeader), ["N", "ID2", "الاسم", "اللقب", "NOM", "Prenom"]);
  assert.deepEqual(careerRegisterColumns.careerInitialSituation.slice(0, 7).map(column => column.sourceHeader), [" ", "ID2", "الاسم", "اللقب", "طبيعة علاقة العمل", "منصب العمل", "الوضعية الإدارية"]);
  assert.deepEqual(careerRegisterColumns.careerCurrentSituation.slice(12, 22).map(column => column.sourceHeader), ["الرتبة  الحالية", "إبتداء من (الرتبة)", "رقم القرار أو المقرر (الرتبة)", "تاريخ القرار أو المقرر (الرتبة)", "رقم تأشيرة المراقب المالي (الرتبة)", "تاريخ  تأشيرة المراقب المالي (الرتبة)", "الصنف", "الدرجة", "إبتداء من(الدرجة)", "الرقم الاستدلالي"]);
  assert.deepEqual(careerRegisterColumns.careerInitialSituation.slice(-3).map(column => column.sourceHeader), ["الصنف في الوظيفة العليا", "الاقدمية في الوظيفة العليا", "الرقم الاستدلالي في الوظيفة العليا"]);
  assert.deepEqual(careerRegisterColumns.careerCurrentSituation.slice(-3).map(column => column.sourceHeader), ["الصنف في الوظيفة العليا", "الاقدمية في الوظيفة العليا", "الرقم الاستدلالي في الوظيفة العليا"]);
  for (const [page, mapping] of Object.entries(careerRegisterFieldMapping)) {
    assert.equal(mapping.columns, careerRegisterColumns[page]);
    assert.ok(mapping.columns.every(column => column.sourceHeader !== undefined && column.sourceColumn && column.label.fr && column.label.en && column.label.ar));
  }
  assert.deepEqual(careerRegisterDirectoryColumns.map(column => column.property), ["fullName", "employeeNumber"]);
  assert.deepEqual(careerRegisterColumns.careerInitialSituation.slice(5, 12).map(column => column.property), [
    "recruitmentGrade", "administrativeStatus", "recruitmentStartDate", "recruitmentDecisionNumber",
    "recruitmentDecisionDate", "recruitmentFinancialVisaNumber", "recruitmentFinancialVisaDate"
  ]);
  assert.deepEqual(careerRegisterColumns.careerInitialSituation.slice(5, 12).map(column => column.sourceColumn), ["F", "G", "H", "I", "J", "K", "L"]);
  assert.equal(careerRegisterColumns.careerInitialSituation[5].label.en, "Work position");
  assert.equal(careerRegisterColumns.careerInitialSituation[20].fieldKey, "category");
  assert.equal(careerRegisterColumns.careerInitialSituation[20].calculated, false);
  assert.equal(careerRegisterColumns.careerCurrentSituation[18].fieldKey, "gradeCategory");
  assert.equal(careerRegisterColumns.careerCurrentSituation[18].calculated, true);
  assert.equal(careerRegisterColumns.careerCurrentSituation[38].fieldKey, "seniorFunctionCategory");
  assert.equal(careerRegisterColumns.careerCurrentSituation[38].calculated, false);
});

test("career register renders authorized localized section lists with safe available data", () => {
  const employee = {
    id: 17, internalCode: "<img src=x>", employeeNumber: "HR-007", firstName: "Amina", lastName: "Example",
    dateOfBirth: "1990-02-03", birthWilaya: "Alger", maritalStatus: "Married", gender: "Female"
  };
  const html = careerRegister(stateFor({ careerEmployees: [employee], careerTotal: 1 }));
  assert.match(html, /data-action="career-new-record" data-section="careerCivilStatus"/u);
  assert.match(html, /data-action="career-open" data-employee-id="17" data-section="careerCivilStatus"/u);
  assert.match(html, /Amina Example/u);
  assert.match(html, /HR-007/u);
  assert.match(html, /data-label="Prénom en arabe">—<\/td>/u);
  assert.match(html, /data-label="Nom en arabe">—<\/td>/u);
  assert.match(html, /data-label="Nom de famille en caractères latins">—<\/td>/u);
  assert.match(html, /&lt;img src=x&gt;/u);
  assert.doesNotMatch(html, /<img src=x>/u);
  assert.match(html, /aucune ligne du classeur n’a été importée/u);
  assert.match(careerRegister(stateFor({ lang: "en" })), /There are no employees/u);
  assert.match(careerRegister(stateFor({ lang: "ar", page: "careerCurrentSituation" })), /ملف جديد/u);
});

test("career register handles denied access, loading, errors and empty filtered results", () => {
  for (const override of [
    { signedIn: false }, { role: "employee" }, { user: { permissions: [] } }, { page: "careers" }
  ]) assert.match(careerRegister(stateFor(override)), /role="alert"/u);

  assert.match(careerRegister(stateFor({ careerLoading: true })), /role="status"/u);
  assert.match(careerRegister(stateFor({ careerError: "careerUnavailable" })), /role="alert"/u);
  assert.match(careerRegister(stateFor()), /Aucun agent à afficher/u);
  assert.match(careerRegister(stateFor({ careerSearch: "missing" })), /Aucun agent ne correspond aux filtres/u);
  assert.match(careerRegister(stateFor({ careerTotal: 3, careerPage: 2, careerPageSize: 2, careerEmployees: [{ id: 3 }] })), /data-action="career-page"/u);
});

test("initial recruitment register projects all seven saved workbook fields and leaves legacy status unassigned", () => {
  const initial = careerRegisterColumns.careerInitialSituation.slice(5, 12);
  const values = {
    recruitmentGrade: "Synthetic grade", administrativeStatus: "Synthetic status", recruitmentStartDate: "2024-01-02",
    recruitmentDecisionNumber: "DEC-0042", recruitmentDecisionDate: "2024-01-03",
    recruitmentFinancialVisaNumber: "VISA-0043", recruitmentFinancialVisaDate: "2024-01-04"
  };
  const html = careerRegister(stateFor({ page: "careerInitialSituation", careerEmployees: [{ id: 7, ...values }], careerTotal: 1 }));
  for (const column of initial) assert.ok(html.includes(values[column.property]), column.property);

  const legacyHtml = careerRegister(stateFor({ page: "careerInitialSituation", careerEmployees: [{ id: 8, recruitmentGrade: "Synthetic grade" }], careerTotal: 1 }));
  const statusCell = legacyHtml.match(/<td data-field="administrativeStatus"[^>]*>([\s\S]*?)<\/td>/u)?.[1];
  assert.equal(statusCell, "—", "older records without an administrative status remain visibly unassigned");
});

test("authenticated registers use the workbook columns in their original order", () => {
  for (const [page, columns] of Object.entries(careerRegisterColumns)) {
    const html = careerRegister(stateFor({ presentationMode: false, page, careerEmployees: [{ id: 17, firstNameAr: "أمينة", recordVersion: 1 }], careerTotal: 1 }));
    const headers = [...html.matchAll(/<th\b[^>]*>/gu)];
    assert.equal(headers.length, columns.length + 1, page);
    const workbookColumns = [...html.matchAll(/<th[^>]*data-column="([A-Z]+)"/gu)].map(match => match[1]);
    assert.deepEqual(workbookColumns, columns.map(column => column.sourceColumn));
    assert.match(html, /class="table-wrap career-register-scroll"/u);
    assert.match(html, /tabindex="0"/u);
    assert.match(html, /أمينة/u);
  }
});

test("RH civil list renders complete NIN and NSS with leading zeroes in FR/EN/AR", () => {
  for (const lang of ["fr", "en", "ar"]) {
    const employee = { id: 17, nin: "000000000012345678", socialSecurityNumber: "04000000000001" };
    const html = careerRegister(stateFor({ lang, presentationMode: false, careerEmployees: [employee], careerTotal: 1 }));
    for (const value of [employee.nin, employee.socialSecurityNumber]) assert.ok(html.includes(`<bdi dir="ltr">${value}</bdi>`));
    assert.ok(!html.includes("•"));
    for (const override of [{ signedIn: false }, { role: "employee" }, { role: "admin" }, { user: { permissions: [] } }]) {
      const denied = careerRegister(stateFor({ lang, careerEmployees: [employee], careerTotal: 1, ...override }));
      assert.ok(!denied.includes(employee.nin));
      assert.ok(!denied.includes(employee.socialSecurityNumber));
    }
  }
});

test("register actions show only the button with accessible employee context", () => {
  for (const lang of ["fr", "en", "ar"]) for (const page of Object.keys(careerRegisterColumns)) {
    const html = careerRegister(stateFor({ lang, page, presentationMode: false,
      careerEmployees: [{ id: 17, firstName: "Amine", lastName: "Example", employeeNumber: "000001041234", recordVersion: 7 }], careerTotal: 1 }));
    assert.ok(html.includes("Amine Example"));
    assert.ok(html.includes("000001041234"));
    const action = html.match(/<td class="table-actions career-register-action"[\s\S]*?<\/td>/u)?.[0];
    assert.ok(action);
    assert.doesNotMatch(action, /· v7|Enregistré|Saved|محفوظ/u);
    assert.match(action, /aria-label="[^"]*Amine Example · 000001041234"/u);
    assert.match(action, /^<td[^>]*><button\b[^>]*>[^<]+<\/button><\/td>$/u);
    assert.match(action, /class="button button--record"/u);
  }
});
