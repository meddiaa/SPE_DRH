import { h } from "../../ui/components.js";
import { icon } from "../../ui/icons.js";
import { t } from "../../shared/i18n.js";

const labels = {
  fr: { title: "Recherche et filtres", search: "Recherche générale", name: "Nom complet", code: "Code interne", status: "Statut professionnel", all: "Tous les statuts", apply: "Appliquer les filtres", reset: "Réinitialiser les filtres", resetShort: "Réinitialiser" },
  en: { title: "Search and filters", search: "General search", name: "Full name", code: "Internal code", status: "Employment status", all: "All statuses", apply: "Apply filters", reset: "Reset filters", resetShort: "Reset" },
  ar: { title: "البحث والتصفية", search: "بحث عام", name: "الاسم الكامل", code: "الرمز الداخلي", status: "الحالة المهنية", all: "كل الحالات", apply: "تطبيق المرشحات", reset: "إعادة ضبط المرشحات", resetShort: "إعادة ضبط" }
};

// Keep the IDs and action shared by the authenticated and presentation controllers.
export function careerFilters(state, searchHint = "employeeSearchHint") {
  const lang = Object.hasOwn(labels, state.lang) ? state.lang : "fr";
  const copy = labels[lang];
  const statuses = ["ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"];
  return `<form class="career-filters" id="career-search-form"><fieldset class="career-filters__panel">
    <legend>${h(copy.title)}</legend>
    <div class="career-filters__fields">
      <div class="field"><label for="career-search">${h(copy.search)}</label><input class="filter-input" id="career-search" type="search" maxlength="100" value="${h(state.careerSearch || "")}" placeholder="${h(t(lang, searchHint))}"></div>
      <div class="field"><label for="career-name-filter">${h(copy.name)}</label><input class="filter-input" id="career-name-filter" type="search" maxlength="100" value="${h(state.careerNameFilter || "")}"></div>
      <div class="field"><label for="career-code-filter">${h(copy.code)}</label><input class="filter-input" id="career-code-filter" type="search" dir="ltr" maxlength="64" value="${h(state.careerCodeFilter || "")}"></div>
      <div class="field"><label for="career-status-filter">${h(copy.status)}</label><select class="filter-input" id="career-status-filter"><option value="">${h(copy.all)}</option>${statuses.map(status => `<option value="${status}"${state.careerStatusFilter === status ? " selected" : ""}>${h(t(lang, `employmentStatus_${status}`))}</option>`).join("")}</select></div>
    </div>
    <div class="career-filters__actions">
      <button class="button button--primary" type="submit" aria-label="${h(copy.apply)}" title="${h(copy.apply)}">${icon("search")}<span>${h(t(lang, "search"))}</span></button>
      <button class="button button--secondary" type="button" data-action="career-reset-filters" aria-label="${h(copy.reset)}" title="${h(copy.reset)}">${icon("reset")}<span>${h(copy.resetShort)}</span></button>
    </div>
  </fieldset></form>`;
}
