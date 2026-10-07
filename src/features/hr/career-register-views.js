import { hasPermission } from "../../app/access.js";
import { t } from "../../shared/i18n.js";
import { button, card, h, pageHeading } from "../../ui/components.js";
import { careerRegisterColumns } from "./career-register-fields.js";
import { civilStatusFields } from "./civil-status-fields.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";
import { resolveCivilStatusField } from "./civil-status-rules.js";

const copy = {
  fr: {
    storedSource: "Cette liste affiche uniquement les enregistrements sauvegardés de cette rubrique. Ouvrez un dossier pour consulter les détails.",
    intro: "Registre du personnel correspondant à cette rubrique.",
    source: "La liste reprend les agents disponibles dans l’annuaire du personnel. Les champs sont alignés sur la structure du classeur RH ; aucune ligne du classeur n’a été importée.",
    tableHint: "Faites défiler le tableau pour consulter les autres colonnes. Ouvrez un dossier pour voir tous ses détails.",
    add: "Nouveau dossier", open: "Ouvrir le dossier", search: "Rechercher", searchLabel: "Recherche", name: "Nom complet",
    code: "Code interne", status: "Statut professionnel", allStatuses: "Tous les statuts", loading: "Chargement des agents…",
    loadError: "La liste des agents n’est pas disponible.", noRecords: "Aucun agent à afficher.", noMatches: "Aucun agent ne correspond aux filtres.",
    previous: "Précédent", next: "Suivant", page: "Page", accessDenied: "Accès réservé aux ressources humaines autorisées.", savedVersion: "Enregistrement sauvegardé", saved: "Enregistré"
  },
  en: {
    storedSource: "This list shows only saved records in this section. Open a record to view its details.",
    intro: "Personnel register for this section.",
    source: "The list uses employee records available in the personnel directory. Its fields follow the HR workbook structure; no workbook rows have been imported.",
    tableHint: "Scroll across the table to see the other columns. Open a record to view all its details.",
    add: "New record", open: "Open employee record", search: "Search", searchLabel: "Search", name: "Full name",
    code: "Internal code", status: "Employment status", allStatuses: "All statuses", loading: "Loading employees…",
    loadError: "The employee list is unavailable.", noRecords: "There are no employees to display.", noMatches: "No employees match these filters.",
    previous: "Previous", next: "Next", page: "Page", accessDenied: "Access is limited to authorized HR staff.", savedVersion: "Saved record", saved: "Saved"
  },
  ar: {
    storedSource: "تعرض هذه القائمة السجلات المحفوظة في هذا القسم فقط. افتح السجل لعرض تفاصيله.",
    intro: "سجل الموظفين الخاص بهذا القسم.",
    source: "تعرض القائمة الموظفين المتاحين في دليل الموظفين. تتبع الحقول بنية مصنف الموارد البشرية؛ لم يتم استيراد أي صفوف من المصنف.",
    tableHint: "مرّر الجدول أفقياً للاطلاع على باقي الأعمدة. افتح الملف لعرض جميع تفاصيله.",
    add: "ملف جديد", open: "فتح ملف الموظف", search: "بحث", searchLabel: "بحث", name: "الاسم الكامل",
    code: "الرمز الداخلي", status: "الحالة المهنية", allStatuses: "كل الحالات", loading: "جارٍ تحميل الموظفين…",
    loadError: "قائمة الموظفين غير متاحة.", noRecords: "لا يوجد موظفون للعرض.", noMatches: "لا يوجد موظفون يطابقون عوامل التصفية.",
    previous: "السابق", next: "التالي", page: "الصفحة", accessDenied: "الوصول مخصص لموظفي الموارد البشرية المخولين.", savedVersion: "السجل المحفوظ", saved: "محفوظ"
  }
};

const sections = new Set(Object.keys(careerRegisterColumns));
const language = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
const text = (state, key) => copy[language(state)][key];
const displayValue = value => {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return String(value.name ?? value.title ?? value["fr"] ?? value["en"] ?? "—");
  return String(value);
};

function employeeValue(state, section, employee, column) {
  const raw = employee[column.property];
  const fields = section === "careerCivilStatus" ? civilStatusFields : administrativeStatusForms[section].fields;
  const original = fields.find(field => field.name === column.fieldKey) ?? civilStatusFields.find(field => field.name === column.fieldKey);
  const field = original && section === "careerCivilStatus" ? resolveCivilStatusField(original, employee) : original;
  return field?.options?.find(option => option.value === raw)?.label[language(state)] ?? raw;
}

function directoryTable(state, section, employees) {
  const lang = language(state);
  const columns = careerRegisterColumns[section];
  const headers = columns.map(column => column.label[lang]);
  const rows = employees.map(employee => {
    const cells = columns.map((column, index) => {
      const value = displayValue(employeeValue(state, section, employee, column));
      const formatted = ["internalCode", "nin", "socialSecurityNumber", "sequence", "recordId"].includes(column.key)
        ? `<bdi dir="ltr">${h(value)}</bdi>` : h(value);
      return `<td data-label="${h(headers[index])}">${formatted}</td>`;
    }).join("");
    const metadata = employee.sections?.[section] ?? employee.sections?.[section.replace("career", "").toLowerCase()] ?? {};
    const version = Number(metadata?.version ?? metadata?.recordVersion ?? employee.recordVersion) || 0;
    const status = version ? `${text(state, "saved")} · v${version}` : text(state, "saved");
    const fullName = `${employee.firstName || employee.firstNameLatin || ""} ${employee.lastName || employee.familyNameLatin || ""}`.trim();
    const context = [fullName, employee.employeeNumber].filter(Boolean).join(" · ");
    const savedVersion = version ? `<small>${h(status)}</small>` : "";
    return `<tr>${cells}<td class="table-actions career-register-action" data-label="${h(text(state, "open"))}"><button type="button" class="button button--secondary" data-action="career-open" data-employee-id="${h(employee.id)}" data-section="${h(section)}" aria-label="${h(`${text(state, "open")}: ${context}`)}">${h(text(state, "open"))}</button><small><bdi>${h(context)}</bdi></small>${savedVersion}</td></tr>`;
  }).join("");
  const label = t(state.lang, section);
  return `<p class="help-text career-register-hint" id="career-register-hint">${h(text(state, "tableHint"))}</p><div class="table-wrap career-register-scroll" tabindex="0" role="region" aria-label="${h(label)}" aria-describedby="career-register-hint"><table class="career-register-table"><thead><tr>${headers.map((label, index) => `<th scope="col" data-column="${columns[index].sourceColumn}">${h(label)}</th>`).join("")}<th scope="col">${h(text(state, "open"))}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function results(state, section) {
  if (state.careerLoading) return `<p role="status">${h(text(state, "loading"))}</p>`;
  if (state.careerError) return `<p class="form-error" role="alert">${h(t(state.lang, state.careerError) || text(state, "loadError"))}</p>${button(t(state.lang, "retry"), "reload-careers", "secondary")}`;
  const employees = Array.isArray(state.careerEmployees) ? state.careerEmployees : [];
  const total = Number.isFinite(state.careerTotal) ? state.careerTotal : employees.length;
  if (!total || !employees.length) {
    const hasFilters = [state.careerSearch, state.careerNameFilter, state.careerCodeFilter, state.careerStatusFilter]
      .some(value => String(value || "").trim());
    return `<div class="empty-state" role="status">${h(text(state, hasFilters ? "noMatches" : "noRecords"))}</div>`;
  }
  const page = Number.isInteger(state.careerPage) && state.careerPage > 0 ? state.careerPage : 1;
  const pageSize = Number.isInteger(state.careerPageSize) && state.careerPageSize > 0 ? state.careerPageSize : 20;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const range = t(state.lang, "employeeResultRange").replace("{start}", first).replace("{end}", last).replace("{total}", total);
  const previous = page > 1 ? button(h(text(state, "previous")), "career-page", "secondary", `data-page="${page - 1}"`) : "";
  const next = last < total ? button(h(text(state, "next")), "career-page", "secondary", `data-page="${page + 1}"`) : "";
  return `<p class="filter-count" role="status">${h(range)}</p>${directoryTable(state, section, employees)}<div class="pagination" aria-label="${h(t(state.lang, "employeePagination"))}">${previous}<span>${h(text(state, "page"))} ${page}</span>${next}</div>`;
}

function filters(state) {
  return `<form class="filters" id="career-search-form">
    <div class="field field--search"><label for="career-search">${h(text(state, "searchLabel"))}</label><input class="filter-input" id="career-search" type="search" maxlength="100" value="${h(state.careerSearch || "")}" placeholder="${h(t(state.lang, "employeeSearchHint"))}"></div>
    <div class="field"><label for="career-name-filter">${h(text(state, "name"))}</label><input class="filter-input" id="career-name-filter" type="search" maxlength="100" value="${h(state.careerNameFilter || "")}"></div>
    <div class="field"><label for="career-code-filter">${h(text(state, "code"))}</label><input class="filter-input" id="career-code-filter" type="search" maxlength="64" value="${h(state.careerCodeFilter || "")}"></div>
    <div class="field"><label for="career-status-filter">${h(text(state, "status"))}</label><select id="career-status-filter"><option value="">${h(text(state, "allStatuses"))}</option>${["ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"].map(status => `<option value="${status}" ${state.careerStatusFilter === status ? "selected" : ""}>${h(t(state.lang, `employmentStatus_${status}`))}</option>`).join("")}</select></div>
    <button class="button button--secondary" type="submit">${h(text(state, "search"))}</button>
    <button class="button button--secondary" type="button" data-action="career-reset-filters">${state.lang === "ar" ? "مسح المرشحات" : state.lang === "en" ? "Clear filters" : "Effacer les filtres"}</button>
  </form>`;
}

export function careerRegister(state) {
  const section = state.page;
  if (!sections.has(section) || !state.signedIn || state.role !== "hr" || !hasPermission(state, "employees.manage")) {
    return `${pageHeading(h(t(state.lang, section || "careers")))}${card(`<p class="notice" role="alert">${h(text(state, "accessDenied"))}</p>`)}`;
  }
  const title = h(t(state.lang, section));
  const add = button(h(text(state, "add")), "career-new-record", "primary", `data-section="${h(section)}"`);
  const saved = state.careerRecordSaved ? `<p class="notice" role="status">${h(state.lang === "ar" ? "تم حفظ السجل." : state.lang === "en" ? "The record was saved." : "Le dossier a été enregistré.")}</p>` : "";
  return `${pageHeading(title, h(text(state, "intro")), add)}${card(`${saved}<p class="help-text">${h(text(state, state.presentationMode ? "source" : "storedSource"))}</p>${filters(state)}<div id="career-results">${results(state, section)}</div>`)}`;
}
