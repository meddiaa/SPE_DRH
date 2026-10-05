import { t, matchesSearch } from "../../shared/i18n.js";
import { requestRef } from "../../demo/data.js";
import { h, personFor, pageHeading, card, stat, documentRequestList, detailGrid, button, format, documentRequestFeedback } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";

const textIn = (fr, en, ar) => ({ fr, en, ar });

const payrollPeriods = [
  { id: "2026-08", label: textIn("Août 2026", "August 2026", "أوت 2026"), status: "PROCESSING" },
  { id: "2026-07", label: textIn("Juillet 2026", "July 2026", "جويلية 2026"), status: "CLOSED" }
];
const DEFAULT_PAYROLL_PERIOD = "2026-08";
export const normalizePayrollPeriod = periodId => payrollPeriods.some(period => period.id === periodId) ? periodId : DEFAULT_PAYROLL_PERIOD;

const payrollRecords = [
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

const payrollText = (s, value) => value?.[s.lang] || value?.fr || "";
const payrollCurrency = (s, amount) => new Intl.NumberFormat({ fr: "fr-DZ", en: "en-DZ", ar: "ar-DZ" }[s.lang], {
  style: "currency", currency: "DZD", minimumFractionDigits: 2, maximumFractionDigits: 2
}).format(amount);
const payrollStatusTone = status => ({
  OPEN: "pending", PROCESSING: "in_progress", VALIDATED: "approved", CLOSED: "closed",
  DRAFT: "draft", CALCULATED: "pending", PAID: "paid"
}[status] || "cancelled");
const payrollStatus = (s, status) => `<span class="status-pill status--${payrollStatusTone(status)}">${t(s.lang, `payrollStatus_${status}`)}</span>`;

export function payrollResults(s) {
  const periodId = normalizePayrollPeriod(s.payrollPeriod);
  const matches = payrollRecords.filter(record => record.period === periodId && matchesSearch(
    s.payrollSearch, payrollText(s, record.name), record.number, t(s.lang, `payrollStatus_${record.status}`)
  ));
  if (!matches.length) return `<div class="empty-state" role="status">${t(s.lang, "payrollNoMatchingRecords")}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${["payrollEmployee", "employeeNumber", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${matches.map(record => {
    const openLabel = t(s.lang, "payrollOpenFor").replace("{name}", payrollText(s, record.name));
    return `<tr>
      <td data-label="${h(t(s.lang, "payrollEmployee"))}"><strong>${h(payrollText(s, record.name))}</strong></td>
      <td data-label="${h(t(s.lang, "employeeNumber"))}"><bdi dir="ltr">${h(record.number)}</bdi></td>
      <td data-label="${h(t(s.lang, "status"))}">${payrollStatus(s, record.status)}</td>
      <td class="table-actions" data-label="${h(t(s.lang, "action"))}"><button type="button" class="text-button" data-action="payroll-open" data-record-id="${h(record.id)}" aria-label="${h(openLabel)}">${t(s.lang, "payrollOpen")}</button></td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
}

function payrollElements(s, record) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">${t(s.lang, "payrollElementName")}</th><th scope="col">${t(s.lang, "payrollElementType")}</th><th scope="col">${t(s.lang, "payrollElementAmount")}</th></tr></thead><tbody>${record.elements.map(element => `<tr>
    <td data-label="${h(t(s.lang, "payrollElementName"))}">${h(payrollText(s, element.name))}</td>
    <td data-label="${h(t(s.lang, "payrollElementType"))}">${t(s.lang, `payrollElement_${element.type}`)}</td>
    <td data-label="${h(t(s.lang, "payrollElementAmount"))}">${payrollCurrency(s, element.amount)}</td>
  </tr>`).join("")}</tbody></table></div>`;
}

function payrollRecordDetail(s, record, period) {
  const back = button(t(s.lang, "payrollBack"), "payroll-back", "secondary");
  const identity = card(`<div class="notice" role="status">${t(s.lang, "payrollDemoNotice")}</div><div class="payroll-record-heading"><div><h2>${h(payrollText(s, record.name))}</h2><p><bdi dir="ltr">${h(record.number)}</bdi> · ${h(payrollText(s, period.label))}</p></div>${payrollStatus(s, record.status)}</div>${detailGrid([
    [t(s.lang, "payrollBase"), payrollCurrency(s, record.baseSalary)],
    [t(s.lang, "payrollComplements"), payrollCurrency(s, record.totalAllowances)],
    [t(s.lang, "payrollDeductions"), payrollCurrency(s, record.totalDeductions)],
    [t(s.lang, "payrollGross"), payrollCurrency(s, record.grossSalary)],
    [t(s.lang, "payrollNet"), payrollCurrency(s, record.netSalary)]
  ])}`);
  const elements = card(`<h2 class="section-title">${t(s.lang, "payrollElements")}</h2>${payrollElements(s, record)}<p class="help-text">${t(s.lang, "payrollArithmeticNote")}</p>`);
  const payslip = record.payslip ? card(`<h2 class="section-title">${t(s.lang, "payrollPayslip")}</h2>${detailGrid([
    [t(s.lang, "payrollPayslipReference"), `<bdi dir="ltr">${h(record.payslip.reference)}</bdi>`],
    [t(s.lang, "payrollPayslipGenerated"), `<time datetime="${h(record.payslip.generatedAt)}">${format(s, record.payslip.generatedAt)}</time>`],
    [t(s.lang, "payrollPayslipVersion"), String(record.payslip.version)]
  ])}<p class="help-text">${t(s.lang, "payrollFileUnavailable")}</p><div class="button-row"><button type="button" class="button button--secondary" disabled aria-describedby="payroll-file-note">${t(s.lang, "payrollPreviewUnavailable")}</button><button type="button" class="button button--secondary" disabled aria-describedby="payroll-file-note">${t(s.lang, "payrollDownloadUnavailable")}</button></div><p id="payroll-file-note" class="screen-reader-only">${t(s.lang, "payrollFileUnavailable")}</p>`)
    : card(`<h2 class="section-title">${t(s.lang, "payrollPayslip")}</h2><div class="empty-state" role="status">${t(s.lang, "payrollNoPayslip")}</div>`);
  return pageHeading(t(s.lang, "payrollPreview"), t(s.lang, "payrollRecordIntro"), back) +
    `<div class="layout-stack">${identity}${elements}${payslip}</div>`;
}

export function payroll(s) {
  if (!hasPermission(s, "payroll.view")) return pageHeading(t(s.lang, "payroll")) + card(`<p class="notice" role="alert">${t(s.lang, "payrollAccessDenied")}</p>`);
  const periodId = normalizePayrollPeriod(s.payrollPeriod);
  const period = payrollPeriods.find(item => item.id === periodId);
  const selectedRecord = payrollRecords.find(record => record.id === s.payrollSelectedRecordId && record.period === period.id);
  if (selectedRecord) return payrollRecordDetail(s, selectedRecord, period);
  return pageHeading(t(s.lang, "payroll"), t(s.lang, "payrollIntro")) +
    `<div class="layout-stack">
      ${card(`<div class="notice" role="status">${t(s.lang, "payrollDemoNotice")}</div><div class="payroll-period-controls"><div class="field"><label for="payroll-period">${t(s.lang, "payrollPeriod")}</label><select id="payroll-period" class="filter-input">${payrollPeriods.map(item => `<option value="${h(item.id)}" ${period.id === item.id ? "selected" : ""}>${h(payrollText(s, item.label))}</option>`).join("")}</select></div><div class="payroll-period-status"><span>${t(s.lang, "payrollPeriodStatus")}</span>${payrollStatus(s, period.status)}</div></div>`)}
      ${card(`<h2 class="section-title">${t(s.lang, "payrollEmployees")}</h2><div class="filters"><div class="field field--search"><label for="payroll-search">${t(s.lang, "payrollSearch")}</label><input class="filter-input" id="payroll-search" type="search" value="${h(s.payrollSearch)}" placeholder="${h(t(s.lang, "payrollSearchHint"))}"></div></div><div id="payroll-results" aria-live="polite">${payrollResults(s)}</div>`)}
    </div>`;
}

export function hrDashboard(s) {
  const count = (...statuses) => s.documentRequestsLoading || s.documentRequestsError ? "—" : s.requests.filter(r => statuses.includes(r.status)).length;
  if (!hasPermission(s, "requests.view")) return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro"));
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro")) +
    `<div class="stat-grid">${stat(count("submitted"), t(s.lang, "newCount"), "institutional", "queue-submitted")}${stat(count("in_progress"), t(s.lang, "inProgressCount"), "blue", "queue-in_progress")}${stat(count("approved"), t(s.lang, "toIssue"), "green", "queue-approved")}${stat(count("issued", "rejected"), t(s.lang, "completed"), "neutral", "requests")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "queue")}</h2><button class="card-link" data-action="requests">${t(s.lang, "viewAll")}</button></div>${documentRequestFeedback(s) || documentRequestList(s, s.requests.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).sort((a, b) => b.id - a.id), false)}`, "card--list");
}

export function queue(s) {
  const term = s.search.trim().toLocaleLowerCase();
  const matches = s.requests.filter(r => (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${personFor(s, r).name}`.toLocaleLowerCase().includes(term)))
    .sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "requests"), t(s.lang, "requestQueueIntro")) +
    card(`<div class="filters"><div class="field field--search"><label for="queue-search">${t(s.lang, "search")}</label><input class="filter-input" id="queue-search" type="search" value="${h(s.search)}" placeholder="${t(s.lang, "searchHint")}"></div><div class="field"><label for="queue-status">${t(s.lang, "status")}</label><select id="queue-status" class="filter-input">${["all", "submitted", "in_progress", "approved", "rejected", "issued"].map(k => `<option value="${k}" ${s.filter === k ? "selected" : ""}>${t(s.lang, k === "all" ? "allStatuses" : k)}</option>`).join("")}</select></div></div><div id="queue-results">${documentRequestFeedback(s) || documentRequestList(s, matches, false)}</div>`, "card--list");
}
