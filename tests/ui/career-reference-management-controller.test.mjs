import assert from "node:assert/strict";
import test from "node:test";
import { createCareerReferenceManagement, careerReferenceDialog, careerReferencesPage } from "../../src/features/admin/career-reference-management.js";
import { workbookCareerReferences } from "../../src/features/hr/career-workbook-logic.js";
import { algeriaToday } from "../../src/shared/career-dates.js";

const authorized = (overrides = {}) => ({
  signedIn: true, role: "admin", presentationMode: false, page: "careerReferences",
  authEpoch: 1, csrfToken: "csrf-test-token", lang: "en", user: { permissions: ["career_references.manage"] },
  ...overrides
});
const response = (status, body) => ({ status, ok: status >= 200 && status < 300,
  headers: { get: () => "application/json" }, json: async () => body });
const snapshot = (data = structuredClone(workbookCareerReferences), version = 4) => ({
  id: version, version, source: "supplied-workbook", status: "PROVISIONAL", effectiveFrom: "2026-01-01", data
});
const metadataForm = (values = {}) => ({ elements: Object.entries({
  careerReferenceSource: "hr-correction", careerReferenceReason: "Verified against signed directive",
  careerReferenceEffectiveFrom: algeriaToday(), ...values
}).map(([name, value]) => ({ name, value })) });
const installFetch = handler => {
  const previous = globalThis.fetch;
  globalThis.fetch = handler;
  return () => { globalThis.fetch = previous; };
};

test("reference management loads a clone and edits only fixed-schema fields", async () => {
  const original = structuredClone(workbookCareerReferences);
  const state = authorized();
  const restore = installFetch(async () => response(200, { active: snapshot(original), versions: [{ id: 4, version: 4, active: true }] }));
  try {
    const controller = createCareerReferenceManagement({ state, draw() {} });
    await controller.open();
    assert.notEqual(state.careerReferenceDraft, original);
    assert.deepEqual(state.careerReferenceDraft, original);
    controller.updateField("gradeIndexTable", 0, "minimumIndex", "410");
    assert.equal(state.careerReferenceDraft.gradeIndexTable[0].minimumIndex, 410);
    assert.equal(original.gradeIndexTable[0].minimumIndex, 400);
    controller.updateField("gradeIndexTable", 0, "notAField", "forged");
    controller.updateField("constructor", 0, "minimumIndex", "1");
    assert.equal(state.careerReferenceDraft.gradeIndexTable[0].notAField, undefined);
    assert.doesNotMatch(careerReferenceDialog(state), /forged/u);
    controller.selectTable("rankCategoryTable");
    controller.updateField("rankCategoryTable", 0, "rank", "<img src=x>");
    const escaped = careerReferenceDialog(state);
    assert.match(escaped, /&lt;img src=x&gt;/u);
    assert.doesNotMatch(escaped, /<img src=x>/u);
    assert.doesNotMatch(escaped, /career-reference-versions|Recorded versions/u);
  } finally { restore(); }
});

test("table and row redraws preserve metadata entered through the controller", async () => {
  const state = authorized();
  const restore = installFetch(async () => response(200, { active: snapshot(), versions: [{ version: 4 }] }));
  try {
    const controller = createCareerReferenceManagement({ state, draw() {} });
    await controller.open();
    assert.equal(controller.updateMetadata("careerReferenceReason", "Signed directive reviewed"), true);
    assert.equal(controller.updateMetadata("careerReferenceEffectiveFrom", "2026-02-01"), true);
    assert.equal(controller.updateMetadata("careerReferenceSource", "official-document"), true);
    assert.equal(controller.updateMetadata("other", "value"), false);
    controller.selectTable("rankCategoryTable");
    controller.selectRow(2);
    const html = careerReferenceDialog(state);
    assert.match(html, /value="2026-02-01"/u);
    assert.match(html, /Signed directive reviewed/u);
    assert.match(html, /value="official-document" selected/u);
    assert.doesNotMatch(html, /Recorded versions|career-reference-versions/u);
  } finally { restore(); }
});

test("review validates publication metadata and confirm posts one immutable version with CSRF", async () => {
  const state = authorized();
  const requests = [];
  const restore = installFetch(async (url, options = {}) => {
    requests.push({ url, options });
    if (!options.method) return response(200, { active: snapshot(), versions: [] });
    return response(201, { snapshot: snapshot(structuredClone(workbookCareerReferences), 5) });
  });
  try {
    const controller = createCareerReferenceManagement({ state, draw() {} });
    await controller.open();
    assert.equal(controller.review(metadataForm({ careerReferenceReason: "bad" })), false);
    assert.equal(state.careerReferenceError, "reasonRequired");
    assert.equal(controller.review(metadataForm({ careerReferenceEffectiveFrom: "2999-01-01" })), false);
    assert.equal(state.careerReferenceError, "metadataInvalid");
    controller.updateField("seniorPositionAllowanceTable", 0, "allowance", "125");
    assert.equal(controller.review(metadataForm()), true);
    assert.equal(state.careerReferencePhase, "review");
    await controller.confirm();
    assert.equal(requests.length, 2);
    const call = requests[1];
    assert.equal(call.url, "/api/admin/career-references");
    assert.equal(call.options.headers["X-CSRF-Token"], "csrf-test-token");
    const body = JSON.parse(call.options.body);
    assert.deepEqual(Object.keys(body).sort(), ["data", "effectiveFrom", "expectedVersion", "reason", "source"].sort());
    assert.equal(body.expectedVersion, 4);
    assert.equal(body.source, "hr-correction");
    assert.equal(body.effectiveFrom, algeriaToday());
    assert.equal(body.data.seniorPositionAllowanceTable[0].allowance, 125);
    assert.equal(state.careerReferenceActive.version, 5);
  } finally { restore(); }
});

test("permission gates block HR, non-admin, missing permission, other page and presentation rendering", async () => {
  for (const overrides of [
    { role: "hr", user: { permissions: ["career_references.manage"] } },
    { role: "employee", user: { permissions: ["career_references.manage"] } },
    { user: { permissions: [] } }, { presentationMode: true },
    { page: "dashboard" }, { signedIn: false }
  ]) {
    const state = authorized(overrides);
    const restore = installFetch(async () => { throw new Error("unauthorized fetch"); });
    try {
      const controller = createCareerReferenceManagement({ state, draw() {} });
      await controller.open();
      assert.equal(careerReferenceDialog(state), "");
      assert.doesNotMatch(careerReferencesPage(state), /data-action="career-reference-open"/u);
      assert.equal(state.careerReferenceActive, undefined);
    } finally { restore(); }
  }
});

test("admin page provides the manager entry and presentation mode keeps it disabled", () => {
  assert.match(careerReferencesPage(authorized()), /data-action="career-reference-open"/u);
  assert.match(careerReferencesPage(authorized({ presentationMode: true })), /button[^>]*disabled/u);
  assert.match(careerReferencesPage(authorized({ presentationMode: true })), /disabled in presentation mode/u);
  assert.doesNotMatch(careerReferencesPage(authorized({ role: "hr" })), /data-action="career-reference-open"/u);
});

test("409 blocks repeat publication until an explicit reload", async () => {
  const state = authorized();
  let posts = 0;
  let gets = 0;
  const restore = installFetch(async (_url, options = {}) => {
    if (!options.method) { gets += 1; return response(200, { active: snapshot(undefined, gets + 3), versions: [] }); }
    posts += 1;
    return response(409, { error: "conflict" });
  });
  try {
    const controller = createCareerReferenceManagement({ state, draw() {} });
    await controller.open();
    controller.updateField("seniorPositionAllowanceTable", 0, "allowance", "126");
    assert.equal(controller.review(metadataForm()), true);
    await controller.confirm();
    assert.equal(state.careerReferenceConflict, true);
    await controller.confirm();
    assert.equal(posts, 1);
    assert.equal(await controller.reload(), true);
    assert.equal(gets, 2);
    assert.equal(state.careerReferenceConflict, false);
    assert.equal(state.careerReferenceVersion, 5);
  } finally { restore(); }
});

test("late load after navigating away is ignored and reset clears the draft", async () => {
  const state = authorized();
  let finishLoad;
  const restore = installFetch(() => new Promise(resolve => { finishLoad = resolve; }));
  try {
    const controller = createCareerReferenceManagement({ state, draw() {} });
    const pending = controller.open();
    state.page = "dashboard";
    state.authEpoch += 1;
    finishLoad(response(200, { active: snapshot(), versions: [] }));
    await pending;
    assert.equal(state.careerReferenceActive, null);
    assert.equal(careerReferenceDialog(state), "");
    controller.reset();
    assert.equal(state.careerReferenceDraft, null);
  } finally { restore(); }
});

test("busy publication prevents close and duplicate confirm", async () => {
  const state = authorized();
  let finishPost;
  let posts = 0;
  const restore = installFetch(async (_url, options = {}) => {
    if (!options.method) return response(200, { active: snapshot(), versions: [] });
    posts += 1;
    return new Promise(resolve => { finishPost = resolve; });
  });
  try {
    const controller = createCareerReferenceManagement({ state, draw() {} });
    await controller.open();
    controller.updateField("seniorPositionAllowanceTable", 0, "allowance", "126");
    controller.review(metadataForm());
    const pending = controller.confirm();
    await Promise.resolve();
    assert.equal(state.careerReferenceBusy, true);
    controller.close();
    await controller.confirm();
    assert.equal(state.careerReferenceOpen, true);
    assert.equal(posts, 1);
    finishPost(response(201, { snapshot: snapshot(undefined, 5) }));
    await pending;
  } finally { restore(); }
});
