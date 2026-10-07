import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { createCareerRecordController } from "../../src/features/hr/career-record-controller.js";

const stateFor = (overrides = {}) => ({
  ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus", authEpoch: 4,
  user: { permissions: ["employees.manage", "history.view"] }, csrfToken: "csrf-test", careerSectionMode: "form",
  careerRecordMode: "create", careerRecordVersion: 0, careerSelectedEmployeeId: null,
  careerRecordConfirm: false, careerRecordBusy: false,
  ...overrides
});

const response = (status, body) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => "application/json" }, json: async () => body });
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
      birthDate: "1990-01-01", birthWilaya: "Alger", birthDaira: "Alger", birthCommune: "Alger", birthPlace: "Alger",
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

test("deferred lists, employee details, and revision history cannot restore data after reset or navigation", async t => {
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

  await t.test("revision history is cleared and late results ignored after close", async () => {
    const pending = deferred();
    await withFetch(() => pending.promise, async () => {
      const { state, controller } = setup({ careerSelectedEmployeeId: "12", careerRecordHistoryOpen: true });
      const loading = controller.loadHistory();
      controller.reset();
      pending.resolve(response(200, { history: [{ section: "civil", version: 1, data: { nin: "PRIVATE" } }], page: 1, pageSize: 100, total: 1 }));
      await loading;
      assert.deepEqual(state.careerRecordHistory, []);
      assert.equal(state.careerRecordHistoryOpen, false);
    });
  });
});
