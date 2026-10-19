import assert from "node:assert/strict";
import test from "node:test";
import { presentationRoles, presentationState } from "../../src/presentation/state.js";
import { render } from "../../src/views.js";
import { state as initialState } from "../../src/app/state.js";
import { t } from "../../src/shared/i18n.js";

test("Arabic is the initial language and choices are Arabic, French, English", () => {
  assert.equal(initialState.lang, "ar");
  const preview = presentationState();
  assert.equal(preview.lang, "ar");
  assert.equal(presentationState("hr", "invalid").lang, "ar");
  assert.deepEqual([...render(preview).matchAll(/data-lang="(ar|fr|en)"/gu)].map(match => match[1]), ["ar", "fr", "en"]);
});

test("presentation opens each role on its home screen without login controls", () => {
  for (const role of presentationRoles) {
    const state = presentationState(role);
    const html = render(state);
    assert.equal(state.page, "dashboard");
    assert.equal(state.user.role, role);
    assert.match(html, /id="presentation-role"/u);
    assert.match(html, new RegExp(`<option value="${role}" selected>`, "u"));
    assert.doesNotMatch(html, /id="login-form"|data-action="sign-out"/u);
    assert.doesNotMatch(html, /Maquette de démonstration|Demo sketch|نموذج توضيحي|Présentation locale|Local presentation|عرض محلي/u);
  }
});

test("presentation identities are isolated and employee previews show only their records", () => {
  const employee = presentationState("employee", "ar");
  const admin = presentationState("admin");
  assert.equal(employee.lang, "ar");
  assert.ok(!employee.user.permissions.includes("users.view"));
  assert.ok(admin.user.permissions.includes("users.view"));
  assert.equal(admin.registrationRequests, undefined);
  assert.doesNotMatch(render(admin), /create-account|accountRequests|approve-account|reject-account/u);
  assert.doesNotMatch(render(employee), /DEM-001041/u);
  employee.requests.length = 0;
  assert.ok(admin.requests.length > 0);
  assert.throws(() => presentationState("unknown"), /Unknown presentation role/u);
});

test("presentation history uses the existing read-only activity view and HR documents fall back to the dashboard", () => {
  const hr = presentationState("hr");
  hr.page = "documents";
  const html = render(hr);
  assert.ok(html.includes(t("ar", "dashboard")));
  assert.doesNotMatch(html, /sampleModuleText|Illustrative screen|Écran illustratif|presentation-banner/u);
  const admin = presentationState("admin");
  admin.page = "history";
  const history = render(admin);
  assert.ok(history.includes(t("ar", "activityNoResults")));
  assert.doesNotMatch(history, /activity-search-form|presentation-banner/u);
});
