import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";
import { createCareerRecordController } from "../../src/features/hr/career-record-controller.js";
import { civilStatus as renderCivilStatus } from "../../src/features/hr/civil-status-views.js";
import { careerRecordLinks } from "../../src/features/hr/career-record-components.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { workbookCareerReferences } from "../../src/features/hr/career-workbook-logic.js";
import { getInitialFormReferenceCatalog } from "../../server/db/form-references.mjs";

const formCatalog = getInitialFormReferenceCatalog();

const stateFor = (overrides = {}) => ({
  ...structuredClone(initialState), signedIn: true, role: "hr", page: "careerCivilStatus", authEpoch: 4,
  user: { permissions: ["employees.manage", "history.view"] }, csrfToken: "csrf-test", careerSectionMode: "form",
  careerRecordMode: "create", careerRecordVersion: 0, careerSelectedEmployeeId: null,
  careerRecordConfirm: false, careerRecordBusy: false,
  careerWorkbookContext: { formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId },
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
    assert.equal([...html.matchAll(/data-action="career-record-link"/gu)].length, 10);
    assert.match(html, /<section class="civil-status-group career-record-panel" aria-labelledby="career-record-links-title">/u);
    const linkedTitle = html.match(/<h2 class="section-title" id="career-record-links-title">([^<]+)<\/h2>/u)?.[1];
    assert.ok(linkedTitle);
    assert.ok(html.includes(`<nav class="career-record-links" aria-label="${linkedTitle}">`));
    assert.doesNotMatch(html, /career-record-history|Version history|Historique des versions|سجل الإصدارات|PRIVATE_ACTOR|PRIVATE_REASON|· v[123]/u);
  }
});

test("linked-section buttons use full localized titles and clearly identify the current section", () => {
  const titles = {
    fr: ["État civil", "Situation administrative au premier recrutement", "Situation administrative actuelle", "Parcours professionnel dans les grades", "Parcours professionnel dans les postes supérieurs", "Parcours professionnel dans les fonctions supérieures"],
    en: ["Civil status", "Administrative status at initial recruitment", "Current administrative status", "Career history in grades", "Career history in senior positions", "Career history in senior functions"],
    ar: ["الحالة المدنية", "الوضعية الإدارية عند أول توظيف", "الوضعية الإدارية الحالية", "المسار المهني في الرتب", "المسار المهني في المناصب العليا", "المسار المهني في الوظائف العليا"]
  };
  const pages = ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation", "careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory"];
  for (const lang of Object.keys(titles)) for (const page of pages) {
    const state = stateFor({ lang, page, careerSelectedEmployeeId: "12",
      careerRecords: { civil: { version: 3 }, initial: { version: 2 }, current: null } });
    const html = careerRecordLinks(state);
    const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gu)].map(match => match[0]);
    assert.equal(buttons.length, 10);
    for (const [index, button] of buttons.slice(0, 6).entries()) {
      assert.ok(button.includes(`<span class="career-record-link__title">${titles[lang][index]}</span>`));
      assert.ok(button.includes(`data-page="${pages[index]}"`));
      assert.ok(button.includes('data-employee-id="12"'));
      assert.equal(button.includes('aria-current="page"'), pages[index] === page);
      assert.equal(button.includes(" disabled"), pages[index] === page);
      if (index < 3) assert.ok(button.includes(`career-record-link__status--${index < 2 ? "saved" : "empty"}`));
    }
    const busy = careerRecordLinks({ ...state, careerRecordBusy: true });
    assert.equal([...busy.matchAll(/ disabled/gu)].length, 10, "Navigation remains disabled during a save");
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
  return { state, controller, civil, administrative };
}

test("reopening initial recruitment and clicking Next retains every saved administrative status", async () => {
  for (const option of formCatalog.options.administrativeStatus) {
    const { state, controller, administrative } = setup({ page: "careerInitialSituation",
      careerSectionMode: "list", careerEmployees: [{ id: 12 }] });
    await withFetch(async () => response(200, {
      employee: { id: 12 }, links: { internalCode: "000001901234", civilVersion: 1 },
      references: { active: { id: 1, data: workbookCareerReferences }, snapshots: [] },
      records: { civil: { version: 1, data: { birthDate: "1990-01-01" } },
        initial: { version: 1, data: { administrativeStatus: option.value } }, current: null }
    }), async () => {
      await controller.open(12);
      assert.equal(state.careerAdministrativeDraft.administrativeStatus, option.value);
      administrative.next({ elements: {} });
      assert.equal(state.careerAdministrativeStep, 2);
      assert.equal(state.careerAdministrativeDraft.administrativeStatus, option.value);
      const group = administrativeStatusForms.careerInitialSituation.groups[1];
      const fields = administrativeStatusForms.careerInitialSituation.fields.filter(field => group.fields.includes(field.name));
      const elements = Object.fromEntries(fields.map(field => [field.name, { value: field.name === "administrativeStatus"
        ? option.value : field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" : "Synthetic") }]));
      administrative.next({ elements });
      assert.equal(state.careerAdministrativeDraft.administrativeStatus, option.value);
      assert.equal(state.careerAdministrativeFieldErrors.administrativeStatus, undefined);
    });
  }
});

async function withFetch(fetcher, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url) === "/api/hr/form-references") return response(200, { catalog: formCatalog });
    const result = await fetcher(url, options);
    if (result.ok && String(url).includes("/career-records") && String(url).includes("/employees/")) {
      const body = await result.json();
      body.formReferences ??= { active: formCatalog, snapshots: [formCatalog] };
      return response(result.status, body);
    }
    return result;
  };
  try { await run(); }
  finally { if (original === undefined) delete globalThis.fetch; else globalThis.fetch = original; }
}

test("civil and administrative forms refuse a dossier response for a different employee", async () => {
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    const { state, controller } = setup({ page, careerSectionMode: "list", careerEmployees: [{ id: 12 }] });
    await withFetch(async () => response(200, { employee: { id: 99 },
      records: { civil: { version: 1, data: { firstNameLatin: "WRONG_PERSON" } } } }), async () => {
      await controller.open(12);
      assert.equal(state.careerRecords, null);
      assert.ok(state.careerRecordError);
      assert.ok(!JSON.stringify(state.civilStatusDraft).includes("WRONG_PERSON"));
      assert.ok(!JSON.stringify(state.careerAdministrativeDraft).includes("WRONG_PERSON"));
    });
  }
});

test("closing a dossier reloads its register at the original page", async () => {
  const { state, controller } = setup({ careerPage: 3 });
  const paths = [];
  await withFetch(async url => {
    paths.push(String(url)); return response(200, { employees: [], page: 3, pageSize: 25, total: 60 });
  }, async () => {
    controller.close();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.page, "careerCivilStatus");
    assert.equal(state.careerPage, 3);
    assert.ok(paths[0].includes("page=3"));
  });
});

test("Back from a newly selected administrative dossier restores its civil employee picker", async () => {
  const { state, controller } = setup({ page: "careerInitialSituation", careerSectionMode: "list" });
  await withFetch(async url => String(url).includes("/employees/") ? response(200, {
    employee: { id: 12 }, links: { civilVersion: 1, internalCode: "000001901234" },
    records: { civil: { version: 1, data: { firstNameLatin: "Amine", birthDate: "1990-01-01" } } },
    references: { active: { id: 1, data: workbookCareerReferences } }
  }) : response(200, { employees: [{ id: 12 }], page: 3, pageSize: 25, total: 60 }), async () => {
    await controller.beginNew();
    state.careerChooseSearch = "Amine";
    await controller.loadCivilChoices(3);
    await controller.chooseCivilEmployee(12);
    assert.equal(state.careerSelectedEmployeeId, "12");
    controller.backToList();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.careerRecordChoosingEmployee, true);
    assert.equal(state.careerSelectedEmployeeId, null);
    assert.equal(state.careerChooseSearch, "Amine");
    assert.equal(state.careerChoosePage, 3);
    assert.equal(state.page, "careerInitialSituation");
  });
});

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
      assert.equal(Object.hasOwn(payload.data, "birthRegistryCommuneCode"), false);
      assert.equal(Object.hasOwn(payload, "lookupProof"), false);
      assert.equal(state.careerSectionMode, "list");
      assert.equal(state.careerRecordSaved, true);
      assert.equal(state.careerEmployees[0].id, 81);
      assert.equal(state.careerSearch, "");
      assert.equal(state.careerNameFilter, "");
      assert.equal(state.careerCodeFilter, "");
      assert.equal(state.careerStatusFilter, "");
    } finally {
      if (original === undefined) delete globalThis.fetch; else globalThis.fetch = original;
    }
  });
});

test("saving any career section preserves filters entered by the user", async () => {
  const filters = { careerSearch: "manual search", careerNameFilter: "Amina", careerCodeFilter: "000018", careerStatusFilter: "ACTIVE" };
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    const { state, controller } = setup({ ...filters, page, careerRecordConfirm: true,
      civilStatusPhase: "review", careerAdministrativePhase: "review", careerRecordVersion: 1,
      careerSelectedEmployeeId: "18", careerRecordReason: "Verified correction" });
    await withFetch(async (url, options = {}) => options.method === "POST" ? response(200, {
      employee: { id: 18, firstName: "Changed", internalCode: "000099901234" },
      record: { version: 2 }
    }) : response(200, { employees: [{ id: 18 }], page: 1, pageSize: 25, total: 1 }), async () => {
      await controller.confirmSave();
      assert.equal(state.careerRecordSaved, true);
      for (const [key, expected] of Object.entries(filters)) assert.equal(state[key], expected, `${page}: ${key}`);
    });
  }
});

test("opening and closing any career section keeps the user's filters unchanged", async () => {
  const filters = { careerSearch: "manual search", careerNameFilter: "Amina", careerCodeFilter: "000018", careerStatusFilter: "ACTIVE" };
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    const { state, controller } = setup({ ...filters, page, careerSectionMode: "list", careerEmployees: [{ id: 18 }] });
    await withFetch(async url => String(url).includes("/employees/") ? response(200, {
      employee: { id: 18, firstName: "Changed", internalCode: "000099901234" },
      records: { civil: { version: 1, data: { firstNameLatin: "Changed", birthDate: "1990-01-01" } },
        initial: { version: 1, data: {} }, current: { version: 1, data: {} } },
      links: { civilVersion: 1, internalCode: "000099901234" },
      references: { active: { id: 1, data: workbookCareerReferences } }
    }) : response(200, { employees: [{ id: 18 }], page: 1, pageSize: 25, total: 1 }), async () => {
      await controller.open(18);
      assert.equal(state.careerRecordMode, "edit");
      for (const [key, expected] of Object.entries(filters)) assert.equal(state[key], expected, `${page}: ${key}`);
      controller.close();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(state.careerSectionMode, "list");
      for (const [key, expected] of Object.entries(filters)) assert.equal(state[key], expected, `${page}: ${key}`);
    });
  }
});

test("starting a new civil record clears the previously selected employee identity and code", async () => {
  const { state, controller } = setup({
    careerSectionMode: "list",
    careerWorkbookContext: { employeeId: 18, internalCode: "000026901234", firstName: "Old", familyName: "Person" },
    civilStatusDraft: { firstNameLatin: "Old", internalCode: "000026901234" }
  });
  await withFetch(async () => response(200, {}), async () => controller.beginNew("careerCivilStatus"));
  assert.equal(state.careerRecordMode, "create");
  assert.equal(state.careerWorkbookContext.employeeId, undefined);
  assert.equal(state.civilStatusDraft.firstNameLatin, "");
  assert.equal(state.civilStatusDraft.internalCode, "");
});

test("a late form catalog cannot open an editable form after authentication changes", async () => {
  const pending = deferred();
  const original = globalThis.fetch;
  globalThis.fetch = () => pending.promise;
  try {
    const { state, controller } = setup({ careerSectionMode: "list" });
    const opening = controller.beginNew();
    controller.reset();
    state.authEpoch += 1;
    state.page = "careerCurrentSituation";
    pending.resolve(response(200, { catalog: formCatalog }));
    await opening;
    assert.equal(state.careerRecordMode, "list");
    assert.equal(state.careerActionBaseline, null);
    assert.deepEqual(state.careerWorkbookContext, {});
  } finally {
    if (original === undefined) delete globalThis.fetch; else globalThis.fetch = original;
  }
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

test("opening an existing civil record hides the editor until load completes and stays closed on failure", async () => {
  const pending = deferred();
  await withFetch(() => pending.promise, async () => {
    const { state, controller } = setup({ careerSectionMode: "list", careerEmployees: [{ id: 12 }],
      civilStatusDraft: { nin: "OLD_PRIVATE" }, civilStatusPhase: "review" });
    const opening = controller.open(12);

    assert.equal(state.careerRecordBusy, true);
    assert.equal(state.careerRecordMode, "loading");
    assert.equal(Object.hasOwn(state.civilStatusDraft, "nin"), false);
    assert.match(renderCivilStatus(state), /role="status"/u);
    assert.doesNotMatch(renderCivilStatus(state), /id="civil-status-form"|civil-status-next|OLD_PRIVATE/u);

    pending.resolve(response(503, { error: "unavailable" }));
    await opening;

    assert.equal(state.careerRecordBusy, false);
    assert.equal(state.careerRecordMode, "unavailable");
    assert.equal(state.careerRecordError, "careerRecordUnavailable");
    assert.doesNotMatch(renderCivilStatus(state), /id="civil-status-form"|civil-status-next|OLD_PRIVATE/u);
    assert.match(renderCivilStatus(state), /data-action="civil-status-close"/u);
  });
});

test("career corrections still send version checks and require a reason without history UI", async () => {
  const posts = [];
  await withFetch(async (url, options = {}) => {
    posts.push({ url: String(url), options });
    return response(409, { error: "Career record conflict" });
  }, async () => {
    const { state, controller, administrative } = setup({ page: "careerCurrentSituation", careerAdministrativePhase: "review",
      careerSelectedEmployeeId: "12", careerRecordMode: "edit", careerRecordVersion: 2, careerRecordCivilVersion: 3,
      careerWorkbookContext: { references: structuredClone(workbookCareerReferences), referenceVersionId: 1,
        formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId },
      careerAdministrativeDraft: Object.fromEntries(administrativeStatusForms.careerCurrentSituation.fields
        .filter(field => !field.readonly).map(field => [field.name,
          field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "1" : "Verified change")])) });
    let validations = 0;
    const validate = administrative.validate;
    administrative.validate = () => { validations += 1; return validate(); };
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
    assert.equal(validations, 1, "Validation happens before opening confirmation, not again on confirm");
    assert.equal(state.careerRecordError, "careerRecordRefresh");
    assert.equal(state.careerRecordConfirm, false);
    assert.equal(state.careerRecordReason, "Verified correction reason");
    assert.equal(state.careerAdministrativeDraft.statusEffectiveDate, "2020-01-01");
    controller.requestSave();
    assert.equal(state.careerRecordConfirm, false, "A stale dossier cannot be resubmitted without refreshing");
  });
});

test("server field validation clears only rejected editable values and returns to the affected step", async () => {
  await withFetch(async () => response(400, { error: "INVALID_FIELDS", fields: ["statusDecisionNumber", "internalCode", "unknown"] }), async () => {
    const { state, controller } = setup({ page: "careerCurrentSituation", careerAdministrativePhase: "review",
      careerSelectedEmployeeId: "12", careerRecordMode: "edit", careerRecordVersion: 2, careerRecordCivilVersion: 3,
      careerWorkbookContext: { references: structuredClone(workbookCareerReferences), referenceVersionId: 1,
        formReferences: formCatalog, formReferenceVersionId: formCatalog.versionId },
      careerAdministrativeDraft: Object.fromEntries(administrativeStatusForms.careerCurrentSituation.fields
        .filter(field => !field.readonly).map(field => [field.name,
          field.options?.[0]?.value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "1" : "Verified value")])) });
    state.careerRecordReason = "Verified correction reason";

    controller.requestSave();
    await controller.confirmSave();

    assert.equal(state.careerAdministrativeError, "civilStatusInvalid");
    assert.equal(state.careerRecordError, "");
    assert.equal(state.careerAdministrativePhase, "edit");
    assert.equal(state.careerAdministrativeStep, 2);
    assert.equal(state.careerAdministrativeDraft.statusDecisionNumber, "");
    assert.equal(state.careerAdministrativeDraft.statusEffectiveDate, "2020-01-01");
    assert.equal(state.careerAdministrativeFieldErrors.statusDecisionNumber, "careerFormCheckField");
    assert.equal(Object.hasOwn(state.careerAdministrativeFieldErrors, "internalCode"), false);
    assert.equal(state.careerRecordReason, "Verified correction reason");
  });
});


test("new civil forms capture an independent editable baseline and clear it on reset", async () => {
  const { state, controller } = setup({ careerSectionMode: "list" });
  await withFetch(async () => response(200, {}), async () => controller.beginNew());
  assert.equal(state.careerActionBaseline.page, "careerCivilStatus");
  assert.equal(state.careerActionBaseline.employeeId, null);
  assert.equal(state.careerActionBaseline.recordVersion, 0);
  assert.equal(state.careerActionBaseline.data.firstNameLatin, "");
  assert.equal(Object.hasOwn(state.careerActionBaseline.data, "internalCode"), false);
  state.civilStatusDraft.firstNameLatin = "Edited";
  assert.equal(state.careerActionBaseline.data.firstNameLatin, "");
  controller.reset();
  assert.equal(state.careerActionBaseline, null);
});

test("loaded civil and administrative forms capture the saved editable baseline", async () => {
  await withFetch(async () => response(200, {
    employee: { id: 18, internalCode: "000018901234" },
    records: { civil: { version: 3, data: { firstNameLatin: "Amina", birthDate: "1990-01-01" } },
      initial: { version: 2, data: { decisionNumber: "Saved decision" } } },
    links: { civilVersion: 3, internalCode: "000018901234" }
  }), async () => {
    for (const page of ["careerCivilStatus", "careerInitialSituation"]) {
      const { state, controller } = setup({ page, careerSectionMode: "list", careerEmployees: [{ id: 18 }] });
      await controller.open(18);
      const baseline = state.careerActionBaseline;
      assert.equal(baseline.page, page);
      assert.equal(baseline.employeeId, "18");
      assert.equal(baseline.recordVersion, page === "careerCivilStatus" ? 3 : 2);
      const key = page === "careerCivilStatus" ? "firstNameLatin" : "decisionNumber";
      const draft = page === "careerCivilStatus" ? state.civilStatusDraft : state.careerAdministrativeDraft;
      const saved = baseline.data[key];
      draft[key] = "Changed";
      assert.equal(baseline.data[key], saved);
      assert.equal(Object.hasOwn(baseline.data, "internalCode"), false);
    }
  });
});

const registryIdentity = {
  nin: "001234567890123456", firstNameAr: "أمينة", familyNameAr: "اختبار", firstNameLatin: "Amina",
  familyNameLatin: "Test", birthDate: "1990-01-01", birthPlace: "Adrar", birthDateEstimated: "لا",
  birthRegistryCommuneCode: "0042"
};
const manualCivilFields = {
  fatherFirstNameAr: "محمد", fatherFirstNameLatin: "Mohamed", motherFirstNameAr: "فاطمة", motherFirstNameLatin: "Fatima",
  motherFamilyNameAr: "أمين", motherFamilyNameLatin: "Amine", gender: "أنثى", maritalStatus: "عزباء",
  childrenCount: "0", socialSecurityNumber: "90000000000001", address: "Synthetic address", phone: "0550000000"
};

test("a registry-enabled civil creation sends the lookup proof and the verified data", async t => {
  const { state, controller, civil } = setup({ careerSectionMode: "list" });
  let payload;
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (url === "/api/hr/form-references") return response(200, { catalog: formCatalog, civilRegistryRequired: true });
    if (url === "/api/hr/civil-registry/lookup") return response(200, { identity: registryIdentity, proof: "creation-proof" });
    if (url === "/api/hr/career-records/civil" && options.method === "POST") {
      payload = JSON.parse(options.body);
      return response(201, { record: { section: "civil", version: 1 } });
    }
    return response(200, { employees: [], page: 1, total: 0 });
  });
  await controller.beginNew();
  Object.assign(state.civilStatusDraft, manualCivilFields, { nin: registryIdentity.nin });
  state.civilStatusPhase = "review";
  controller.requestSave();
  assert.equal(state.careerRecordConfirm, false);
  assert.equal(state.civilStatusStep, 1);
  assert.equal(state.civilStatusPhase, "edit");

  await civil.lookupRegistry();
  state.civilStatusPhase = "review";
  controller.requestSave();
  await controller.confirmSave();

  assert.equal(payload.lookupProof, "creation-proof");
  assert.equal(payload.data.birthRegistryCommuneCode, "0042");
  assert.equal(payload.data.nin, registryIdentity.nin);
  assert.equal(Object.hasOwn(payload.data, "birthWilaya"), false);
  assert.equal(state.careerRecordSaved, true);
  assert.equal(civil.lookupProof(), null);
});

test("an existing civil record keeps its NIN and other edits when the server requests a fresh lookup", async t => {
  const { state, controller, civil } = setup({ careerSectionMode: "list", careerEmployees: [{ id: 18 }] });
  let payload;
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (url === "/api/hr/civil-registry/lookup") return response(200, { identity: registryIdentity, proof: "expired-proof" });
    if (options.method === "POST") {
      payload = JSON.parse(options.body);
      return response(422, { error: "CIVIL_REGISTRY_VERIFICATION_REQUIRED" });
    }
    return response(200, { civilRegistryRequired: true, employee: { id: 18, internalCode: "000018901234" },
      records: { civil: { version: 3, data: { ...registryIdentity, ...manualCivilFields,
        birthWilaya: "أدرار", birthDaira: "أدرار", birthCommune: "أدرار" } } },
      formReferences: { active: formCatalog, snapshots: [formCatalog] } });
  });
  await controller.open(18);
  civil.updateField("nin", "770000000000000000");
  assert.equal(state.civilStatusDraft.nin, registryIdentity.nin);
  civil.next({ elements: { nin: { value: "770000000000000000" } } });
  assert.equal(state.civilStatusStep, 2, "saved information remains browsable before verification");
  assert.equal(state.civilStatusDraft.nin, registryIdentity.nin);
  civil.back();
  await civil.lookupRegistry();
  state.civilStatusDraft.address = "Updated synthetic address";
  state.civilStatusPhase = "review";
  state.careerRecordReason = "Synthetic correction";
  controller.requestSave();
  await controller.confirmSave();

  assert.equal(payload.expectedVersion, 3);
  assert.equal(payload.lookupProof, "expired-proof");
  assert.equal(payload.data.nin, registryIdentity.nin);
  assert.equal(Object.hasOwn(payload.data, "birthCommune"), false);
  assert.equal(state.careerRecordConfirm, false);
  assert.equal(state.civilStatusStep, 1);
  assert.equal(state.civilStatusPhase, "edit");
  assert.equal(state.civilStatusRegistry?.status, "required");
  assert.equal(state.civilStatusDraft.address, "Updated synthetic address");
  assert.equal(state.civilStatusDraft.birthCommune, "أدرار");
  assert.equal(civil.lookupProof(), null);
});

test("a correction opened before registry verification became required returns to the saved NIN", async t => {
  const { state, controller, civil } = setup({ careerSectionMode: "list", careerEmployees: [{ id: 18 }] });
  const fetch = t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (url === "/api/hr/civil-registry/lookup") return response(200, { identity: registryIdentity, proof: "new-proof" });
    if (options.method === "POST") return response(422, { error: "CIVIL_REGISTRY_VERIFICATION_REQUIRED" });
    return response(200, { employee: { id: 18, internalCode: "000018901234" },
      records: { civil: { version: 3, data: { ...registryIdentity, ...manualCivilFields,
        birthWilaya: "أدرار", birthDaira: "أدرار", birthCommune: "أدرار" } } },
      formReferences: { active: formCatalog, snapshots: [formCatalog] } });
  });
  await controller.open(18);
  civil.updateField("nin", "770000000000000000");
  assert.equal(state.civilStatusDraft.nin, "770000000000000000");
  state.civilStatusDraft.address = "Updated synthetic address";
  state.civilStatusPhase = "review";
  state.careerRecordReason = "Synthetic correction";
  controller.requestSave();
  await controller.confirmSave();

  assert.equal(state.civilStatusDraft.nin, registryIdentity.nin);
  assert.equal(state.civilStatusDraft.birthActNumber, "9012");
  assert.equal(state.civilStatusDraft.address, "Updated synthetic address");
  await civil.lookupRegistry();
  const lookup = fetch.mock.calls.find(call => call.arguments[0] === "/api/hr/civil-registry/lookup");
  assert.deepEqual(JSON.parse(lookup.arguments[1].body), { nin: registryIdentity.nin });
});
