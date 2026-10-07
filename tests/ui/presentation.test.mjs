import assert from "node:assert/strict";
import test from "node:test";
import { presentationRoles, presentationState } from "../../src/presentation/state.js";
import { render } from "../../src/views.js";

test("presentation opens each role on its home screen without login controls", () => {
  for (const role of presentationRoles) {
    const state = presentationState(role);
    const html = render(state);
    assert.equal(state.page, "dashboard");
    assert.equal(state.user.role, role);
    assert.match(html, /id="presentation-role"/u);
    assert.match(html, new RegExp(`<option value="${role}" selected>`, "u"));
    assert.doesNotMatch(html, /id="login-form"|data-action="sign-out"/u);
    assert.match(html, /Présentation locale/u);
  }
});

test("presentation identities are isolated and employee previews show only their records", () => {
  const employee = presentationState("employee", "ar");
  const admin = presentationState("admin");
  assert.equal(employee.lang, "ar");
  assert.ok(!employee.user.permissions.includes("accounts.review"));
  assert.ok(admin.user.permissions.includes("accounts.review"));
  assert.doesNotMatch(render(employee), /DEM-001041/u);
  employee.requests.length = 0;
  assert.ok(admin.requests.length > 0);
  assert.throws(() => presentationState("unknown"), /Unknown presentation role/u);
});
