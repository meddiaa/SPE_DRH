import { t, matchesSearch } from "../../shared/i18n.js";
import { requestRef } from "../../demo/data.js";
import { h, personFor, pageHeading, card, stat, documentRequestList, detailGrid, button, format, documentRequestFeedback } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";
import { demoPayrollPeriods, demoPayrollRecords } from "../../demo/payroll.js";
import { requestPagination } from "../../ui/components.js";

const payrollText = (s, value) => value?.[s.lang] || value?.fr || value || "";
export const normalizePayrollPeriod = (periodId, periods = demoPayrollPeriods) =>
  periods.find(period => period.id === periodId)?.id || periods[0]?.id || "";
const payrollPeriodsFor = s => s.presentationMode ? demoPayrollPeriods : s.payrollPeriods || [];
const payrollRecordsFor = s => s.presentationMode ? demoPayrollRecords.filter(record => record.period === s.payrollPeriod) : s.payrollRecords || [];
const payrollAmount = value => {
  if (typeof value === "number") return Number.isFinite(value) ? value.toFixed(2) : "";
  const text = String(value ?? "");
  return /^-?\d+(?:\.\d{1,2})?$/u.test(text) ? text : "";
};
const payrollCurrency = (s, amount) => {
  const value = payrollAmount(amount);
  if (!value) return "—";
  const negative = value.startsWith("-");
  const [integerText, fractionText = "00"] = value.replace(/^-/, "").split(".");
  const formatter = new Intl.NumberFormat({ fr: "fr-DZ", en: "en-DZ", ar: "ar-DZ" }[s.lang], {
    style: "currency", currency: "DZD", minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const parts = formatter.formatToParts(BigInt(integerText)).map(part => part.type === "fraction"
    ? { ...part, value: fractionText.padEnd(2, "0") } : part);
  if (negative) parts.unshift({ type: "minusSign", value: "-" });
  return parts.map(part => part.value).join("");
};
const payrollStatusTone = status => ({
  OPEN: "pending", PROCESSING: "in_progress", VALIDATED: "approved", CLOSED: "closed",
  DRAFT: "draft", CALCULATED: "pending", PAID: "paid"
}[status] || "cancelled");
const payrollStatus = (s, status) => `<span class="status-pill status--${payrollStatusTone(status)}">${t(s.lang, `payrollStatus_${status}`)}</span>`;

export function payrollResults(s) {
  const matches = payrollRecordsFor(s).filter(record => matchesSearch(s.payrollSearch,
    payrollText(s, record.name), record.employeeNumber || record.number, t(s.lang, `payrollStatus_${record.status}`)));
  if (!matches.length) return `<div class="empty-state" role="status">${t(s.lang, "payrollNoMatchingRecords")}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${["payrollEmployee", "employeeNumber", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${matches.map(record => {
    const name = payrollText(s, record.name);
    const openLabel = t(s.lang, "payrollOpenFor").replace("{name}", name);
    return `<tr>
      <td data-label="${h(t(s.lang, "payrollEmployee"))}"><strong>${h(name)}</strong></td>
      <td data-label="${h(t(s.lang, "employeeNumber"))}"><bdi dir="ltr">${h(record.employeeNumber || record.number)}</bdi></td>
      <td data-label="${h(t(s.lang, "status"))}">${payrollStatus(s, record.status)}</td>
      <td class="table-actions" data-label="${h(t(s.lang, "action"))}"><button type="button" class="text-button" data-action="payroll-open" data-record-id="${h(record.id)}" aria-label="${h(openLabel)}">${t(s.lang, "payrollOpen")}</button></td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
}

function payrollElements(s, record) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">${t(s.lang, "payrollElementName")}</th><th scope="col">${t(s.lang, "payrollElementType")}</th><th scope="col">${t(s.lang, "payrollElementAmount")}</th></tr></thead><tbody>${record.elements.map(element => `<tr>
    <td data-label="${h(t(s.lang, "payrollElementName"))}">${h(payrollText(s, element.name))}</td>
    <td data-label="${h(t(s.lang, "payrollElementType"))}">${t(s.lang, `payrollElement_${element.type || element.element_type}`)}</td>
    <td data-label="${h(t(s.lang, "payrollElementAmount"))}">${payrollCurrency(s, element.amount)}</td>
  </tr>`).join("")}</tbody></table></div>`;
}

function payrollRecordDetail(s, record, period) {
  const back = button(t(s.lang, "payrollBack"), "payroll-back", "secondary");
  const name = payrollText(s, record.name) || record.employee?.name;
  const employeeNumber = record.employee?.number || record.number;
  const amounts = record.amounts || record;
  const periodLabel = payrollText(s, period?.label) || period?.id || "";
  const identity = card(`${s.presentationMode ? `<div class="notice" role="status">${t(s.lang, "payrollDemoNotice")}</div>` : ""}<div class="payroll-record-heading"><div><h2>${h(name)}</h2><p><bdi dir="ltr">${h(employeeNumber)}</bdi> · ${h(periodLabel)}</p></div>${payrollStatus(s, record.status)}</div>${detailGrid([
    [t(s.lang, "payrollBase"), payrollCurrency(s, amounts.baseSalary)],
    [t(s.lang, "payrollComplements"), payrollCurrency(s, amounts.totalAllowances)],
    [t(s.lang, "payrollDeductions"), payrollCurrency(s, amounts.totalDeductions)],
    [t(s.lang, "payrollGross"), payrollCurrency(s, amounts.grossSalary)],
    [t(s.lang, "payrollNet"), payrollCurrency(s, amounts.netSalary)]
  ])}`);
  const elements = card(`<h2 class="section-title">${t(s.lang, "payrollElements")}</h2>${record.elements?.length ? payrollElements(s, record) : `<div class="empty-state" role="status">${t(s.lang, "payrollNoElements")}</div>`}${s.presentationMode ? `<p class="help-text">${t(s.lang, "payrollArithmeticNote")}</p>` : ""}`);
  const payslips = Array.isArray(record.payslip) ? record.payslip : record.payslip ? [record.payslip] : [];
  const payslip = card(`<h2 class="section-title">${t(s.lang, "payrollPayslip")}</h2>${payslips.length ? payslips.map(item => detailGrid([
    [t(s.lang, "payrollPayslipReference"), `<bdi dir="ltr">${h(item.reference || "")}</bdi>`],
    [t(s.lang, "payrollPayslipGenerated"), item.generatedAt ? `<time datetime="${h(String(item.generatedAt).slice(0, 10))}">${format(s, item.generatedAt)}</time>` : "—"],
    [t(s.lang, "payrollPayslipVersion"), String(item.version ?? "—")]
  ])).join("") : `<div class="empty-state" role="status">${t(s.lang, "payrollNoPayslip")}</div>`}`);
  return pageHeading(t(s.lang, "payrollPreview"), t(s.lang, "payrollRecordIntro"), back) + `<div class="layout-stack">${identity}${elements}${payslip}</div>`;
}

export function payroll(s) {
  if (s.role !== "hr" || !hasPermission(s, "payroll.view")) return pageHeading(t(s.lang, "payroll")) + card(`<p class="notice" role="alert">${t(s.lang, "payrollAccessDenied")}</p>`);
  const periods = payrollPeriodsFor(s);
  const period = periods.find(item => item.id === s.payrollPeriod);
  const selectedRecord = s.presentationMode ? demoPayrollRecords.find(record => record.id === s.payrollSelectedRecordId && record.period === period?.id) :
    (s.payrollDetail?.id === String(s.payrollSelectedRecordId) ? s.payrollDetail : null);
  if (selectedRecord) return payrollRecordDetail(s, selectedRecord, period || selectedRecord.period);
  const error = s.payrollError ? `<p class="notice" role="alert">${t(s.lang, s.payrollError)}</p>` : "";
  if (s.payrollDetailLoading || s.payrollPeriodLoading) return pageHeading(t(s.lang, "payroll"), t(s.lang, "payrollIntro")) + card(`${error}<div class="loading-state" role="status">${t(s.lang, "payrollLoading")}</div>`);
  if (!period) return pageHeading(t(s.lang, "payroll"), t(s.lang, "payrollIntro")) + card(`${error}<div class="empty-state" role="status">${t(s.lang, s.presentationMode ? "payrollNoMatchingRecords" : "payrollNoPeriods")}</div>`);
  return pageHeading(t(s.lang, "payroll"), t(s.lang, "payrollIntro")) +
    `<div class="layout-stack">
      ${card(`${s.presentationMode ? `<div class="notice" role="status">${t(s.lang, "payrollDemoNotice")}</div>` : ""}<div class="payroll-period-controls"><div class="field"><label for="payroll-period">${t(s.lang, "payrollPeriod")}</label><select id="payroll-period" class="filter-input">${periods.map(item => `<option value="${h(item.id)}" ${period.id === item.id ? "selected" : ""}>${h(payrollText(s, item.label) || item.id)}</option>`).join("")}</select></div><div class="payroll-period-status"><span>${t(s.lang, "payrollPeriodStatus")}</span>${payrollStatus(s, period.status)}</div></div>`)}
      ${card(`<h2 class="section-title">${t(s.lang, "payrollEmployees")}</h2><div class="filters"><div class="field field--search"><label for="payroll-search">${t(s.lang, "payrollSearch")}</label><input class="filter-input" id="payroll-search" type="search" value="${h(s.payrollSearch)}" placeholder="${h(t(s.lang, "payrollSearchHint"))}"></div></div>${error}<div id="payroll-results" aria-live="polite">${s.payrollRecordsLoading ? `<div class="loading-state" role="status">${t(s.lang, "payrollLoading")}</div>` : payrollResults(s)}</div>${!s.presentationMode && s.payrollTotal > s.payrollPageSize ? `<div class="button-row"><button class="button button--secondary" data-action="payroll-page" data-page="${s.payrollPage - 1}" ${s.payrollPage <= 1 ? "disabled" : ""}>${t(s.lang, "previous")}</button><span>${s.payrollPage} / ${Math.ceil(s.payrollTotal / s.payrollPageSize)}</span><button class="button button--secondary" data-action="payroll-page" data-page="${s.payrollPage + 1}" ${s.payrollPage * s.payrollPageSize >= s.payrollTotal ? "disabled" : ""}>${t(s.lang, "next")}</button></div>` : ""}`)}
    </div>`;
}
export function hrDashboard(s) {
  const count = (...statuses) => s.documentRequestsLoading || s.documentRequestsError ? "—" : s.documentRequestPage ?
    statuses.reduce((sum, status) => sum + (s.documentRequestPage.summary[status] || 0), 0) : s.requests.filter(r => statuses.includes(r.status)).length;
  if (!hasPermission(s, "requests.view")) return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro"));
  return pageHeading(t(s.lang, "hrWorkspaceTitle"), t(s.lang, "requestQueueIntro")) +
    `<div class="stat-grid">${stat(count("submitted"), t(s.lang, "newCount"), "institutional", "queue-submitted")}${stat(count("in_progress"), t(s.lang, "inProgressCount"), "blue", "queue-in_progress")}${stat(count("approved"), t(s.lang, "toIssue"), "green", "queue-approved")}${stat(count("issued", "rejected"), t(s.lang, "completed"), "neutral", "requests")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "queue")}</h2><button class="card-link" data-action="requests">${t(s.lang, "viewAll")}</button></div>${documentRequestFeedback(s) || documentRequestList(s, s.requests.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).sort((a, b) => b.id - a.id), false)}`, "card--list");
}

export function queue(s) {
  const term = s.search.trim().toLocaleLowerCase();
  const matches = s.requests.filter(r => s.documentRequestPage || (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${personFor(s, r).name}`.toLocaleLowerCase().includes(term)))
    .sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "requests"), t(s.lang, "requestQueueIntro")) +
    card(`<div class="filters"><div class="field field--search"><label for="queue-search">${t(s.lang, "search")}</label><input class="filter-input" id="queue-search" type="search" value="${h(s.search)}" placeholder="${t(s.lang, "searchHint")}"></div><div class="field"><label for="queue-status">${t(s.lang, "status")}</label><select id="queue-status" class="filter-input">${["all", "submitted", "in_progress", "approved", "rejected", "issued"].map(k => `<option value="${k}" ${s.filter === k ? "selected" : ""}>${t(s.lang, k === "all" ? "allStatuses" : k)}</option>`).join("")}</select></div></div><div id="queue-results">${documentRequestFeedback(s) || documentRequestList(s, matches, false)}${requestPagination(s, "document")}</div>`, "card--list");
}
