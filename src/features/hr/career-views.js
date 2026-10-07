import { t } from "../../shared/i18n.js";
import { h, pageHeading, card, detailGrid, button, format, dialogCloseButton } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";
import { canUseCareer } from "./career-section-controller.js";

const careerText = (s, value) => {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  return value[s.lang] || value.fr || value.name || value.title || "";
};
const relationName = (s, value) => careerText(s, value?.name || value?.title || value);
const careerDate = (s, value) => value ? `<time datetime="${h(value)}">${format(s, value)}</time>` : "—";
const auditDate = (s, value) => value ? `<time datetime="${h(value)}">${new Intl.DateTimeFormat({ fr: "fr-DZ", en: "en-GB", ar: "ar-DZ" }[s.lang], { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Algiers" }).format(new Date(value))}</time>` : "—";
const statusName = (s, status) => status ? t(s.lang, `employmentStatus_${status}`) : "—";
const optionName = item => String(item?.name || item?.title || "");

const registryCopy = (s, key) => ({
  nameFilter: ["Nom complet", "Full name", "الاسم الكامل"],
  internalCode: ["Code interne", "Internal code", "الرمز الداخلي"],
  statusFilter: ["Statut professionnel", "Employment status", "الحالة المهنية"],
  allStatuses: ["Tous les statuts", "All statuses", "كل الحالات"],
  registrySource: [
    "Registre du personnel — bas_don_eta_siv. Les comptes utilisateurs du portail sont gérés séparément.",
    "Personnel registry — bas_don_eta_siv. Portal user accounts are managed separately.",
    "سجل الموظفين — bas_don_eta_siv. تُدار حسابات مستخدمي البوابة بشكل منفصل."
  ]
}[key]?.[{ fr: 0, en: 1, ar: 2 }[s.lang] ?? 0] || "");

function results(s) {
  if (!s.careerTotal) {
    const hasFilters = [s.careerSearch, s.careerNameFilter, s.careerCodeFilter, s.careerStatusFilter].some(value => String(value || "").trim());
    return `<div class="empty-state" role="status">${t(s.lang, hasFilters ? "careerNoResults" : "careerNoEmployees")}</div>`;
  }
  const start = (s.careerPage - 1) * s.careerPageSize + 1;
  const end = Math.min(s.careerPage * s.careerPageSize, s.careerTotal);
  const rows = s.careerEmployees.map(employee => `<tr>
    <td data-label="${h(registryCopy(s, "internalCode"))}"><bdi dir="ltr">${h(employee.internalCode || "\u2014")}</bdi></td>
    <td data-label="${h(t(s.lang, "name"))}"><strong>${h(`${employee.firstName || ""} ${employee.lastName || ""}`.trim() || "—")}</strong></td>
    <td data-label="${h(t(s.lang, "employeeNumber"))}"><bdi dir="ltr">${h(employee.employeeNumber || "—")}</bdi></td>
    <td data-label="${h(t(s.lang, "careerDirection"))}">${h(relationName(s, employee.direction) || "—")}</td>
    <td data-label="${h(t(s.lang, "careerPosition"))}">${h(relationName(s, employee.position) || "—")}</td>
    <td data-label="${h(t(s.lang, "careerGrade"))}">${h(relationName(s, employee.grade) || "—")}</td>
    <td data-label="${h(t(s.lang, "employmentStatus"))}">${h(statusName(s, employee.employmentStatus))}</td>
    <td class="table-actions" data-label="${h(t(s.lang, "action"))}"><button type="button" class="text-button" data-action="career-open" data-employee-id="${h(employee.id)}">${t(s.lang, "careerOpenDossier")}</button></td>
  </tr>`).join("");
  const previous = s.careerPage > 1 ? button(t(s.lang, "previousPage"), "career-page", "secondary", `data-page="${s.careerPage - 1}"`) : "";
  const next = end < s.careerTotal ? button(t(s.lang, "nextPage"), "career-page", "secondary", `data-page="${s.careerPage + 1}"`) : "";
  return `<p class="filter-count" role="status">${t(s.lang, "employeeResultRange").replace("{start}", start).replace("{end}", end).replace("{total}", s.careerTotal)}</p>
    <div class="table-wrap"><table><thead><tr>${["internalCode", "name", "employeeNumber", "careerDirection", "careerPosition", "careerGrade", "employmentStatus", "action"].map(key => `<th scope="col">${key === "internalCode" ? h(registryCopy(s, key)) : t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="pagination" aria-label="${h(t(s.lang, "employeePagination"))}">${previous}<span>${t(s.lang, "employeePageNumber").replace("{page}", s.careerPage)}</span>${next}</div>`;
}

function changes(s, event, field, label) {
  const previous = careerText(s, event[`previous${field}`]);
  const next = careerText(s, event[`new${field}`]);
  if ((!previous && !next) || (previous && previous === next)) return "";
  return `<div class="career-change"><dt>${t(s.lang, label)}</dt><dd>${previous ? `<span><strong>${t(s.lang, "careerPreviousSituation")}:</strong> ${h(previous)}</span>` : ""}${next ? `<span><strong>${t(s.lang, "careerNewSituation")}:</strong> ${h(next)}</span>` : ""}</dd></div>`;
}

function timeline(s, employee) {
  const events = (Array.isArray(employee.careerEvents) ? employee.careerEvents : []).slice()
    .sort((a, b) => String(a.effectiveDate || "").localeCompare(String(b.effectiveDate || "")));
  if (!events.length) return `<p class="empty-state" role="status">${t(s.lang, "careerNoEvents")}</p>`;
  return `<ol class="timeline">${events.map(event => {
    const changesHtml = [
      changes(s, event, "Direction", "careerDirection"),
      changes(s, event, "Position", "careerPosition"),
      changes(s, event, "Grade", "careerGrade")
    ].filter(Boolean).join("");
    const decision = event.decisionNumber || event.decisionDate ? `<dl class="career-decision"><div><dt>${t(s.lang, "careerDecisionReference")}</dt><dd><bdi dir="ltr">${h(event.decisionNumber || "—")}</bdi></dd></div><div><dt>${t(s.lang, "careerDecisionDate")}</dt><dd>${careerDate(s, event.decisionDate)}</dd></div></dl>` : "";
    const recorded = event.recordedAt || event.recordedBy ? `<p class="career-audit"><strong>${t(s.lang, "careerRecorded")}</strong> ${auditDate(s, event.recordedAt)}${event.recordedBy ? ` · ${h(event.recordedBy)}` : ""}</p>` : "";
    return `<li><strong>${t(s.lang, `careerEvent_${event.type}`)}</strong><p class="career-effective-date">${t(s.lang, "careerEffectiveDate")}: ${careerDate(s, event.effectiveDate)}</p>${event.description ? `<p>${h(event.description)}</p>` : ""}${changesHtml ? `<dl class="career-changes">${changesHtml}</dl>` : ""}${decision}${recorded}</li>`;
  }).join("")}</ol>`;
}

const selectedReferenceName = (options, key, id) => optionName(options?.[key]?.find(item => String(item.id) === String(id)));
function selectOptions(s, key, current, selected) {
  const records = Array.isArray(s.careerOptions?.[key]) ? s.careerOptions[key].slice() : [];
  const currentId = current?.id === null || current?.id === undefined ? "" : String(current.id);
  const selectedId = selected === null || selected === undefined ? "" : String(selected);
  if (currentId && !records.some(item => String(item.id) === currentId)) records.unshift({ id: current.id, name: optionName(current) });
  return `<option value="" ${currentId ? "disabled" : ""}>${t(s.lang, "careerUnassigned")}</option>${records.map(item => `<option value="${h(item.id)}" ${String(item.id) === selectedId ? "selected" : ""}>${h(optionName(item))}</option>`).join("")}`;
}
const fieldEnabled = (type, field) => type === "APPOINTMENT" ||
  (field === "gradeId" && ["PROMOTION", "GRADE_CHANGE"].includes(type)) ||
  (field === "positionId" && type === "POSITION_CHANGE") ||
  (field === "directionId" && type === "TRANSFER");
const today = () => {
  const date = new Date();
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
};

function eventForm(s, employee) {
  if (!s.careerFormOpen) return "";
  if (s.careerOptionsLoading) return `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form" role="dialog" aria-modal="true" aria-labelledby="career-form-title">${dialogCloseButton(s, "cancel-career-form")}<h2 id="career-form-title">${t(s.lang, "careerAddDecision")}</h2><p role="status">${t(s.lang, "careerOptionsLoading")}</p>${button(t(s.lang, "cancel"), "cancel-career-form", "secondary")}</section></div>`;
  const draft = s.careerDraft || {};
  if (s.careerFormPhase === "confirm") {
    const preview = detailGrid([
      [t(s.lang, "careerEventType"), t(s.lang, `careerEvent_${draft.type}`)],
      [t(s.lang, "careerEffectiveDate"), careerDate(s, draft.effectiveDate)],
      [t(s.lang, "careerDecisionReference"), `<bdi dir="ltr">${h(draft.decisionNumber)}</bdi>`],
      [t(s.lang, "careerDecisionDate"), careerDate(s, draft.decisionDate)],
      [t(s.lang, "description"), h(draft.description || "—")],
      [t(s.lang, "careerDirection"), h(selectedReferenceName(s.careerOptions, "directions", draft.directionId) || relationName(s, employee.direction) || t(s.lang, "careerUnassigned"))],
      [t(s.lang, "careerPosition"), h(selectedReferenceName(s.careerOptions, "positions", draft.positionId) || relationName(s, employee.position) || t(s.lang, "careerUnassigned"))],
      [t(s.lang, "careerGrade"), h(selectedReferenceName(s.careerOptions, "grades", draft.gradeId) || relationName(s, employee.grade) || t(s.lang, "careerUnassigned"))]
    ]);
    return `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="career-confirm-title">${dialogCloseButton(s, "cancel-career-form", s.careerBusy)}<h2 id="career-confirm-title">${t(s.lang, "careerConfirmTitle")}</h2><p>${h(`${employee.firstName || ""} ${employee.lastName || ""}`.trim())} · <bdi dir="ltr">${h(employee.employeeNumber)}</bdi></p>${preview}${s.careerError ? `<p class="form-error" role="alert">${t(s.lang, s.careerError)}</p>` : ""}<div class="button-row">${button(t(s.lang, "careerModify"), "edit-career-event", "secondary", s.careerBusy ? "disabled" : "")}<button type="button" class="button button--primary" data-action="confirm-career-event" ${s.careerBusy ? "disabled" : ""}>${s.careerBusy ? t(s.lang, "saving") : t(s.lang, "careerConfirmTitle")}</button>${button(t(s.lang, "cancel"), "cancel-career-form", "secondary", s.careerBusy ? "disabled" : "")}</div></section></div>`;
  }
  const types = ["APPOINTMENT", "PROMOTION", "GRADE_CHANGE", "POSITION_CHANGE", "TRANSFER"];
  const select = (field, key, refKey, current) => `<div class="field"><label for="career-${field}">${t(s.lang, key)}${fieldEnabled(draft.type, field) ? ` <span class="required-mark">*</span>` : ""}</label><select id="career-${field}" name="${field}" ${fieldEnabled(draft.type, field) ? "" : "disabled"}>${selectOptions(s, refKey, current, draft[field])}</select></div>`;
  const noOptions = ["directions", "positions", "grades"].some(key => !s.careerOptions?.[key]?.length);
  const latestDate = [employee.recruitmentDate, ...(employee.careerEvents || []).map(event => event.effectiveDate).filter(Boolean)].filter(Boolean).sort().at(-1) || "";
  const optionsError = s.careerError === "careerOptionsUnavailable" ? `<p class="form-error" role="alert">${t(s.lang, s.careerError)}</p>${button(t(s.lang, "retry"), "reload-career-options", "secondary")}` : "";
  return `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form" role="dialog" aria-modal="true" aria-labelledby="career-form-title">${dialogCloseButton(s, "cancel-career-form", s.careerBusy)}<h2 id="career-form-title">${t(s.lang, "careerAddDecision")}</h2><p>${h(`${employee.firstName || ""} ${employee.lastName || ""}`.trim())} · <bdi dir="ltr">${h(employee.employeeNumber)}</bdi></p>
    ${noOptions ? `<p class="help-text" role="status">${t(s.lang, "careerOptionsEmpty")}</p>` : ""}${optionsError}
    <form id="career-event-form" novalidate><div class="field"><label for="career-type">${t(s.lang, "careerEventType")}</label><select id="career-type" name="type">${types.map(type => `<option value="${type}" ${draft.type === type ? "selected" : ""}>${t(s.lang, `careerEvent_${type}`)}</option>`).join("")}</select></div>
    <div class="form-grid"><div class="field"><label for="career-effective-date">${t(s.lang, "careerEffectiveDate")} <span class="required-mark">*</span></label><input id="career-effective-date" name="effectiveDate" type="date" min="${h(latestDate)}" max="${h(today())}" value="${h(draft.effectiveDate || "")}" required></div><div class="field"><label for="career-decision-number">${t(s.lang, "careerDecisionReference")} <span class="required-mark">*</span></label><input id="career-decision-number" name="decisionNumber" type="text" maxlength="100" value="${h(draft.decisionNumber || "")}" required></div><div class="field"><label for="career-decision-date">${t(s.lang, "careerDecisionDate")} <span class="required-mark">*</span></label><input id="career-decision-date" name="decisionDate" type="date" max="${h(today())}" value="${h(draft.decisionDate || "")}" required></div></div>
    ${select("directionId", "careerDirection", "directions", employee.direction)}${select("positionId", "careerPosition", "positions", employee.position)}${select("gradeId", "careerGrade", "grades", employee.grade)}
    <div class="field"><label for="career-description">${t(s.lang, "description")}</label><textarea id="career-description" name="description" rows="3" maxlength="1000">${h(draft.description || "")}</textarea></div>
    <p class="help-text">${t(s.lang, "careerImmediateNote")}</p>${s.careerError && s.careerError !== "careerOptionsUnavailable" ? `<p class="form-error" role="alert">${t(s.lang, s.careerError)}</p>` : ""}<div class="button-row"><button type="submit" class="button button--primary" ${s.careerBusy ? "disabled" : ""}>${t(s.lang, "review")}</button>${button(t(s.lang, "cancel"), "cancel-career-form", "secondary", s.careerBusy ? "disabled" : "")}</div></form></section></div>`;
}

function dossier(s, employee) {
  const name = `${employee.firstName || ""} ${employee.lastName || ""}`.trim();
  const overview = card(`<div class="card-heading career-record-heading"><h2>${h(name || "—")}</h2><span><bdi dir="ltr">${h(employee.employeeNumber || "—")}</bdi></span></div>${detailGrid([
    [t(s.lang, "careerRecruitmentDate"), careerDate(s, employee.recruitmentDate)],
    [t(s.lang, "careerGrade"), h(relationName(s, employee.grade) || "—")],
    [t(s.lang, "careerPosition"), h(relationName(s, employee.position) || "—")],
    [t(s.lang, "careerDirection"), h(relationName(s, employee.direction) || "—")],
    [t(s.lang, "employmentStatus"), h(statusName(s, employee.employmentStatus))]
  ])}`);
  const history = card(`<h2 class="section-title">${t(s.lang, "careerTimelineTitle")}</h2>${timeline(s, employee)}`);
  const error = s.careerError ? `<p class="form-error" role="alert">${t(s.lang, s.careerError)}</p>${button(t(s.lang, "retry"), "reload-careers", "secondary")}` : "";
  return pageHeading(t(s.lang, "careerDossierTitle"), t(s.lang, "careerRecordLiveIntro"), `${button(t(s.lang, "careerBack"), "career-back", "secondary")}${button(t(s.lang, "careerAddDecision"), "show-career-form")}`) +
    `${error}<div class="layout-stack">${overview}${history}</div>${eventForm(s, employee)}`;
}

export function careers(s) {
  if (!canUseCareer(s) || (s.page !== "careers" && s.careerSectionMode !== "dossier")) return pageHeading(t(s.lang, "careerTitle")) + card(`<p class="notice" role="alert">${t(s.lang, "careerAccessDenied")}</p>`);
  if (s.careerSelectedEmployeeId !== null) {
    if (s.careerDetailLoading || (!s.careerDetail && !s.careerError)) return pageHeading(t(s.lang, "careerDossierTitle")) + card(`<p role="status">${t(s.lang, "employeeDossierLoading")}</p>`);
    if (s.careerError && !s.careerDetail) return pageHeading(t(s.lang, "careerDossierTitle"), "", button(t(s.lang, "careerBack"), "career-back", "secondary")) + card(`<p class="form-error" role="alert">${t(s.lang, s.careerError)}</p>${button(t(s.lang, "retry"), "reload-careers", "secondary")}`);
    return s.careerDetail ? dossier(s, s.careerDetail) : "";
  }
  const heading = pageHeading(t(s.lang, "careerTitle"), t(s.lang, "careerLiveIntro"), button(t(s.lang, "reload"), "reload-careers", "secondary"));
  if (s.careerLoading) return heading + card(`<p role="status">${t(s.lang, "careerListLoading")}</p>`);
  if (s.careerError) return heading + card(`<p class="form-error" role="alert">${t(s.lang, s.careerError)}</p>${button(t(s.lang, "retry"), "reload-careers", "secondary")}`);
  return heading + card(`<p class="help-text">${h(registryCopy(s, "registrySource"))}</p><form class="filters" id="career-search-form">
    <div class="field field--search"><label for="career-search">${t(s.lang, "careerSearchLabel")}</label><input class="filter-input" id="career-search" type="search" maxlength="100" value="${h(s.careerSearch || "")}" placeholder="${h(t(s.lang, "careerSearchPlaceholder"))}"></div>
    <div class="field"><label for="career-name-filter">${h(registryCopy(s, "nameFilter"))}</label><input class="filter-input" id="career-name-filter" type="search" maxlength="100" value="${h(s.careerNameFilter || "")}"></div>
    <div class="field"><label for="career-code-filter">${h(registryCopy(s, "internalCode"))}</label><input class="filter-input" id="career-code-filter" type="search" maxlength="64" value="${h(s.careerCodeFilter || "")}"></div>
    <div class="field"><label for="career-status-filter">${h(registryCopy(s, "statusFilter"))}</label><select id="career-status-filter"><option value="">${h(registryCopy(s, "allStatuses"))}</option>${["ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"].map(status => `<option value="${status}" ${s.careerStatusFilter === status ? "selected" : ""}>${h(statusName(s, status))}</option>`).join("")}</select></div>
    <button class="button button--secondary" type="submit">${t(s.lang, "search")}</button><button class="button button--secondary" type="button" data-action="career-reset-filters">${s.lang === "ar" ? "مسح المرشحات" : s.lang === "en" ? "Clear filters" : "Effacer les filtres"}</button>
  </form><div id="career-results">${results(s)}</div>`);
}
