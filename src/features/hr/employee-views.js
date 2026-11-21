import { t } from "../../shared/i18n.js";
import { h, button, pageHeading, card, detailGrid, format } from "../../ui/components.js";
import { civilStatusFields, savedCivilStatusGroups } from "./civil-status-fields.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";
import { careerReviewGroups } from "./career-form-components.js";
import { careerHistoryKinds, historyFields, historyLabel, historyEventDate } from "../../shared/career-history.js";
import { careerHistoryReadOnlyField } from "./career-history-views.js";

const localized = (state, value) => typeof value === "string" ? value : value?.[state.lang] || value?.fr || "";
const dateValue = (state, value) => value ? `<time datetime="${h(value)}">${format(state, value)}</time>` : "—";
const relationName = (state, value) => localized(state, value?.name || value?.title || "");
const statusName = (state, status) => status ? t(state.lang, `employmentStatus_${status}`) : "—";

export function employeeResults(state) {
  if (!state.employeeTotal) return `<div class="empty-state" role="status">${t(state.lang, state.employeeSearch.trim() ? "employeeNoMatches" : "employeeNoRecords")}</div>`;
  const start = (state.employeePage - 1) * state.employeePageSize + 1;
  const end = Math.min(state.employeePage * state.employeePageSize, state.employeeTotal);
  const rows = state.hrEmployees.map(employee => `<tr>
    <td data-label="${h(t(state.lang, "name"))}"><strong>${h(`${employee.firstName || ""} ${employee.lastName || ""}`.trim() || "—")}</strong></td>
    <td data-label="${h(t(state.lang, "employeeNumber"))}">${h(employee.employeeNumber || "—")}</td>
    <td data-label="${h(t(state.lang, "direction"))}">${h(relationName(state, employee.direction) || "—")}</td>
    <td data-label="${h(t(state.lang, "currentPosition"))}">${h(relationName(state, employee.position) || "—")}</td>
    <td data-label="${h(t(state.lang, "currentGrade"))}">${h(relationName(state, employee.grade) || "—")}</td>
    <td data-label="${h(t(state.lang, "employmentStatus"))}">${h(statusName(state, employee.employmentStatus))}</td>
    <td class="table-actions" data-label="${h(t(state.lang, "action"))}"><button type="button" class="text-button" data-action="employee-open" data-employee-id="${h(employee.id)}">${t(state.lang, "openEmployeeDossier")}</button></td>
  </tr>`).join("");
  const previous = state.employeePage > 1 ? button(t(state.lang, "previousPage"), "employee-page", "secondary", `data-page="${state.employeePage - 1}"`) : "";
  const next = end < state.employeeTotal ? button(t(state.lang, "nextPage"), "employee-page", "primary", `data-page="${state.employeePage + 1}"`) : "";
  return `<p class="filter-count" role="status">${t(state.lang, "employeeResultRange").replace("{start}", start).replace("{end}", end).replace("{total}", state.employeeTotal)}</p>
    <div class="table-wrap"><table><thead><tr>${["name", "employeeNumber", "direction", "currentPosition", "currentGrade", "employmentStatus", "action"].map(key => `<th scope="col">${t(state.lang, key)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="pagination" aria-label="${h(t(state.lang, "employeePagination"))}">${previous}<span>${t(state.lang, "employeePageNumber").replace("{page}", state.employeePage)}</span>${next}</div>`;
}

function careerEvents(state, events = []) {
  if (!events.length) return `<p class="empty-state" role="status">${t(state.lang, "employeeNoCareerEvents")}</p>`;
  return `<ol class="timeline">${events.slice().sort((a, b) => String(a.effectiveDate || "").localeCompare(String(b.effectiveDate || ""))).map(event => {
    const changes = [
      ["direction", event.previousDirection, event.newDirection],
      ["currentPosition", event.previousPosition, event.newPosition],
      ["currentGrade", event.previousGrade, event.newGrade]
    ].filter(([, previous, next]) => previous || next).map(([label, previous, next]) => `<div class="career-change"><dt>${t(state.lang, label)}</dt><dd>${previous ? `<span><strong>${t(state.lang, "careerFrom")}:</strong> ${h(previous)}</span>` : ""}${next ? `<span><strong>${t(state.lang, "careerTo")}:</strong> ${h(next)}</span>` : ""}</dd></div>`).join("");
    const decision = event.decisionNumber || event.decisionDate ? `<dl class="career-decision"><div><dt>${t(state.lang, "decisionReference")}</dt><dd>${h(event.decisionNumber || "—")}</dd></div><div><dt>${t(state.lang, "decisionDate")}</dt><dd>${dateValue(state, event.decisionDate)}</dd></div></dl>` : "";
    return `<li><strong>${t(state.lang, `careerEvent_${event.type}`)}</strong><p class="career-effective-date">${t(state.lang, "effectiveDate")}: ${dateValue(state, event.effectiveDate)}</p>${event.description ? `<p>${h(event.description)}</p>` : ""}${changes ? `<dl class="career-changes">${changes}</dl>` : ""}${decision}</li>`;
  }).join("")}</ol>`;
}

function savedCareerSections(state, career) {
  return [["civil", "careerCivilStatus"], ["initial", "careerInitialSituation"], ["current", "careerCurrentSituation"]]
    .map(([section, page]) => {
      const record = career?.records?.[section];
      const title = t(state.lang, page);
      if (!record) return card(`<section data-personnel-section="${section}"><h2 class="section-title">${h(title)}</h2><p class="empty-state">${t(state.lang, "employeeSectionMissing")}</p></section>`);
      const references = record.referenceVersionId
        ? career.references?.snapshots?.find(item => item.id === record.referenceVersionId) : career.references?.active;
      const formReferences = record.formReferenceVersionId
        ? career.formReferences?.snapshots?.find(item => item.versionId === record.formReferenceVersionId) : career.formReferences?.active;
      const reviewState = { ...state, page, careerAdministrativeDraft: record.data, careerCalculationErrors: {},
        careerWorkbookContext: { references: references?.data, formReferences } };
      const form = section === "civil" ? { fields: civilStatusFields, groups: savedCivilStatusGroups(record.data) } : administrativeStatusForms[page];
      const content = careerReviewGroups(reviewState, form.fields, form.groups, record.data,
        { headingLevel: 3, showCalculationHints: false });
      return card(`<details class="employee-career-section" data-personnel-section="${section}"${section === "civil" ? " open" : ""}><summary><h2>${h(title)}</h2></summary>${content}</details>`);
    }).join("");
}

function savedCareerHistories(state, history) {
  return careerHistoryKinds.map(kind => {
    const page = history?.[kind] || { entries: [], page: 1, pageSize: 50, total: 0 };
    const attrs = `data-kind="${kind}"`;
    const previous = page.page > 1 ? button(t(state.lang, "previousPage"), "employee-history-page", "secondary",
      `${attrs} data-page="${page.page - 1}"${page.loading ? " disabled" : ""}`) : "";
    const next = page.page * page.pageSize < page.total ? button(t(state.lang, "nextPage"), "employee-history-page", "primary",
      `${attrs} data-page="${page.page + 1}"${page.loading ? " disabled" : ""}`) : "";
    const pagination = previous || next ? `<div class="pagination">${previous}<span>${h(t(state.lang, "employeePageNumber").replace("{page}", page.page))}</span>${next}</div>` : "";
    const feedback = page.error ? `<p class="form-error" role="alert">${t(state.lang, "employeeDossierUnavailable")}</p>${button(t(state.lang, "retry"), "employee-history-page", "secondary", `${attrs} data-page="${page.page}"`)}`
      : page.loading ? `<p role="status">${t(state.lang, "employeeDossierLoading")}</p>` : "";
    const entries = page.entries.map((entry, index) => {
      const fields = historyFields(kind);
      const title = entry.data[fields[0].name];
      const date = historyEventDate(kind, entry.data);
      return `<details class="personnel-history-entry"${index === 0 ? " open" : ""}><summary><strong>${h(title || "—")}</strong> · ${dateValue(state, date)}</summary><dl class="detail-grid">${fields.map(field => careerHistoryReadOnlyField(state, field, entry.data[field.name])).join("")}</dl></details>`;
    }).join("") || `<p class="empty-state">${t(state.lang, "careerHistoryEmpty")}</p>`;
    return card(`<details class="employee-career-section" data-personnel-history="${kind}"${page.entries.length ? " open" : ""}><summary><h2>${h(historyLabel(kind, state.lang))}</h2> <span>(${h(page.total)})</span></summary>${feedback}${entries}${pagination}</details>`);
  }).join("");
}

function employeeDossier(state, employee) {
  const civil = employee.career?.records?.civil?.data;
  const initial = employee.career?.records?.initial?.data;
  const current = employee.career?.records?.current?.data;
  const fullName = civil ? (state.lang === "ar" ? [civil.firstNameAr, civil.familyNameAr] : [civil.firstNameLatin, civil.familyNameLatin]).filter(Boolean).join(" ")
    : `${employee.firstName || ""} ${employee.lastName || ""}`.trim();
  const birthDate = civil ? civil.birthDate : employee.dateOfBirth;
  const birthPlace = civil ? civil.birthPlace : employee.placeOfBirth;
  const phone = civil ? civil.phone : employee.phone;
  return pageHeading(t(state.lang, "employeeDossier"), t(state.lang, "employeeDossierIntro"), button(t(state.lang, "employeeBackToList"), "employee-back", "secondary")) +
    `<div class="layout-stack">${card(`<div class="card-heading career-record-heading"><h2>${h(fullName || "—")}</h2><span>${h(employee.employeeNumber || "—")}</span></div>${detailGrid([
      [t(state.lang, "dateOfBirth"), dateValue(state, birthDate)],
      [t(state.lang, "placeOfBirth"), h(birthPlace || "—")],
      [t(state.lang, "email"), employee.email ? `<a href="mailto:${h(employee.email)}">${h(employee.email)}</a>` : "—"],
      [t(state.lang, "phone"), phone ? `<a href="tel:${h(phone)}">${h(phone)}</a>` : "—"],
      [t(state.lang, "recruitmentDate"), dateValue(state, initial ? initial.recruitmentStartDate : employee.recruitmentDate)],
      [t(state.lang, "employmentStatus"), h(statusName(state, employee.employmentStatus))],
      [t(state.lang, "direction"), h(relationName(state, employee.direction) || "—")],
      [t(state.lang, "currentPosition"), h((current ? current.seniorPosition : relationName(state, employee.position)) || "—")],
      [t(state.lang, "currentGrade"), h((current ? current.currentGrade : relationName(state, employee.grade)) || "—")]
    ])}`)}${savedCareerSections(state, employee.career)}${savedCareerHistories(state, employee.careerHistory)}${employee.careerEvents?.length ? card(`<h2 class="section-title">${t(state.lang, "employeeCareerDecisions")}</h2>${careerEvents(state, employee.careerEvents)}`) : ""}</div>`;
}

export function employeesPage(state) {
  if (state.employeeDetailLoading) return pageHeading(t(state.lang, "employeeDossier")) + card(`<p role="status">${t(state.lang, "employeeDossierLoading")}</p>`);
  if (state.employeeSelectedId !== null) {
    if (state.employeeError) return pageHeading(t(state.lang, "employeeDossier"), "", button(t(state.lang, "employeeBackToList"), "employee-back", "secondary")) + card(`<p class="form-error" role="alert">${t(state.lang, state.employeeError)}</p><button type="button" class="button button--secondary" data-action="reload-employees">${t(state.lang, "retry")}</button>`);
    if (state.employeeDetail) return employeeDossier(state, state.employeeDetail);
    return pageHeading(t(state.lang, "employeeDossier")) + card(`<p role="status">${t(state.lang, "employeeDossierLoading")}</p>`);
  }
  const heading = pageHeading(t(state.lang, "employees"), t(state.lang, "employeesIntro"), button(t(state.lang, "reload"), "reload-employees", "secondary"));
  if (state.employeeLoading) return heading + card(`<p role="status">${t(state.lang, "employeeListLoading")}</p>`);
  if (state.employeeError) return heading + card(`<p class="form-error" role="alert">${t(state.lang, state.employeeError)}</p><button type="button" class="button button--secondary" data-action="reload-employees">${t(state.lang, "retry")}</button>`);
  return heading + card(`<form class="filters" id="employee-search-form"><div class="field field--search"><label for="employee-search">${t(state.lang, "search")}</label><input class="filter-input" id="employee-search" type="search" maxlength="100" value="${h(state.employeeSearch)}" placeholder="${h(t(state.lang, "employeeSearchHint"))}"></div><button class="button button--secondary" type="submit">${t(state.lang, "search")}</button></form><div id="employee-results">${employeeResults(state)}</div>`);
}
