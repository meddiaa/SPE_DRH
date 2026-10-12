import assert from "node:assert/strict";
import test from "node:test";
import { payroll } from "../../src/features/hr/views.js";

const baseState = () => ({ lang: "en", role: "hr", user: { permissions: ["payroll.view"] }, payrollPeriod: "2098-07",
  payrollPeriods: [{ id: "2098-07", year: 2098, month: 7, status: "VALIDATED" }], payrollSearch: "", payrollRecords: [],
  payrollSelectedRecordId: null, payrollDetail: null, payrollTotal: 0, payrollPage: 1, payrollPageSize: 25,
  payrollPeriodLoading: false, payrollRecordsLoading: false, payrollDetailLoading: false, payrollError: "", presentationMode: false });

test("normal payroll period and record list use DB summaries and keep money hidden", () => {
  const state = baseState();
  state.payrollRecords = [{ id: "71", employeeNumber: "EMP-71", name: "Saved employee", status: "PAID" }];
  const html = payroll(state);
  assert.match(html, /2098-07/u);
  assert.match(html, /Saved employee/u);
  assert.match(html, /EMP-71/u);
  assert.match(html, /data-record-id="71"/u);
  assert.doesNotMatch(html, /9007199254740/u);
  assert.doesNotMatch(html, /payrollDemoNotice/u);
});

test("record detail displays saved DECIMAL text and only payslip metadata", () => {
  const state = baseState();
  state.payrollSelectedRecordId = "71";
  state.payrollDetail = {
    id: "71", status: "PAID", period: { id: "2098-07" }, employee: { number: "EMP-71", name: "Saved employee" },
    amounts: { baseSalary: "9007199254740.11", totalAllowances: "1.05", totalDeductions: "0.02",
      grossSalary: "9007199254741.16", netSalary: "9007199254741.14" },
    elements: [{ name: "Persisted element", type: "ALLOWANCE", amount: "1.05" }],
    payslip: [{ reference: "PAY-71", generatedAt: "2098-08-02", version: 4 }]
  };
  const html = payroll(state);
  assert.match(html, /9,007,199,254,740\.11/u);
  assert.match(html, /PAY-71/u);
  assert.match(html, /Persisted element/u);
  assert.doesNotMatch(html, /file_path|private\/|data-action="download"/u);
});

test("presentation fixtures are isolated and non-HR roles are denied", () => {
  const demoState = { ...baseState(), presentationMode: true, payrollPeriod: "2026-08" };
  assert.match(payroll(demoState), /Sample employee 01/u);
  const forged = { ...baseState(), role: "admin" };
  assert.match(payroll(forged), /restricted to staff/u);
});
