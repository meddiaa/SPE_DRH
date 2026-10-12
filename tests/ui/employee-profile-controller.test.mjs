import assert from "node:assert/strict";
import test from "node:test";
import { createEmployeeProfileController } from "../../src/features/employee/profile-controller.js";

const employeeState = overrides => ({ signedIn: true, role: "employee", page: "profile", presentationMode: false,
  authEpoch: 3, employeeProfile: null, employeeProfileLoading: false, employeeProfileError: "", ...overrides });

test("employee profile controller loads the signed-in employee's persisted identity", async () => {
  const state = employeeState();
  const draws = [];
  let requestCount = 0;
  const controller = createEmployeeProfileController({ state, draw: () => draws.push(true),
    request: async path => { requestCount++; assert.equal(path, "/api/employee/profile");
      return { ok: true, body: { profile: { name: "Nadia Example", number: "EMP-0017", direction: "Operations" } } }; } });
  await controller.load();
  assert.equal(requestCount, 1);
  assert.deepEqual(state.employeeProfile, { name: "Nadia Example", number: "EMP-0017", direction: "Operations" });
  assert.equal(state.employeeProfileLoading, false);
  assert.equal(draws.length, 2);
});

test("employee profile controller does not request data outside a normal employee session", async () => {
  for (const overrides of [{ role: "hr" }, { signedIn: false }, { presentationMode: true }]) {
    const state = employeeState(overrides);
    let requestCount = 0;
    const controller = createEmployeeProfileController({ state, draw() {}, request: async () => { requestCount++; } });
    await controller.load();
    assert.equal(requestCount, 0);
  }
});

test("employee profile controller ignores responses after auth or role changes and reset clears personal data", async () => {
  for (const changeState of [state => { state.authEpoch += 1; }, state => { state.role = "hr"; }]) {
    const state = employeeState();
    let resolveRequest;
    const controller = createEmployeeProfileController({ state, draw() {}, request: () => new Promise(resolve => { resolveRequest = resolve; }) });
    const loading = controller.load();
    changeState(state);
    resolveRequest({ ok: true, body: { profile: { name: "Nadia Example", number: "EMP-0017", direction: "Operations" } } });
    await loading;
    assert.equal(state.employeeProfile, null);
  }
  const state = employeeState();
  const controller = createEmployeeProfileController({ state, draw() {}, request: async () => ({ ok: false }) });
  state.employeeProfile = { name: "Nadia Example", number: "EMP-0017", direction: "Operations" };
  state.employeeProfileLoading = true;
  state.employeeProfileError = "profileUnavailable";
  controller.reset();
  assert.equal(state.employeeProfile, null);
  assert.equal(state.employeeProfileLoading, false);
  assert.equal(state.employeeProfileError, "");
});
