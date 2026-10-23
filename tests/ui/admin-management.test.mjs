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
  controller.selectEmployee("7");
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
  controller.selectEmployee("7");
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

test("account wizard starts with searchable employee cards and rejects unlisted identities", async () => {
  const { state, controller } = setup(); await controller.openAccount();
  const html = adminManagementDialog(state);
  assert.match(html, /management-select-employee/u);
  assert.match(html, /Synthetic Person/u);
  assert.doesNotMatch(html, /name="password"|name="employeeId"/u);
  controller.selectEmployee("999");
  assert.equal(state.adminManagement.selected, null);
  assert.equal(state.adminManagement.accountStep, 1);
  controller.review(form({ username: "test", role: "admin", password: "Synthetic-password-1234", confirmPassword: "Synthetic-password-1234" }));
  assert.equal(state.adminManagement.confirm, false);
});

test("selected employee advances to credentials with editable suggested username and translated roles", async () => {
  const { state, controller } = setup(); await controller.openAccount(); controller.selectEmployee("7");
  assert.equal(state.adminManagement.accountStep, 2);
  assert.equal(state.adminManagement.draft.username, "agent.7");
  for (const lang of ["ar", "fr", "en"]) {
    state.lang = lang;
    const html = adminManagementDialog(state);
    assert.match(html, /Synthetic Person/u);
    assert.ok(html.includes(managementLabel(lang, "roleEmployeeDescription")));
    assert.ok(html.includes(managementLabel(lang, "generatePassword")));
    assert.match(html, /aria-current="step"/u);
  }
});

test("generated passwords stay private, restore into fields, survive review/back and clear on reset", async () => {
  const { state, controller, calls } = setup(); await controller.openAccount(); controller.selectEmployee("7");
  controller.generatePassword();
  const fields = form({ password: "", confirmPassword: "" });
  controller.restoreCredentials(fields);
  const secret = fields.elements.password.value;
  assert.match(secret, /^[A-Za-z0-9_-]{20}$/u);
  assert.equal(fields.elements.confirmPassword.value, secret);
  assert.ok(!JSON.stringify(state).includes(secret));
  assert.ok(!adminManagementDialog(state).includes(secret));
  controller.review(form({ username: "custom.login", role: "hr", password: secret, confirmPassword: secret }));
  assert.equal(state.adminManagement.confirm, true);
  controller.handle("management-back", {}, null);
  controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, secret);
  assert.equal(state.adminManagement.draft.username, "custom.login");
  controller.review(form({ username: "custom.login", role: "hr", password: secret, confirmPassword: secret }));
  await controller.save();
  assert.equal(JSON.parse(calls[1].options.body).password, secret);
  fields.elements.password.value = ""; controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, "");
});

test("account forms retain the 10-character minimum with concise labels and accept it through review", async () => {
  const { state, controller, calls } = setup(); await controller.openAccount(); controller.selectEmployee("7");
  for (const lang of ["ar", "fr", "en"]) {
    state.lang = lang;
    const html = adminManagementDialog(state);
    assert.match(html, /id="management-password"[^>]*minlength="10"[^>]*maxlength="128"/u);
    assert.ok(!managementLabel(lang, "password").includes("10"));
    assert.ok(!managementLabel(lang, "password").includes("16"));
  }
  const password = "a".repeat(10);
  controller.review(form({ username: "shorter.login", role: "employee", password, confirmPassword: password }));
  assert.equal(state.adminManagement.confirm, true);
  assert.ok(!adminManagementDialog(state).includes(password));
  await controller.save();
  assert.equal(JSON.parse(calls[1].options.body).password, password);
});

test("shared letterhead uploads require review, version checks and preserve selected files on conflicts", async () => {
  const content = { republicAr: "الجمهورية الجزائرية", republicLatin: "Republic of Algeria", ministryAr: "وزارة المحروقات", ministryLatin: "Ministry of Hydrocarbons" };
  const { state, controller, calls } = setup(async (url, options) => {
    calls.push({ url, options });
    return options ? { ok: false, status: 409 } : { ok: true, body: { letterhead: { version: 4, content } } };
  });
  assert.equal(controller.handle("edit-shared-letterhead", {}, null), true);
  await new Promise(resolve => setTimeout(resolve, 0));
  for (const lang of ["ar", "fr", "en"]) {
    state.lang = lang;
    assert.match(adminManagementDialog(state), /name="letterheadFile" type="file"/u);
    assert.ok(!adminManagementDialog(state).includes("undefined"));
  }
  const file = new File([new Uint8Array(100)], "new-letterhead.docx");
  const fields = form({ reason: "Approved shared correction" });
  fields.elements.letterheadFile = { files: [file] };
  controller.review(fields);
  assert.equal(state.adminManagement.confirm, true);
  assert.match(adminManagementDialog(state), /new-letterhead\.docx/u);
  await controller.save();
  assert.equal(calls[1].url, "/api/admin/document-letterhead");
  assert.equal(calls[1].options.headers["X-Letterhead-Version"], "4");
  assert.equal(calls[1].options.body, file);
  assert.equal(state.adminManagement.error, "conflict");
  assert.equal(state.adminManagement.uploadName, "new-letterhead.docx");
  controller.close(); assert.equal(state.adminManagement.discard, true);
});

test("only invalid password inputs are cleared and changing employee clears the credential draft", async () => {
  const { state, controller } = setup(); await controller.openAccount(); controller.selectEmployee("7");
  const secret = "Synthetic-password-123456";
  controller.review(form({ username: "?", role: "employee", password: secret, confirmPassword: secret }));
  const fields = form({ password: "", confirmPassword: "" }); controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, secret);
  assert.deepEqual(state.adminManagement.fields, ["username"]);
  controller.handle("management-change-employee", {}, null);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.adminManagement.accountStep, 1);
  state.adminManagement.employees.push({ ...person, id: 8, employeeNumber: "TEST-8" });
  controller.selectEmployee("8"); controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, "");
  assert.equal(fields.elements.confirmPassword.value, "");
  assert.equal(state.adminManagement.selected.id, 8);
});

test("account conflicts preserve credentials through review/back and discard needs explicit confirmation", async () => {
  const { state, controller } = setup(async (_url, options) => options ? { ok: false, status: 409, body: { error: "ACCOUNT_EXISTS" } } :
    { ok: true, body: { employees: [person], total: 1 } });
  await controller.openAccount(); controller.selectEmployee("7");
  const secret = "Synthetic-password-123456";
  controller.review(form({ username: "custom.login", role: "employee", password: secret, confirmPassword: secret }));
  await controller.save();
  assert.equal(state.adminManagement.error, "duplicate");
  controller.handle("management-back", {}, null);
  const fields = form({ password: "", confirmPassword: "" }); controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, secret);
  controller.close(); assert.equal(state.adminManagement.discard, true);
  controller.close(); assert.equal(state.adminManagement.discard, false);
  fields.elements.password.value = ""; controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, secret);
  controller.close(); controller.handle("management-discard", {}, null);
  fields.elements.password.value = ""; controller.restoreCredentials(fields);
  assert.equal(state.adminManagement.mode, "");
  assert.equal(fields.elements.password.value, "");
});

test("search and reselecting the same employee preserve the credential draft", async () => {
  const { state, controller } = setup(); await controller.openAccount(); controller.selectEmployee("7");
  const secret = "Synthetic-password-123456";
  controller.capture(form({ username: "chosen.login", role: "hr", password: secret, confirmPassword: secret }));
  controller.handle("management-change-employee", {}, null);
  await controller.loadEmployees(1, "Synthetic");
  controller.selectEmployee("7");
  const fields = form({ password: "", confirmPassword: "" }); controller.restoreCredentials(fields);
  assert.equal(fields.elements.password.value, secret);
  assert.equal(fields.elements.confirmPassword.value, secret);
  assert.equal(state.adminManagement.draft.username, "chosen.login");
  assert.equal(state.adminManagement.draft.role, "hr");
});
