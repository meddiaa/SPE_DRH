import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { createCareerRecordController } from "../../src/features/hr/career-record-controller.js";
import { careerRecordLinks } from "../../src/features/hr/career-record-components.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { workbookCareerReferences } from "../../src/features/hr/career-workbook-logic.js";

const stateFor = (overrides = {}) => ({
  ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus", authEpoch: 4,
  user: { permissions: ["employees.manage", "history.view"] }, csrfToken: "csrf-test", careerSectionMode: "form",
  careerRecordMode: "create", careerRecordVersion: 0, careerSelectedEmployeeId: null,
  careerRecordConfirm: false, careerRecordBusy: false,
  ...overrides
});

const response = (status, body) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => "application/json" }, json: async () => body });

test("linked career sections remain available without version-history controls or contents", () => {
  for (const lang of ["fr", "en", "ar"]) {
    const html = careerRecordLinks(stateFor({ lang, careerSelectedEmployeeId: "12",
      careerRecords: { civil: { version: 3 }, initial: { version: 2 }, current: null },
      careerRecordHistoryOpen: true, careerRecordHistoryLoading: false,
      careerRecordHistory: [{ section: "civil", version: 1, updatedBy: "PRIVATE_ACTOR", reason: "PRIVATE_REASON" }] }));
    assert.equal([...html.matchAll(/data-action="career-record-link"/gu)].length, 3);
    assert.doesNotMatch(html, /career-record-history|Version history|Historique des versions|سجل الإصدارات|PRIVATE_ACTOR|PRIVATE_REASON|· v[123]/u);
  }
});

test("linked-section buttons use full localized titles and clearly identify the current section", () => {
  const titles = {
    fr: ["État civil", "Situation administrative au premier recrutement", "Situation administrative actuelle"],
    en: ["Civil status", "Administrative status at initial recruitment", "Current administrative status"],
    ar: ["الحالة المدنية", "الوضعية الإدارية عند أول توظيف", "الوضعية الإدارية الحالية"]
  };
  const pages = ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"];
  for (const lang of Object.keys(titles)) for (const page of pages) {
    const state = stateFor({ lang, page, careerSelectedEmployeeId: "12",
      careerRecords: { civil: { version: 3 }, initial: { version: 2 }, current: null } });
    const html = careerRecordLinks(state);
    const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gu)].map(match => match[0]);
    assert.equal(buttons.length, 3);
    for (const [index, button] of buttons.entries()) {
      assert.ok(button.includes(`<span class="career-record-link__title">${titles[lang][index]}</span>`));
      assert.ok(button.includes(`data-page="${pages[index]}"`));
      assert.ok(button.includes('data-employee-id="12"'));
      assert.equal(button.includes('aria-current="page"'), pages[index] === page);
      assert.equal(button.includes(" disabled"), pages[index] === page);
      assert.ok(button.includes(`career-record-link__status--${index < 2 ? "saved" : "empty"}`));
    }
    const busy = careerRecordLinks({ ...state, careerRecordBusy: true });
    assert.equal([...busy.matchAll(/ disabled/gu)].length, 3, "Navigation remains disabled during a save");
  }
});
const deferred = () => {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
};

function setup(overrides) {
  const state = stateFor(overrides);
  const draw = () => {};
  const civil = createCivilStatusController({ state, draw });
  const administrative = createAdministrativeStatusController({ state, draw });
  const controller = createCareerRecordController({ state, civilStatus: civil, administrativeStatus: administrative, draw });
  return { state, controller };
}

async function withFetch(fetcher, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fetcher;
  try { await run(); }
  finally { if (original === undefined) delete globalThis.fetch; else globalThis.fetch = original; }
}

test("civil record confirmation posts once with CSRF, then reloads the saved section row", async () => {
  await withFetch(async (url, options = {}) => {
    if (options.method === "POST") return response(201, {
      employee: { id: 81, firstName: "Amina", lastName: "Test", internalCode: "000026901234" },
      record: { section: "civil", version: 1, data: { firstNameLatin: "Amina" } }, links: { employeeId: 81 }
    });
    return response(200, { employees: [{ id: 81, firstName: "Amina", lastName: "Test", internalCode: "0000261234", recordVersion: 1 }], page: 1, pageSize: 25, total: 1 });
  }, async () => {
    const { state, controller } = setup({ civilStatusPhase: "review", civilStatusDraft: {
      firstNameAr: "أمينة", familyNameAr: "اختبار", firstNameLatin: "Amina", familyNameLatin: "Test",
      birthDate: "1990-01-01", birthWilaya: "أدرار", birthDaira: "أدرار", birthCommune: "أدرار", birthPlace: "Adrar",
      birthDateEstimated: "لا", fatherFirstNameAr: "أ", fatherFirstNameLatin: "A", motherFirstNameAr: "م",
      motherFirstNameLatin: "M", motherFamilyNameAr: "م", motherFamilyNameLatin: "M", gender: "أنثى",
      maritalStatus: "عزباء", childrenCount: "0", nin: "123456789012345678", socialSecurityNumber: "90123456789012",
      address: "Alger", phone: "0550000000", internalCode: "FORGED"
    } });
    const calls = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (options.method === "POST") return response(201, {
        employee: { id: 81, firstName: "Amina", lastName: "Test", internalCode: "000026901234" },
        record: { section: "civil", version: 1, data: { firstNameLatin: "Amina" } }, links: { employeeId: 81 }
      });
      return response(200, { employees: [{ id: 81, firstName: "Amina", lastName: "Test", internalCode: "000026901234", recordVersion: 1 }], page: 1, pageSize: 25, total: 1 });
    };
    try {
      controller.requestSave();
      const save = controller.confirmSave();
      await controller.confirmSave();
      await save;
      const post = calls.find(call => call.options.method === "POST");
      assert.equal(calls.filter(call => call.options.method === "POST").length, 1);
      assert.equal(post.url, "/api/hr/career-records/civil");
      assert.equal(post.options.headers["X-CSRF-Token"], "csrf-test");
      const payload = JSON.parse(post.options.body);
      assert.equal(payload.expectedVersion, 0);
      assert.equal(payload.data.firstNameLatin, "Amina");
      assert.equal(Object.hasOwn(payload.data, "internalCode"), false);
      assert.equal(state.careerSectionMode, "list");
      assert.equal(state.careerRecordSaved, true);
      assert.equal(state.careerEmployees[0].id, 81);
    } finally {
      if (original === undefined) delete globalThis.fetch; else globalThis.fetch = original;
    }
  });
});

test("starting a new civil record clears the previously selected employee identity and code", () => {
  const { state, controller } = setup({
    careerSectionMode: "list",
    careerWorkbookContext: { employeeId: 18, internalCode: "000026901234", firstName: "Old", familyName: "Person" },
    civilStatusDraft: { firstNameLatin: "Old", internalCode: "000026901234" }
  });
  controller.beginNew("careerCivilStatus");
  assert.equal(state.careerRecordMode, "create");
  assert.equal(state.careerWorkbookContext.employeeId, undefined);
  assert.equal(state.civilStatusDraft.firstNameLatin, "");
  assert.equal(state.civilStatusDraft.internalCode, "");
});

test("deferred lists and employee details cannot restore data after reset or navigation", async t => {
  await t.test("a section list result is ignored after pagehide reset", async () => {
    const pending = deferred();
    await withFetch(() => pending.promise, async () => {
      const { state, controller } = setup({ careerSectionMode: "list", careerEmployees: [] });
      const loading = controller.loadList();
      controller.reset();
      state.careerEmployees = [];
      state.page = "careerInitialSituation";
      pending.resolve(response(200, { employees: [{ id: 11, firstName: "Private" }], page: 1, pageSize: 25, total: 1 }));
      await loading;
      assert.deepEqual(state.careerEmployees, []);
    });
  });

  await t.test("employee detail is ignored after switching sections", async () => {
    const pending = deferred();
    await withFetch(() => pending.promise, async () => {
      const { state, controller } = setup({ careerSectionMode: "list", careerEmployees: [{ id: 12 }] });
      const opening = controller.open(12);
      state.page = "careerCurrentSituation";
      controller.invalidate();
      pending.resolve(response(200, { employee: { id: 12 }, records: { civil: { version: 1, data: { nin: "PRIVATE" } } }, links: { employeeId: 12 } }));
      await opening;
      assert.equal(state.civilStatusDraft.nin, undefined);
      assert.equal(state.careerRecords, null);
    });
  });

  await t.test("an employee dossier is cleared and late results ignored after reset", async () => {
    const pending = deferred();
    await withFetch(() => pending.promise, async () => {
      const { state, controller } = setup({ careerSectionMode: "list", careerEmployees: [{ id: 12 }] });
      const loading = controller.open(12);
      controller.reset();
      pending.resolve(response(200, { employee: { id: 12 }, records: { civil: { version: 1, data: { nin: "PRIVATE" } } } }));
      await loading;
      assert.equal(state.careerRecords, null);
      assert.equal(state.careerSelectedEmployeeId, null);
      assert.equal(state.civilStatusDraft.nin, undefined);
    });
  });
});

test("career corrections still send version checks and require a reason without history UI", async () => {
  const posts = [];
  await withFetch(async (url, options = {}) => {
    posts.push({ url: String(url), options });
    return response(409, { error: "Career record conflict" });
  }, async () => {
    const { state, controller } = setup({ page: "careerCurrentSituation", careerAdministrativePhase: "review",
      careerSelectedEmployeeId: "12", careerRecordMode: "edit", careerRecordVersion: 2, careerRecordCivilVersion: 3,
      careerWorkbookContext: { references: structuredClone(workbookCareerReferences), referenceVersionId: 1 },
      careerAdministrativeDraft: Object.fromEntries(administrativeStatusForms.careerCurrentSituation.fields
        .filter(field => !field.readonly).map(field => [field.name,
          field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "1" : "Verified change")])) });
    controller.requestSave();
    await controller.confirmSave();
    assert.equal(posts.length, 0, "A correction without a reason must not be submitted");
    state.careerRecordReason = "Verified correction reason";
    await controller.confirmSave();
    assert.equal(posts.length, 1);
    const payload = JSON.parse(posts[0].options.body);
    assert.equal(payload.expectedVersion, 2);
    assert.equal(payload.expectedCivilVersion, 3);
    assert.equal(payload.reason, "Verified correction reason");
    assert.equal(state.careerRecordError, "careerRecordRefresh");
    assert.equal(state.careerRecordConfirm, false);
    controller.requestSave();
    assert.equal(state.careerRecordConfirm, false, "A stale dossier cannot be resubmitted without refreshing");
  });
});
