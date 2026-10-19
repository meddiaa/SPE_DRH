import assert from "node:assert/strict";
import test from "node:test";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { administrativeStatus } from "../../src/features/hr/administrative-status-views.js";

const stateFor = (page, overrides = {}) => ({
  lang: "fr", signedIn: true, role: "hr", page, presentationMode: true,
  user: { permissions: ["employees.manage"] }, careerAdministrativeDraft: {},
  careerAdministrativePhase: "edit", careerAdministrativeError: "", ...overrides
});

test("older initial records explain an unsaved status without inventing a value", () => {
  const state = stateFor("careerInitialSituation", { presentationMode: false,
    careerRecordVersion: 1, careerAdministrativeStep: 2 });
  assert.match(administrativeStatus(state), /data-notice="initial-status-missing"/u);
  state.careerAdministrativeDraft.administrativeStatus = administrativeStatusForms.careerInitialSituation.fields
    .find(field => field.name === "administrativeStatus").options[0].value;
  assert.doesNotMatch(administrativeStatus(state), /data-notice="initial-status-missing"/u);
  state.careerAdministrativeDraft.administrativeStatus = "";
  state.careerRecordVersion = 0;
  assert.doesNotMatch(administrativeStatus(state), /data-notice="initial-status-missing"/u);
});

test("administrative status metadata maps both workbook forms and retains source cells", () => {
  const initial = administrativeStatusForms.careerInitialSituation;
  const current = administrativeStatusForms.careerCurrentSituation;
  const byCell = form => Object.fromEntries(form.fields.map(field => [field.sourceCell, field]));
  assert.equal(initial.fields.length, 22);
  assert.equal(current.fields.length, 39);
  assert.deepEqual(initial.fields.map(field => field.sourceCell), [
    "B2", "B4", "F4", "B6", "B8", "G2", "F8", "B10", "F10", "B12", "F12", "B14", "F14",
    "B16", "F16", "B18", "F18", "B20", "F20", "B22", "B24", "F24"
  ]);
  assert.deepEqual(current.fields.map(field => field.sourceCell), [
    "B2", "B4", "F4", "B6", "B8", "F8", "B10", "F10", "B12", "F12", "B14", "F14",
    "B16", "F16", "B18", "F18", "B20", "B22", "F22", "B24", "B26", "F26", "B28", "F28",
    "B30", "F30", "B32", "F32", "B35", "F35", "B37", "F37", "B39", "F39", "B41", "F41",
    "B43", "B45", "F45"
  ]);
  for (const form of [initial, current]) {
    const names = form.fields.map(field => field.name);
    assert.equal(new Set(names).size, names.length, "field names must be unique within a form");
    assert.ok(form.fields.every(field => field.sourceSheet && field.sourceCell));
    assert.ok(form.fields.every(field => field.label.fr && field.label.en && field.label.ar));
    assert.ok(form.groups.every(group => group.title.fr && group.title.en && group.title.ar));
    assert.deepEqual(form.groups.flatMap(group => group.fields).sort(), [...names].sort());
    for (const field of form.fields.filter(field => field.options)) {
      assert.ok(field.options.length > 0);
      assert.ok(field.options.every(option => option.value && option.label.fr && option.label.en && option.label.ar));
      assert.ok(field.options.every(option => option.sourceValue !== undefined));
      for (const option of field.options) {
        if (["category", "seniorFunctionCategory"].includes(field.name)) continue; // Classification codes retain their source alphabet.
        const frenchPrefix = option.label.fr.split(" — ")[0];
        const englishPrefix = option.label.en.split(" — ")[0];
        assert.doesNotMatch(frenchPrefix, /[\u0600-\u06ff]/u, `${field.name} French option prefix should be translated`);
        assert.doesNotMatch(englishPrefix, /[\u0600-\u06ff]/u, `${field.name} English option prefix should be translated`);
      }
    }
  }
  const initialFields = byCell(initial);
  const currentFields = byCell(current);
  assert.equal(initialFields.B2.name, "internalCode");
  assert.equal(initialFields.B2.pending, true);
  assert.equal(initialFields.B2.disabled, true);
  assert.equal(initialFields.B2.required, false);
  assert.equal(initialFields.F8.type, "date");
  assert.equal(initialFields.F10.type, "date");
  assert.equal(initialFields.B10.type, "text", "decision numbers remain identifiers and preserve leading zeroes");
  assert.equal(currentFields.F26.type, "date");
  assert.equal(currentFields.F32.type, "number");
  assert.equal(currentFields.F45.type, "number");
  assert.equal(currentFields.B45.type, "select");
  assert.ok(currentFields.B45.options.length > 1, "seniority choices follow the workbook's duration headers");
  assert.equal(currentFields.B20.required, false, "formula-driven classification is readonly while its lookup is pending");
  assert.equal(currentFields.B20.readonly, true);
  assert.equal(currentFields.B24.required, false);
  assert.equal(currentFields.B24.readonly, true);
  assert.equal(initialFields.B8.options.length, 91);
  assert.equal(initialFields.B14.type, "text");
  assert.equal(initialFields.B14.options, undefined);
  assert.equal(initialFields.B22.type, "select");
  assert.equal(initialFields.B22.required, true);
  assert.equal(initialFields.B22.options.length, 13);
  assert.equal(currentFields.B6.options.length, 6);
  assert.equal(currentFields.B8.options.length, 15);
  assert.equal(currentFields.B22.options.length, 13);
  assert.equal(currentFields.B35.type, "text");
  assert.equal(currentFields.B43.options, initialFields.B22.options, "both forms reuse the category scale");
});

test("initial recruitment form renders the active group with a review-only flow", () => {
  const html = administrativeStatus(stateFor("careerInitialSituation"));
  assert.match(html, /id="administrative-status-form"/u);
  assert.match(html, /data-action="administrative-status-next"/u);
  assert.match(html, /data-action="administrative-status-close"/u);
  assert.match(html, /id="administrative-status-internalCode"[^>]*disabled/u);
  const form = administrativeStatusForms.careerInitialSituation;
  assert.match(html, /stepper--career-3/u);
  for (const field of form.fields.filter(field => form.groups[0].fields.includes(field.name) && field.required && !field.disabled && !field.readonly)) {
    assert.match(html, new RegExp(`name="${field.name}"[^>]*required`, "u"));
  }
  assert.match(html, /id="administrative-status-internalCode"[^>]*disabled/u);
  for (const field of form.fields.filter(field => !form.groups[0].fields.includes(field.name))) assert.doesNotMatch(html, new RegExp(`name="${field.name}"`, "u"));
  assert.doesNotMatch(html, /data-action="administrative-status-save"|data-action="administrative-status-delete"/u);
});

test("existing administrative record loading and failure states never render an editable form", () => {
  for (const page of ["careerInitialSituation", "careerCurrentSituation"]) {
    const loading = administrativeStatus(stateFor(page, { lang: "en", presentationMode: false, careerRecordMode: "loading",
      careerRecordBusy: true, careerAdministrativeDraft: { firstName: "Private" } }));
    assert.match(loading, /role="status"/u);
    assert.match(loading, /Loading employee record/u);
    assert.doesNotMatch(loading, /id="administrative-status-form"|administrative-status-next|Private/u);

    const failed = administrativeStatus(stateFor(page, { presentationMode: false, careerRecordMode: "unavailable",
      careerRecordError: "careerRecordUnavailable" }));
    assert.match(failed, /role="alert"/u);
    assert.match(failed, /data-action="administrative-status-close"/u);
    assert.doesNotMatch(failed, /id="administrative-status-form"|administrative-status-next/u);
  }
});

test("initial recruitment requires the translated administrative status choice in the recruitment group", () => {
  const form = administrativeStatusForms.careerInitialSituation;
  const status = form.fields.find(field => field.name === "administrativeStatus");
  assert.ok(status);
  assert.equal(status.type, "select");
  assert.equal(status.required, true);
  assert.equal(status.options, administrativeStatusForms.careerCurrentSituation.fields.find(field => field.name === "administrativeStatus").options);
  assert.ok(form.groups.find(group => group.id === "employment").fields.includes("administrativeStatus"));
  const html = administrativeStatus(stateFor("careerInitialSituation", { lang: "en", careerAdministrativeStep: 2 }));
  assert.match(html, /name="administrativeStatus"[^>]*required/u);
  for (const option of status.options) assert.ok(html.includes(option.value));
});

test("current administrative status form renders workbook dropdowns and number/date inputs", () => {
  const html = administrativeStatus(stateFor("careerCurrentSituation", { careerAdministrativeStep: 4 }));
  assert.match(html, /stepper--career-5/u);
  assert.match(html, /data-action="administrative-status-back"/u);
  assert.match(html, /data-action="administrative-status-next"/u);
  assert.match(html, /name="seniorPositionStartDate"[^>]*type="date"/u);
  const seniorHtml = administrativeStatus(stateFor("careerCurrentSituation", { careerAdministrativeStep: 5 }));
  assert.match(seniorHtml, /name="seniorFunctionIndex"[^>]*type="number"/u);
  const statusHtml = administrativeStatus(stateFor("careerCurrentSituation", { careerAdministrativeStep: 2 }));
  assert.match(statusHtml, /name="employmentRelationship"[^>]*required/u);
  assert.match(statusHtml, /<option value="[^"]+"/u);
});

test("administrative status review escapes draft values and keeps edit and close actions", () => {
  const codeName = administrativeStatusForms.careerCurrentSituation.fields.find(field => field.sourceCell === "B2").name;
  const calculatedField = administrativeStatusForms.careerCurrentSituation.fields.find(field => field.calculated);
  const html = administrativeStatus(stateFor("careerCurrentSituation", {
    lang: "en", careerAdministrativePhase: "review",
    careerAdministrativeDraft: { firstName: "<script>", [codeName]: "DEMO-19901", [calculatedField.name]: "1" },
    careerCalculationErrors: { [calculatedField.name]: "SOURCE_NOT_FOUND" }
  }));
  assert.match(html, /&lt;script&gt;/u);
  assert.match(html, /DEMO-19901/u, "A calculated readonly value takes precedence over its pending label");
  assert.match(html, /Calculation unavailable/u, "Review explains when a workbook lookup has a fallback value");
  assert.match(html, /data-action="administrative-status-edit"/u);
  assert.match(html, /data-step="1"/u);
  assert.match(html, /data-step="5"/u);
  assert.match(html, /stepper--career-5/u);
  assert.match(html, /data-action="administrative-status-close"/u);
  assert.doesNotMatch(html, /type="submit"|data-action="administrative-status-save"/u);
});

test("administrative status preview is limited to signed-in HR with employees.manage", () => {
  for (const overrides of [
    { signedIn: false }, { role: "employee" }, { page: "careers" }, { user: { permissions: [] } },
    { careerSectionMode: "list" }, { careerSectionMode: "dossier" }
  ]) {
    const html = administrativeStatus(stateFor("careerInitialSituation", {
      ...overrides, careerAdministrativeDraft: { B4: "private-value" }
    }));
    assert.doesNotMatch(html, /private-value|id="administrative-status-form"/u);
    assert.match(html, /role="alert"/u);
  }
});

test("administrative status metadata and preview contain no example employee values or write actions", () => {
  const serialized = JSON.stringify(administrativeStatusForms);
  assert.doesNotMatch(serialized, /Samira|Benali|EMP-00128|DraftOnlyName|PrivateDraft/u);
  assert.doesNotMatch(administrativeStatus(stateFor("careerInitialSituation")), /fetch\(|\/api\/|data-action="administrative-status-delete"/u);
});

test("administrative progress uses standard navigation for the configured five-step form", () => {
  const html = administrativeStatus(stateFor("careerCurrentSituation", {
    lang: "en", careerAdministrativeStep: 3
  }));
  assert.match(html, /class="stepper stepper--career stepper--career-5"/u);
  assert.match(html, /data-action="administrative-status-back"/u);
  assert.match(html, /data-action="administrative-status-next"/u);
  assert.doesNotMatch(html, /inspection|career-inspect|career-toggle-inspection/iu);
  const review = administrativeStatus(stateFor("careerCurrentSituation", {
    lang: "en", careerAdministrativePhase: "review"
  }));
  assert.match(review, /class="civil-status-group civil-status-group--review"/u);
  assert.doesNotMatch(review, /type="submit"/u);
});
