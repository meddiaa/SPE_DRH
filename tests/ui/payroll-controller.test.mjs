import assert from "node:assert/strict";
import test from "node:test";
import { createPayrollController } from "../../src/features/hr/payroll-controller.js";

function makeState() {
  return { signedIn: true, role: "hr", page: "payroll", authEpoch: 1, presentationMode: false,
    user: { permissions: ["payroll.view"] }, payrollSearch: "", payrollPeriod: "", payrollSelectedRecordId: null };
}

test("payroll controller loads saved periods and identities, then opens detail on demand", async t => {
  const state = makeState();
  const calls = [];
  globalThis.fetch = async path => {
    calls.push(path);
    if (path === "/api/hr/payroll/periods") return Response.json({ periods: [{ id: "2098-07", year: 2098, month: 7, status: "VALIDATED" }] });
    if (path.includes("/records?") && path.includes("periods/")) return Response.json({ records: [
      { id: "9007199254740993", employeeNumber: "EMP-01", name: "Saved employee", status: "PAID" }
    ], page: 1, pageSize: 25, total: 1 });
    if (path === "/api/hr/payroll/records/9007199254740993") return Response.json({ record: { id: "9007199254740993", amounts: { netSalary: "1.01" } } });
    throw new Error(`Unexpected payroll fetch ${path}`);
  };
  t.after(() => { delete globalThis.fetch; });
  const controller = createPayrollController({ state, draw() {} });
  await controller.loadPeriods();
  assert.equal(state.payrollPeriod, "2098-07");
  assert.equal(state.payrollRecords[0].id, "9007199254740993");
  assert.ok(!JSON.stringify(state.payrollRecords).includes("netSalary"), "amounts are only fetched after opening a record");
  await controller.openRecord("9007199254740993");
  assert.equal(state.payrollDetail.amounts.netSalary, "1.01");
  assert.deepEqual(calls, ["/api/hr/payroll/periods", "/api/hr/payroll/periods/2098-07/records?q=&page=1",
    "/api/hr/payroll/records/9007199254740993"]);
  controller.backToList();
  assert.equal(state.payrollDetail, null);
});

test("payroll controller ignores pending period responses after clear or auth change", async t => {
  const state = makeState();
  let resolveFetch;
  globalThis.fetch = () => new Promise(resolve => { resolveFetch = resolve; });
  t.after(() => { delete globalThis.fetch; });
  const controller = createPayrollController({ state, draw() {} });
  const pending = controller.loadPeriods();
  await new Promise(setImmediate);
  controller.clear();
  state.authEpoch += 1;
  resolveFetch(Response.json({ periods: [{ id: "2098-07", year: 2098, month: 7, status: "OPEN" }] }));
  await pending;
  assert.deepEqual(state.payrollPeriods, []);
  assert.equal(state.payrollPeriodLoading, false);
});

test("new payroll list requests immediately clear prior rows and invalidate pending details", async t => {
  const state = makeState();
  state.payrollPeriod = "2098-07";
  state.payrollRecords = [{ id: "81", employeeNumber: "EMP-81", name: "Old row", status: "PAID" }];
  let resolveDetail;
  let resolveRecords;
  globalThis.fetch = path => path.endsWith("/81")
    ? new Promise(resolve => { resolveDetail = resolve; })
    : new Promise(resolve => { resolveRecords = resolve; });
  t.after(() => { delete globalThis.fetch; });
  const controller = createPayrollController({ state, draw() {} });
  const detailPending = controller.openRecord("81");
  await new Promise(setImmediate);
  state.payrollSearch = "New query";
  const recordsPending = controller.loadRecords(1);
  assert.deepEqual(state.payrollRecords, []);
  assert.equal(state.payrollTotal, 0);
  assert.equal(state.payrollDetail, null);
  assert.equal(state.payrollSelectedRecordId, null);
  resolveDetail(Response.json({ record: { id: "81", amounts: { netSalary: "999.00" } } }));
  await detailPending;
  assert.equal(state.payrollDetail, null, "stale detail response cannot restore cached sensitive values");
  resolveRecords(Response.json({ records: [], page: 1, pageSize: 25, total: 0 }));
  await recordsPending;
  assert.deepEqual(state.payrollRecords, []);
});

test("presentation mode does not call payroll endpoints", async t => {
  const state = { ...makeState(), presentationMode: true };
  globalThis.fetch = async () => { throw new Error("presentation must stay fixture-only"); };
  t.after(() => { delete globalThis.fetch; });
  const controller = createPayrollController({ state, draw() {} });
  await controller.loadPeriods();
  assert.deepEqual(state.payrollPeriods, undefined);
});
