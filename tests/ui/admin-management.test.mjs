import assert from "node:assert/strict";
import test from "node:test";
import { createAdminManagement } from "../../src/features/admin/management-controller.js";
import { adminManagementDialog, templateEditorFields } from "../../src/features/admin/management-views.js";
import { managementLabel } from "../../src/features/admin/management-labels.js";

const person = { id: 7, civilVersion: 3, displayName: "Synthetic Person", employeeNumber: "TEST-7" };
const form = values => ({ elements: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }])) });
function setup(request) {
  const state = { signedIn: true, role: "admin", lang: "en", authEpoch: 1, csrfToken: "csrf",
    user: { permissions: ["users.manage", "catalog.manage"] } };
  const calls = [];
  const controller = createAdminManagement({ state, draw() {}, reloadUsers: async () => calls.push("users"),
    reloadCatalog: async () => calls.push("catalog"), request: request || (async (url, options) => {
      calls.push({ url, options }); return { ok: true, body: { employees: [person], total: 1 } };
    }) });
  return { state, controller, calls };
}
test("account creation requires review, binds the selected civil version and keeps passwords out of rendered confirmation", async () => {
  const { state, controller, calls } = setup();
  await controller.openAccount(); await controller.save(); assert.equal(calls.length, 1);
  const password = "Synthetic-secret-123456";
  controller.review(form({ username: "User@Test.Example", role: "hr", employeeId: "7", password, confirmPassword: password }));
  assert.equal(state.adminManagement.confirm, true);
  const html = adminManagementDialog(state);
  assert.match(html, /Synthetic Person/u); assert.match(html, /TEST-7/u); assert.doesNotMatch(html, /Synthetic-secret|type="password"/u);
  await controller.save();
  const payload = JSON.parse(calls[1].options.body);
  assert.equal(payload.employeeId, 7); assert.equal(payload.expectedCivilVersion, 3); assert.equal(payload.username, "user@test.example");
  assert.equal(calls[1].options.headers["X-CSRF-Token"], "csrf");
  assert.equal(state.adminManagement.mode, ""); assert.deepEqual(state.adminManagement.draft, {});
});
test("invalid account fields and mismatch prevent writes without wiping identity", async () => {
  const { state, controller, calls } = setup(); await controller.openAccount();
  controller.review(form({ username: "employee@test.example", role: "employee", employeeId: "7", password: "short", confirmPassword: "different" }));
  assert.equal(state.adminManagement.confirm, false);
  assert.deepEqual(state.adminManagement.fields, ["password", "confirmPassword"]);
  assert.equal(state.adminManagement.selected.id, 7); assert.equal(calls.length, 1);
  assert.match(adminManagementDialog(state), /id="management-password"[^>]*aria-invalid="true"/u);
});
test("template edits use version checks and preserve drafts on conflict", async () => {
  const { state, controller } = setup(async (_url, options) => options ? { ok: false, status: 409, body: { error: "TEMPLATE_CHANGED" } } :
    { ok: true, body: { template: { version: 4, language: "fr", title: "Attestation", body: "{{employeeName}}" } } });
  await controller.openTemplate("sample");
  controller.review(form({ templateLanguage: "fr", templateTitle: "Titre corrigé", templateBody: "Texte {{employeeName}}", reason: "Correction autorisée" }));
  assert.equal(state.adminManagement.confirm, true); await controller.save();
  assert.equal(state.adminManagement.error, "conflict"); assert.equal(state.adminManagement.version, 4);
  assert.equal(state.adminManagement.draft.title, "Titre corrigé");
  controller.close(); assert.equal(state.adminManagement.discard, true);
  controller.close(); assert.equal(state.adminManagement.discard, false); assert.equal(state.adminManagement.mode, "template");
});
test("reset and loss of admin access invalidate asynchronous responses and hide private dialogs", async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const { state, controller } = setup(() => pending);
  const load = controller.openAccount(); controller.reset(); state.authEpoch++;
  resolve({ ok: true, body: { employees: [person], total: 1 } }); await load;
  assert.deepEqual(state.adminManagement.employees, []); assert.equal(adminManagementDialog(state), "");
  state.role = "employee"; await controller.openAccount(); assert.equal(state.adminManagement.mode, "");
});
test("template editor escapes text and has translated field labels and direction", () => {
  for (const lang of ["fr", "en", "ar"]) {
    const html = templateEditorFields({ lang }, { language: lang, title: "<script>", body: "<img src=x>" });
    assert.doesNotMatch(html, /<script>|<img src=x>/u);
    assert.ok(html.includes(managementLabel(lang, "templateBody")));
    assert.match(html, new RegExp(`dir="${lang === "ar" ? "rtl" : "ltr"}"`, "u"));
  }
});
