import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCareerSupplementController, emptyCareerSupplements } from "../../src/features/hr/career-supplement-controller.js";
import { careerSupplementDialog, careerSupplements } from "../../src/features/hr/career-supplement-views.js";
import {
  careerSupplementKinds, careerSupplementReferenceData, supplementFields,
  supplementReferenceList, supplementReferenceOptions
} from "../../src/shared/career-supplements.js";
import { t } from "../../src/shared/i18n.js";

const ok = body => ({ ok: true, status: 200, body });
const bad = (status, body) => ({ ok: false, status, body });
const employee = { id: "12", firstName: "Amina", lastName: "Test", birthDate: "1990-01-01", internalCode: "000012901234" };
const reference = { id: 9, version: 3, data: careerSupplementReferenceData };
const referenceBundle = { active: reference, snapshots: [reference] };
const pages = {
  termination: "careerTermination", "special-case": "careerSpecialCases",
  training: "careerTraining", qualification: "careerQualification"
};

function stateFor(page, overrides = {}) {
  return {
    ...structuredClone(initialState), signedIn: true, role: "hr", page, lang: "en", authEpoch: 5,
    user: { permissions: ["employees.view", "employees.manage", "history.view"] }, csrfToken: "csrf-token",
    careerSupplements: emptyCareerSupplements(), ...overrides
  };
}

function sample(kind, references = reference.data) {
  return Object.fromEntries(supplementFields(kind).map(field => [field.name,
    field.type === "date" ? field.name === "toDate" ? "2010-01-02" : field.name === "endDate" ? "2010-01-03" : "2010-01-01"
      : field.type === "select" ? supplementReferenceOptions(kind, field.name, references)[0]?.value ?? ""
        : "Verified value"
  ]));
}

function formFor(data, correctionReason = "") {
  const values = { ...data, correctionReason };
  return { elements: { namedItem: name => Object.hasOwn(values, name) ? { value: values[name] } : null } };
}

function setup(page, options = {}) {
  const state = stateFor(page, options.state);
  const calls = { saves: [], loads: 0 };
  const currentEmployee = options.employee ?? employee;
  const entry = options.entry ?? null;
  const api = {
    listCareerRecords: async () => ok({ employees: [currentEmployee], page: 1, pageSize: 25, total: 1 }),
    getCareerSupplements: async (id, kind, requestedPage) => {
      calls.loads += 1;
      if (options.getCareerSupplements) return options.getCareerSupplements(id, kind, requestedPage, calls.loads);
      const selectedEntry = entry && entry.kind === kind ? [entry] : [];
      return ok({ employee: currentEmployee, civilVersion: 2, entries: selectedEntry,
        references: referenceBundle, referenceVersionId: reference.id, page: requestedPage, pageSize: 25, total: selectedEntry.length });
    },
    getCareerSupplementReferences: async () => ok({ referenceVersionId: reference.id, references: referenceBundle }),
    saveCareerSupplement: async (...args) => {
      calls.saves.push(args);
      return options.saveCareerSupplement ? options.saveCareerSupplement(...args) : ok({ entry: { id: "77" }, civilVersion: 2 });
    }
  };
  const controller = createCareerSupplementController({ state, draw: () => {}, api });
  return { state, controller, calls };
}

test("workbook-backed supplement forms expose each kind's ordered fields and translated references", async () => {
  assert.deepEqual(Object.keys(pages), careerSupplementKinds);
  for (const [kind, page] of Object.entries(pages)) {
    const { state, controller } = setup(page);
    assert.equal(await controller.loadEmployee(employee.id), true);
    assert.equal(controller.open(), true);
    const html = careerSupplementDialog(state);
    const fields = supplementFields(kind);
    let previous = -1;
    for (const field of fields) {
      const position = html.indexOf(`name="${field.name}"`);
      assert.ok(position > previous, `${kind}.${field.name} should follow workbook column order`);
      previous = position;
      assert.ok(html.includes(t("en", field.label.en)), `${kind}.${field.name} should use translated workbook label`);
    }
    assert.match(html, /id="career-supplement-form"/u);
    assert.doesNotMatch(html, /version history|historique des versions|revisions|data-action="career-supplement-history"/iu);
  }
});

test("the termination reasons page is a read-only reference list with no workbook internals", async () => {
  const state = stateFor("careerTerminationReasons", { lang: "ar" });
  const controller = createCareerSupplementController({ state, draw: () => {}, api: {
    listCareerRecords: async () => ok({ employees: [], page: 1, pageSize: 25, total: 0 }),
    getCareerSupplements: async () => ok({}),
    getCareerSupplementReferences: async () => ok({ referenceVersionId: reference.id, references: referenceBundle }),
    saveCareerSupplement: async () => { throw new Error("reference page cannot save"); }
  } });
  assert.equal(await controller.loadReferences(), true);
  const html = careerSupplements(state);
  assert.ok(html.includes(t("ar", "careerTerminationReasons")));
  assert.ok(html.includes(supplementReferenceList("termination-reasons", referenceBundle.active)[0].label.ar));
  assert.doesNotMatch(html, /career-supplement-form|liste_d[eé]roulante|AZ2:AZ8|sourceSheet|workbook|career-supplement-(new|edit|delete)|version history|revisions/iu);
});

test("local validation clears only invalid fields and preserves valid values", async () => {
  const { state, controller } = setup("careerTermination");
  await controller.loadEmployee(employee.id);
  controller.open();
  const draft = { ...sample("termination"), reason: "NOT-A-REFERENCE", decisionNo: "keep this valid", startDate: "1989-12-31" };
  assert.equal(controller.review(formFor(draft)), false);
  const current = state.careerSupplements;
  assert.equal(current.draft.reason, "");
  assert.equal(current.draft.startDate, "");
  assert.equal(current.draft.decisionNo, "keep this valid");
  assert.equal(current.errors.reason, "REFERENCE_NOT_FOUND");
  assert.equal(current.errors.startDate, "BEFORE_BIRTH");
  assert.equal(current.confirm, false);
  const html = careerSupplementDialog(state);
  assert.match(html, /name="reason"[^>]*aria-invalid="true"/u);
  assert.match(html, /name="startDate"[^>]*aria-invalid="true"/u);
  assert.doesNotMatch(html, /name="decisionNo"[^>]*aria-invalid/u);
  assert.ok(html.includes(t("en", "careerSupplementBeforeBirth")));
});

test("required and interval validation messages are distinct and translated", async () => {
  const { state, controller } = setup("careerTraining");
  await controller.loadEmployee(employee.id);
  controller.open();
  const incomplete = sample("training");
  incomplete.toDate = "";
  assert.equal(controller.review(formFor(incomplete)), false);
  assert.equal(state.careerSupplements.errors.toDate, "REQUIRED");
  assert.ok(careerSupplementDialog(state).includes(t("en", "careerSupplementRequired")));

  const inverted = { ...sample("training"), fromDate: "2011-01-02", toDate: "2011-01-01" };
  assert.equal(controller.review(formFor(inverted)), false);
  assert.equal(state.careerSupplements.errors.toDate, "BEFORE_START");
  assert.ok(careerSupplementDialog(state).includes(t("en", "careerSupplementBeforeStart")));
});

test("correction reason stays separate from a workbook field named reason", async () => {
  const record = { id: "44", kind: "special-case", version: 6, referenceVersionId: reference.id,
    data: { ...sample("special-case"), reason: "Original business reason" } };
  const { state, controller, calls } = setup("careerSpecialCases", { entry: record });
  await controller.loadEmployee(employee.id);
  assert.equal(controller.open(record.id), true);
  assert.equal(controller.open(record.id, true), true);
  const draft = { ...sample("special-case"), reason: "Corrected business reason" };
  const correction = "Verified against the signed decision";
  assert.equal(controller.review(formFor(draft, correction)), true);
  const reviewHtml = careerSupplementDialog(state);
  assert.ok(reviewHtml.includes("Corrected business reason"));
  assert.ok(reviewHtml.includes(correction));
  assert.equal(await controller.save(), true);
  const [employeeId, kind, entryId, payload, csrf] = calls.saves[0];
  assert.equal(employeeId, "12");
  assert.equal(kind, "special-case");
  assert.equal(entryId, "44");
  assert.equal(payload.data.reason, "Corrected business reason");
  assert.equal(payload.reason, correction);
  assert.equal(payload.expectedVersion, 6);
  assert.equal(csrf, "csrf-token");
});

test("correction reasons reject control and Unicode format separators without clearing business fields", async () => {
  for (const invalid of ["\n", "\u200B", "\u2028", "\u2029"]) {
    const record = { id: "44", kind: "special-case", version: 6, referenceVersionId: reference.id,
      data: { ...sample("special-case"), reason: "Original business reason" } };
    const { state, controller } = setup("careerSpecialCases", { entry: record });
    await controller.loadEmployee(employee.id);
    controller.open(record.id, true);
    const businessReason = "Corrected business reason";
    assert.equal(controller.review(formFor({ ...sample("special-case"), reason: businessReason }, `Checked${invalid}decision details`)), false);
    const current = state.careerSupplements;
    assert.equal(current.reason, "");
    assert.equal(current.errors.correctionReason, "invalid");
    assert.equal(current.draft.reason, businessReason);
    const html = careerSupplementDialog(state);
    assert.match(html, /name="correctionReason"[^>]*aria-invalid="true"/u);
    assert.doesNotMatch(html, /name="reason"[^>]*aria-invalid/u);
    assert.ok(html.includes(t("en", "careerSupplementCorrectionReasonInvalid")));
  }
});

test("overlong correction reason is cleared and highlighted at save review only", async () => {
  const record = { id: "44", kind: "special-case", version: 6, referenceVersionId: reference.id,
    data: { ...sample("special-case"), reason: "Original business reason" } };
  const { state, controller, calls } = setup("careerSpecialCases", { entry: record });
  await controller.loadEmployee(employee.id);
  controller.open(record.id, true);
  const businessReason = "Corrected business reason";
  assert.equal(controller.review(formFor({ ...sample("special-case"), reason: businessReason }, "Valid correction reason")), true);
  state.careerSupplements.reason = "x".repeat(501);
  assert.equal(await controller.save(), false);
  const current = state.careerSupplements;
  assert.equal(current.reason, "");
  assert.equal(current.errors.correctionReason, "required");
  assert.equal(current.draft.reason, businessReason);
  assert.equal(current.confirm, false);
  assert.equal(calls.saves.length, 0);
  const html = careerSupplementDialog(state);
  assert.match(html, /name="correctionReason"[^>]*aria-invalid="true"/u);
  assert.doesNotMatch(html, /name="reason"[^>]*aria-invalid/u);
  assert.ok(html.includes(t("en", "careerSupplementCorrectionReasonRequired")));
});

test("server field errors clear only returned fields and leave the valid draft editable", async () => {
  const { state, controller } = setup("careerTraining", { saveCareerSupplement: async () => bad(400, {
    errors: { duration: "INVALID_VALUE" }
  }) });
  await controller.loadEmployee(employee.id);
  controller.open();
  const draft = { ...sample("training"), duration: "bad server value" };
  assert.equal(controller.review(formFor(draft)), true);
  assert.equal(await controller.save(), false);
  assert.equal(state.careerSupplements.draft.duration, "");
  assert.equal(state.careerSupplements.draft.fromDate, "2010-01-01");
  assert.equal(state.careerSupplements.modal, "edit");
  assert.equal(state.careerSupplements.errors.duration, "INVALID_VALUE");
});

test("version conflicts refresh server versions while preserving the reviewed draft", async () => {
  const record = { id: "44", kind: "special-case", version: 6, referenceVersionId: reference.id,
    data: { ...sample("special-case"), reason: "Original" } };
  const { state, controller, calls } = setup("careerSpecialCases", {
    entry: record,
    getCareerSupplements: async (id, kind, page, loadNo) => ok({ employee, civilVersion: loadNo === 1 ? 2 : 3,
      entries: [{ ...record, version: loadNo === 1 ? 6 : 7 }], references: referenceBundle,
      referenceVersionId: reference.id, page, pageSize: 25, total: 1 }),
    saveCareerSupplement: async () => bad(409, { error: "CAREER_SUPPLEMENT_ENTRY_VERSION_CONFLICT" })
  });
  await controller.loadEmployee(employee.id);
  controller.open(record.id, true);
  const draft = { ...sample("special-case"), reason: "Draft kept after conflict" };
  assert.equal(controller.review(formFor(draft, "Correction reason with enough detail")), true);
  assert.equal(await controller.save(), false);
  const current = state.careerSupplements;
  assert.equal(current.civilVersion, 3);
  assert.equal(current.entryVersion, 7);
  assert.equal(current.modal, "edit");
  assert.equal(current.confirm, false);
  assert.equal(current.draft.reason, "Draft kept after conflict");
  assert.equal(current.error, "careerSupplementEntryConflict");
  assert.equal(calls.loads, 2);
});

test("a mismatched employee response cannot populate another employee's record", async () => {
  const wrongEmployee = { ...employee, id: "99", firstName: "Wrong" };
  const { state, controller } = setup("careerTermination", { getCareerSupplements: async () => ok({
    employee: wrongEmployee, civilVersion: 1, entries: [], references: referenceBundle, referenceVersionId: reference.id
  }) });
  assert.equal(await controller.loadEmployee(employee.id), false);
  assert.equal(state.careerSupplements.employee, null);
  assert.equal(state.careerSupplements.error, "careerSupplementUnavailable");
});

test("returning to the employee chooser clears the previous supplement draft and identity", async () => {
  const { state, controller } = setup("careerTermination");
  await controller.loadEmployee(employee.id);
  controller.open();
  state.careerSupplements.draft = { ...sample("termination"), notes: "private unsaved note" };
  controller.close();
  controller.handleAction("career-supplement-action-confirm", { dataset: {} });
  controller.backToList();
  await new Promise(resolve => setImmediate(resolve));
  const current = state.careerSupplements;
  assert.equal(current.employee, null);
  assert.equal(current.references, null);
  assert.deepEqual(current.draft, {});
  assert.deepEqual(current.errors, {});
  assert.equal(current.reason, "");
});

test("a late save response after reset cannot restore the old employee draft", async () => {
  let resolveSave;
  const pendingSave = new Promise(resolve => { resolveSave = resolve; });
  const { state, controller } = setup("careerTermination", { saveCareerSupplement: () => pendingSave });
  await controller.loadEmployee(employee.id);
  controller.open();
  assert.equal(controller.review(formFor(sample("termination"))), true);
  const saving = controller.save();
  assert.equal(state.careerSupplements.busy, true);
  controller.reset();
  resolveSave(ok({ entry: { id: "77" }, civilVersion: 3 }));
  await saving;
  assert.equal(state.careerSupplements.employee, null);
  assert.equal(state.careerSupplements.saved, false);
  assert.equal(state.careerSupplements.busy, false);
});
