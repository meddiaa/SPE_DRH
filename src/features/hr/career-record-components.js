import { dialogCloseButton, h } from "../../ui/components.js";
import { t } from "../../shared/i18n.js";
import { careerExportErrorView } from "./career-export-components.js";

const copy = {
  fr: { save: "Enregistrer dans le dossier", saving: "Enregistrement…", confirm: "Confirmer l’enregistrement", cancel: "Annuler", explanation: "Vous allez enregistrer", civil: "l’état civil", initial: "la situation initiale", current: "la situation actuelle", inRecord: "dans le dossier de carrière de", newEmployee: "le nouvel agent", reason: "Motif de la modification", reasonRequired: "Indiquez le motif de la modification.", refresh: "La version a changé. Actualisez le dossier avant de réessayer.", invalid: "Certains champs doivent être vérifiés.", unavailable: "Le dossier n’a pas pu être enregistré.", choose: "Choisir un agent avec un état civil enregistré", code: "Code interne", open: "Choisir", noEmployees: "Aucun dossier d’état civil disponible.", saved: "Le dossier a été enregistré.", search: "Rechercher", previous: "Précédent", next: "Suivant" },
  en: { save: "Save to employee record", saving: "Saving…", confirm: "Confirm save", cancel: "Cancel", explanation: "This will save", civil: "civil status", initial: "initial administrative status", current: "current administrative status", inRecord: "to the career record for", newEmployee: "the new employee", reason: "Reason for this change", reasonRequired: "Enter a reason for this change.", refresh: "The record version changed. Refresh it before trying again.", invalid: "Some fields need to be checked.", unavailable: "The record could not be saved.", choose: "Choose an employee with a saved civil record", code: "Internal code", open: "Choose", noEmployees: "No civil records are available.", saved: "The record was saved.", search: "Search", previous: "Previous", next: "Next" },
  ar: { save: "حفظ في ملف الموظف", saving: "جارٍ الحفظ…", confirm: "تأكيد الحفظ", cancel: "إلغاء", explanation: "سيتم حفظ", civil: "الحالة المدنية", initial: "الوضعية الإدارية الأولية", current: "الوضعية الإدارية الحالية", inRecord: "في الملف المهني للموظف", newEmployee: "الجديد", reason: "سبب التعديل", reasonRequired: "أدخل سبب التعديل.", refresh: "تغير إصدار السجل. حدّث الملف قبل إعادة المحاولة.", invalid: "يجب التحقق من بعض الحقول.", unavailable: "تعذر حفظ السجل.", choose: "اختر موظفاً لديه حالة مدنية محفوظة", code: "الرمز الداخلي", open: "اختيار", noEmployees: "لا توجد حالات مدنية متاحة.", saved: "تم حفظ السجل.", search: "بحث", previous: "السابق", next: "التالي" }
};
const language = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
export const careerRecordText = (state, key) => copy[language(state)][key];

export function careerRecordError(state) {
  const key = state.careerRecordError;
  if (!key) return "";
  const copyKey = ({ careerRecordReasonRequired: "reasonRequired", careerRecordRefresh: "refresh", careerRecordInvalid: "invalid", careerRecordUnavailable: "unavailable" })[key];
  return `<p class="form-error" role="alert">${h(careerRecordText(state, copyKey) || careerRecordText(state, "unavailable"))}</p>`;
}

export function careerRecordActions(state) {
  if (state.presentationMode || state.careerRecordChoosingEmployee) return "";
  const save = state.careerRecordConfirm ? "" : `<button type="button" class="button button--primary" data-action="career-record-save"${state.careerRecordBusy || state.careerRecordError === "careerRecordRefresh" ? " disabled" : ""}>${h(careerRecordText(state, "save"))}</button>`;
  const pageIsCivil = state.page === "careerCivilStatus";
  const draft = pageIsCivil ? state.civilStatusDraft : state.careerAdministrativeDraft;
  const employeeName = pageIsCivil
    ? `${draft?.firstNameLatin || draft?.firstNameAr || ""} ${draft?.familyNameLatin || draft?.familyNameAr || ""}`.trim()
    : `${draft?.firstName || ""} ${draft?.familyName || ""}`.trim();
  const target = employeeName || careerRecordText(state, "newEmployee");
  const sectionKey = state.page === "careerCivilStatus" ? "civil" : state.page === "careerInitialSituation" ? "initial" : "current";
  const confirmation = state.careerRecordConfirm ? `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form" role="dialog" aria-modal="true" aria-labelledby="career-record-confirm-title">${dialogCloseButton(state, "career-record-cancel-save", state.careerRecordBusy)}<h2 id="career-record-confirm-title">${h(careerRecordText(state, "confirm"))}</h2><p>${h(careerRecordText(state, "explanation"))} <bdi dir="auto">${h(careerRecordText(state, sectionKey))}</bdi> ${h(careerRecordText(state, "inRecord"))} <bdi dir="auto">${h(target)}</bdi>.</p>${state.careerRecordVersion > 0 ? `<div class="field"><label for="career-record-reason">${h(careerRecordText(state, "reason"))}</label><textarea id="career-record-reason" minlength="5" maxlength="500" required>${h(state.careerRecordReason || "")}</textarea></div>` : ""}${careerRecordError(state)}<div class="button-row"><button type="button" class="button button--secondary" data-action="career-record-cancel-save"${state.careerRecordBusy ? " disabled" : ""}>${h(careerRecordText(state, "cancel"))}</button><button type="button" class="button button--primary" data-action="career-record-confirm-save"${state.careerRecordBusy ? " disabled" : ""}>${h(state.careerRecordBusy ? careerRecordText(state, "saving") : careerRecordText(state, "confirm"))}</button></div></section></div>` : "";
  return `${save}${confirmation}`;
}

export function careerCivilEmployeeChoices(state) {
  const rows = (state.careerEmployees || []).map(employee => `<tr><td>${h(`${employee.firstName || ""} ${employee.lastName || ""}`.trim())}</td><td><bdi dir="ltr">${h(employee.internalCode || "—")}</bdi></td><td><button type="button" class="text-button" data-action="career-record-choose-employee" data-employee-id="${h(employee.id)}"${state.careerRecordBusy ? " disabled" : ""}>${h(careerRecordText(state, "open"))}</button></td></tr>`).join("");
  const page = Number(state.careerChoosePage) || 1;
  const last = Math.ceil((Number(state.careerChooseTotal) || 0) / (Number(state.careerChoosePageSize) || 25));
  const pager = last > 1 ? `<div class="button-row">${page > 1 ? `<button type="button" class="button button--secondary" data-action="career-record-choice-page" data-page="${page - 1}">${h(careerRecordText(state, "previous"))}</button>` : ""}<span>${page} / ${last}</span>${page < last ? `<button type="button" class="button button--primary" data-action="career-record-choice-page" data-page="${page + 1}">${h(careerRecordText(state, "next"))}</button>` : ""}</div>` : "";
  return `<h2>${h(careerRecordText(state, "choose"))}</h2><form class="filters" id="career-civil-choice-search"><div class="field field--search"><label for="career-civil-choice-q">${h(careerRecordText(state, "search"))}</label><input id="career-civil-choice-q" type="search" maxlength="100" value="${h(state.careerChooseSearch || "")}"></div><button type="submit" class="button button--secondary">${h(careerRecordText(state, "search"))}</button></form>${careerRecordError(state)}${state.careerLoading ? `<p role="status">${h(careerRecordText(state, "saving"))}</p>` : rows ? `<div class="table-wrap"><table><thead><tr><th>${h(state.lang === "ar" ? "الموظف" : state.lang === "en" ? "Employee" : "Agent")}</th><th>${h(careerRecordText(state, "code"))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${pager}` : `<p class="empty-state">${h(careerRecordText(state, "noEmployees"))}</p>`}<div class="button-row"><button type="button" class="button button--secondary" data-action="administrative-status-close"${state.careerRecordBusy ? " disabled" : ""}>${h(state.lang === "ar" ? "إغلاق" : state.lang === "en" ? "Close" : "Fermer")}</button></div>`;
}

const linkedSections = [
  ["civil", "careerCivilStatus"], ["initial", "careerInitialSituation"], ["current", "careerCurrentSituation"]
];
export function careerRecordLinks(state) {
  if (!state.careerRecords || !state.careerSelectedEmployeeId) return "";
  const labels = {
    fr: { empty: "À compléter", saved: "Enregistré", current: "Vous êtes ici" },
    en: { empty: "To complete", saved: "Saved", current: "Current section" },
    ar: { empty: "يُرجى الاستكمال", saved: "محفوظ", current: "القسم الحالي" }
  }[language(state)];
  const links = linkedSections.map(([section, page]) => {
    const record = state.careerRecords[section];
    const saved = Number(record?.version) > 0;
    const status = saved ? labels.saved : labels.empty;
    const active = state.page === page;
    return `<button type="button" class="career-record-link" data-action="career-record-link" data-page="${h(page)}" data-employee-id="${h(state.careerSelectedEmployeeId)}"${active ? ' aria-current="page"' : ""}${active || state.careerRecordBusy ? " disabled" : ""}><span class="career-record-link__title">${h(t(language(state), page))}</span><span class="career-record-link__meta"><span class="career-record-link__status career-record-link__status--${saved ? "saved" : "empty"}">${h(status)}</span>${active ? `<span class="career-record-link__current">${h(labels.current)}</span>` : ""}</span></button>`;
  }).join("");
  const title = state.lang === "ar" ? "السجلات المرتبطة" : state.lang === "en" ? "Linked records" : "Enregistrements liés";
  return `<section class="civil-status-group career-record-panel" aria-labelledby="career-record-links-title"><h2 class="section-title" id="career-record-links-title">${h(title)}</h2><nav class="career-record-links" aria-label="${h(title)}">${links}</nav>${careerExportErrorView(state)}</section>`;
}
