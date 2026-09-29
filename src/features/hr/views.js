import { t, matchesSearch } from "../../shared/i18n.js";
import { requestRef } from "../../demo/data.js";
import { h, personFor, pageHeading, card, stat, requestTable, detailGrid, button, format } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";

const textIn = (fr, en, ar) => ({ fr, en, ar });
const careerText = (s, value) => typeof value === "string" ? value : value?.[s.lang] || value?.fr || "";
const careerEmployees = [
  {
    id: "emp-00128", number: "EMP-00128", name: "Samira Benali",
    direction: textIn("Direction des ressources humaines", "Human Resources Directorate", "مديرية الموارد البشرية"),
    position: textIn("Poste fictif B", "Sample position B", "منصب تجريبي ب"),
    grade: textIn("Grade fictif B", "Sample grade B", "رتبة تجريبية ب"), recruitmentDate: "2015-04-12", status: "active",
    events: [
      { effectiveDate: "2015-04-12", type: "RECRUITMENT", newDirection: textIn("Direction des ressources humaines", "Human Resources Directorate", "مديرية الموارد البشرية"), newPosition: textIn("Poste fictif A", "Sample position A", "منصب تجريبي أ"), newGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), decisionNumber: textIn("Décision fictive n° 2015-14", "Fictional decision no. 2015-14", "قرار افتراضي رقم 2015-14"), decisionDate: "2015-04-10" },
      { effectiveDate: "2022-09-01", type: "PROMOTION", previousGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), newGrade: textIn("Grade fictif B", "Sample grade B", "رتبة تجريبية ب"), previousPosition: textIn("Poste fictif A", "Sample position A", "منصب تجريبي أ"), newPosition: textIn("Poste fictif B", "Sample position B", "منصب تجريبي ب"), decisionNumber: textIn("Décision fictive n° 2022-07", "Fictional decision no. 2022-07", "قرار افتراضي رقم 2022-07"), decisionDate: "2022-08-25" }
    ]
  },
  {
    id: "emp-00094", number: "EMP-00094", name: "Yacine Amrani",
    direction: textIn("Direction des finances et des moyens", "Finance and Administration Directorate", "مديرية المالية والوسائل"),
    position: textIn("Poste fictif C", "Sample position C", "منصب تجريبي ج"),
    grade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), recruitmentDate: "2017-02-06", status: "active",
    events: [
      { effectiveDate: "2017-02-06", type: "RECRUITMENT", newDirection: textIn("Direction des finances et des moyens", "Finance and Administration Directorate", "مديرية المالية والوسائل"), newPosition: textIn("Poste fictif C", "Sample position C", "منصب تجريبي ج"), newGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), decisionNumber: textIn("Décision fictive n° 2017-03", "Fictional decision no. 2017-03", "قرار افتراضي رقم 2017-03"), decisionDate: "2017-02-01" },
      { effectiveDate: "2021-03-01", type: "TRANSFER", previousDirection: textIn("Direction des finances et des moyens", "Finance and Administration Directorate", "مديرية المالية والوسائل"), newDirection: textIn("Direction des ressources humaines", "Human Resources Directorate", "مديرية الموارد البشرية"), previousPosition: textIn("Poste fictif C", "Sample position C", "منصب تجريبي ج"), newPosition: textIn("Poste fictif D", "Sample position D", "منصب تجريبي د"), previousGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), newGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), decisionNumber: textIn("Décision fictive n° 2021-08", "Fictional decision no. 2021-08", "قرار افتراضي رقم 2021-08"), decisionDate: "2021-02-24" },
      { effectiveDate: "2024-06-15", type: "TRANSFER", previousDirection: textIn("Direction des ressources humaines", "Human Resources Directorate", "مديرية الموارد البشرية"), newDirection: textIn("Direction des finances et des moyens", "Finance and Administration Directorate", "مديرية المالية والوسائل"), previousPosition: textIn("Poste fictif D", "Sample position D", "منصب تجريبي د"), newPosition: textIn("Poste fictif C", "Sample position C", "منصب تجريبي ج"), previousGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), newGrade: textIn("Grade fictif A", "Sample grade A", "رتبة تجريبية أ"), decisionNumber: textIn("Décision fictive n° 2024-11", "Fictional decision no. 2024-11", "قرار افتراضي رقم 2024-11"), decisionDate: "2024-06-10" }
    ]
  }
];

export function careerResults(s) {
  const matches = careerEmployees.filter(employee => matchesSearch(s.careerSearch, employee.name, employee.number, careerText(s, employee.direction), careerText(s, employee.position), careerText(s, employee.grade)));
  if (!matches.length) return `<div class="empty-state">${t(s.lang, "careerNoResults")}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${["name", "employeeNumber", "currentDirection", "currentPosition", "status", "action"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${matches.map(employee => `<tr>
    <td data-label="${h(t(s.lang, "name"))}"><strong>${h(employee.name)}</strong></td>
    <td data-label="${h(t(s.lang, "employeeNumber"))}">${h(employee.number)}</td>
    <td data-label="${h(t(s.lang, "currentDirection"))}">${h(careerText(s, employee.direction))}</td>
    <td data-label="${h(t(s.lang, "currentPosition"))}">${h(careerText(s, employee.position))}</td>
    <td data-label="${h(t(s.lang, "employmentStatus"))}">${t(s.lang, employee.status)}</td>
    <td class="table-actions" data-label="${h(t(s.lang, "action"))}"><button type="button" class="text-button" data-action="career-open" data-employee-id="${h(employee.id)}">${t(s.lang, "openCareerDossier")}</button></td>
  </tr>`).join("")}</tbody></table></div>`;
}

function careerChange(s, event, field, label) {
  const previous = careerText(s, event[`previous${field}`]);
  const next = careerText(s, event[`new${field}`]);
  if ((!previous && !next) || (previous && previous === next)) return "";
  return `<div class="career-change"><dt>${t(s.lang, label)}</dt><dd>${previous ? `<span><strong>${t(s.lang, "careerFrom")}:</strong> ${h(previous)}</span>` : ""}${next ? `<span><strong>${t(s.lang, "careerTo")}:</strong> ${h(next)}</span>` : ""}</dd></div>`;
}

function careerTimeline(s, employee) {
  const events = employee.events.slice().sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  return `<ol class="timeline">${events.map(event => {
    const changes = [
      careerChange(s, event, "Grade", "careerGrade"),
      careerChange(s, event, "Position", "careerPosition"),
      careerChange(s, event, "Direction", "currentDirection")
    ].filter(Boolean).join("");
    const decision = event.decisionNumber ? `<dl class="career-decision"><div><dt>${t(s.lang, "decisionReference")}</dt><dd>${h(careerText(s, event.decisionNumber))}</dd></div><div><dt>${t(s.lang, "decisionDate")}</dt><dd><time datetime="${h(event.decisionDate)}">${format(s, event.decisionDate)}</time></dd></div></dl>` : "";
    return `<li><strong>${t(s.lang, `careerEvent_${event.type}`)}</strong><time class="career-effective-date" datetime="${h(event.effectiveDate)}">${t(s.lang, "effectiveDate")}: ${format(s, event.effectiveDate)}</time>${changes ? `<dl class="career-changes">${changes}</dl>` : ""}${decision}</li>`;
  }).join("")}</ol>`;
}

function careerDossier(s, employee) {
  const action = button(t(s.lang, "backToCareers"), "career-back", "secondary");
  const overview = card(`<div class="notice" role="status">${t(s.lang, "careerDemoNotice")}</div><div class="card-heading career-record-heading"><h2>${h(employee.name)}</h2><span>${h(employee.number)}</span></div>${detailGrid([
    [t(s.lang, "recruitmentDate"), `<time datetime="${h(employee.recruitmentDate)}">${format(s, employee.recruitmentDate)}</time>`],
    [t(s.lang, "currentGrade"), h(careerText(s, employee.grade))],
    [t(s.lang, "currentPosition"), h(careerText(s, employee.position))],
    [t(s.lang, "currentDirection"), h(careerText(s, employee.direction))],
    [t(s.lang, "employmentStatus"), t(s.lang, employee.status)]
  ])}`);
  const timeline = card(`<h2 class="section-title">${t(s.lang, "careerTimeline")}</h2>${careerTimeline(s, employee)}`);
  const workflow = card(`<h2 class="section-title">${t(s.lang, "careerDecisionWorkflow")}</h2><button type="button" class="button button--secondary" disabled aria-describedby="career-decision-note">${t(s.lang, "addCareerDecision")}</button><p id="career-decision-note" class="help-text">${t(s.lang, "careerDecisionWorkflowNote")}</p>`);
  return pageHeading(t(s.lang, "administrativeRecord"), t(s.lang, "careerRecordIntro"), action) +
    `<div class="layout-stack">${overview}${timeline}${workflow}</div>`;
}

export function careers(s) {
  if (!hasPermission(s, "employees.manage")) return pageHeading(t(s.lang, "careers"));
  const selectedEmployee = careerEmployees.find(employee => employee.id === s.careerSelectedEmployeeId);
  if (selectedEmployee) return careerDossier(s, selectedEmployee);
  return pageHeading(t(s.lang, "careers"), t(s.lang, "careersIntro")) +
    card(`<div class="notice" role="status">${t(s.lang, "careerDemoNotice")}</div><div class="filters career-filters"><div class="field field--search"><label for="career-search">${t(s.lang, "careerSearch")}</label><input class="filter-input" id="career-search" type="search" value="${h(s.careerSearch)}" placeholder="${h(t(s.lang, "careerSearchHint"))}"></div></div><div id="career-results">${careerResults(s)}</div>`);
}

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
  const count = status => s.requests.filter(r => r.status === status).length;
  if (!hasPermission(s, "requests.view")) return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro"));
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro")) +
    `<div class="stat-grid">${stat(count("submitted"), t(s.lang, "newCount"), "institutional", "queue-submitted")}${stat(count("in_progress"), t(s.lang, "inProgressCount"), "blue", "queue-in_progress")}${stat(count("approved"), t(s.lang, "toIssue"), "green", "queue-approved")}${stat(count("issued") + count("rejected"), t(s.lang, "completed"), "neutral", "requests")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "queue")}</h2><button class="card-link" data-action="requests">${t(s.lang, "viewAll")}</button></div>${requestTable(s, s.requests.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).sort((a, b) => b.id - a.id), false)}`);
}

export function queue(s) {
  const term = s.search.trim().toLocaleLowerCase();
  const matches = s.requests.filter(r => (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${personFor(s, r.employee).name}`.toLocaleLowerCase().includes(term)))
    .sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "requests"), t(s.lang, "requestQueueIntro")) +
    card(`<div class="filters"><div class="field field--search"><label for="queue-search">${t(s.lang, "search")}</label><input class="filter-input" id="queue-search" type="search" value="${h(s.search)}" placeholder="${t(s.lang, "searchHint")}"></div><div class="field"><label for="queue-status">${t(s.lang, "status")}</label><select id="queue-status" class="filter-input">${["all", "submitted", "in_progress", "approved", "rejected", "issued"].map(k => `<option value="${k}" ${s.filter === k ? "selected" : ""}>${t(s.lang, k === "all" ? "allStatuses" : k)}</option>`).join("")}</select></div></div><div id="queue-results">${requestTable(s, matches, false)}</div>`);
}
