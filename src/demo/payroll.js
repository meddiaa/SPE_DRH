const textIn = (fr, en, ar) => ({ fr, en, ar });

export const demoPayrollPeriods = [
  { id: "2026-08", label: textIn("Août 2026", "August 2026", "أوت 2026"), status: "PROCESSING" },
  { id: "2026-07", label: textIn("Juillet 2026", "July 2026", "جويلية 2026"), status: "CLOSED" }
];
export const DEFAULT_PAYROLL_PERIOD = "2026-08";
export const normalizePayrollPeriod = periodId => demoPayrollPeriods.some(period => period.id === periodId) ? periodId : DEFAULT_PAYROLL_PERIOD;

export const demoPayrollRecords = [
  {
    id: "payroll-2026-08-01", period: "2026-08", name: textIn("Agent exemple 01", "Sample employee 01", "موظف افتراضي 01"),
    number: "EMP-DEMO-001", status: "PAID", baseSalary: 72500, totalAllowances: 10500, totalDeductions: 4500,
    grossSalary: 83000, netSalary: 78500,
    elements: [
      { type: "ALLOWANCE", amount: 8000, name: textIn("Indemnité illustrative", "Illustrative allowance", "منحة توضيحية") },
      { type: "BONUS", amount: 2500, name: textIn("Prime illustrative", "Illustrative bonus", "علاوة توضيحية") },
      { type: "DEDUCTION", amount: 4500, name: textIn("Retenue illustrative", "Illustrative deduction", "اقتطاع توضيحي") }
    ],
    payslip: { reference: "PAY-DEMO-2026-08-01", generatedAt: "2026-09-02", version: 1 }
  },
  {
    id: "payroll-2026-08-02", period: "2026-08", name: textIn("Agent exemple 02", "Sample employee 02", "موظف افتراضي 02"),
    number: "EMP-DEMO-002", status: "VALIDATED", baseSalary: 64500, totalAllowances: 8000, totalDeductions: 5500,
    grossSalary: 72500, netSalary: 67000,
    elements: [
      { type: "ALLOWANCE", amount: 5500, name: textIn("Indemnité illustrative", "Illustrative allowance", "منحة توضيحية") },
      { type: "BONUS", amount: 2500, name: textIn("Prime illustrative", "Illustrative bonus", "علاوة توضيحية") },
      { type: "DEDUCTION", amount: 5500, name: textIn("Retenue illustrative", "Illustrative deduction", "اقتطاع توضيحي") }
    ],
  },
  {
    id: "payroll-2026-07-01", period: "2026-07", name: textIn("Agent exemple 01", "Sample employee 01", "موظف افتراضي 01"),
    number: "EMP-DEMO-001", status: "PAID", baseSalary: 72500, totalAllowances: 9500, totalDeductions: 5000,
    grossSalary: 82000, netSalary: 77000,
    elements: [
      { type: "ALLOWANCE", amount: 7000, name: textIn("Indemnité illustrative", "Illustrative allowance", "منحة توضيحية") },
      { type: "BONUS", amount: 2500, name: textIn("Prime illustrative", "Illustrative bonus", "علاوة توضيحية") },
      { type: "DEDUCTION", amount: 5000, name: textIn("Retenue illustrative", "Illustrative deduction", "اقتطاع توضيحي") }
    ],
    payslip: { reference: "PAY-DEMO-2026-07-01", generatedAt: "2026-08-03", version: 1 }
  },
  {
    id: "payroll-2026-07-02", period: "2026-07", name: textIn("Agent exemple 02", "Sample employee 02", "موظف افتراضي 02"),
    number: "EMP-DEMO-002", status: "PAID", baseSalary: 64500, totalAllowances: 8000, totalDeductions: 5500,
    grossSalary: 72500, netSalary: 67000,
    elements: [
      { type: "ALLOWANCE", amount: 5500, name: textIn("Indemnité illustrative", "Illustrative allowance", "منحة توضيحية") },
      { type: "BONUS", amount: 2500, name: textIn("Prime illustrative", "Illustrative bonus", "علاوة توضيحية") },
      { type: "DEDUCTION", amount: 5500, name: textIn("Retenue illustrative", "Illustrative deduction", "اقتطاع توضيحي") }
    ],
    payslip: { reference: "PAY-DEMO-2026-07-02", generatedAt: "2026-08-03", version: 1 }
  }
];
