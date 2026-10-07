import { dialogCloseButton, h } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";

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
  if (state.presentationMode || state.careerInspectionMode || state.careerRecordChoosingEmployee) return "";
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
  const pager = last > 1 ? `<div class="button-row">${page > 1 ? `<button type="button" class="button button--secondary" data-action="career-record-choice-page" data-page="${page - 1}">${h(careerRecordText(state, "previous"))}</button>` : ""}<span>${page} / ${last}</span>${page < last ? `<button type="button" class="button button--secondary" data-action="career-record-choice-page" data-page="${page + 1}">${h(careerRecordText(state, "next"))}</button>` : ""}</div>` : "";
  return `<h2>${h(careerRecordText(state, "choose"))}</h2><form class="filters" id="career-civil-choice-search"><div class="field field--search"><label for="career-civil-choice-q">${h(careerRecordText(state, "search"))}</label><input id="career-civil-choice-q" type="search" maxlength="100" value="${h(state.careerChooseSearch || "")}"></div><button type="submit" class="button button--secondary">${h(careerRecordText(state, "search"))}</button></form>${careerRecordError(state)}${state.careerLoading ? `<p role="status">${h(careerRecordText(state, "saving"))}</p>` : rows ? `<div class="table-wrap"><table><thead><tr><th>${h(state.lang === "ar" ? "الموظف" : state.lang === "en" ? "Employee" : "Agent")}</th><th>${h(careerRecordText(state, "code"))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${pager}` : `<p class="empty-state">${h(careerRecordText(state, "noEmployees"))}</p>`}<div class="button-row"><button type="button" class="button button--secondary" data-action="administrative-status-close"${state.careerRecordBusy ? " disabled" : ""}>${h(state.lang === "ar" ? "إغلاق" : state.lang === "en" ? "Close" : "Fermer")}</button></div>`;
}

const linkedSections = [
  ["civil", "careerCivilStatus"], ["initial", "careerInitialSituation"], ["current", "careerCurrentSituation"]
];
export function careerRecordLinks(state) {
  if (!state.careerRecords || !state.careerSelectedEmployeeId) return "";
  const labels = {
    fr: { civil: "État civil", initial: "Situation initiale", current: "Situation actuelle", empty: "Aucun enregistrement", saved: "Enregistré", history: "Historique des versions", previous: "Précédent", next: "Suivant", reason: "Motif" },
    en: { civil: "Civil status", initial: "Initial status", current: "Current status", empty: "No saved record", saved: "Saved", history: "Version history", previous: "Previous", next: "Next", reason: "Reason" },
    ar: { civil: "الحالة المدنية", initial: "الوضعية الأولية", current: "الوضعية الحالية", empty: "لا يوجد سجل محفوظ", saved: "محفوظ", history: "سجل الإصدارات", previous: "السابق", next: "التالي", reason: "السبب" }
  }[language(state)];
  const buttons = linkedSections.map(([section, page]) => {
    const record = state.careerRecords[section];
    const version = Number(record?.version) || 0;
    const status = version ? `${labels.saved} · v${version}` : labels.empty;
    const active = state.page === page;
    return `<button type="button" class="button button--secondary" data-action="career-record-link" data-page="${h(page)}" data-employee-id="${h(state.careerSelectedEmployeeId)}"${active || state.careerRecordBusy ? " disabled" : ""}>${h(labels[section])} · ${h(status)}</button>`;
  }).join("");
  const canViewHistory = hasPermission(state, "history.view");
  const historyButton = canViewHistory ? `<button type="button" class="text-button" data-action="career-record-history">${h(labels.history)}</button>` : "";
  const historyPage = Number(state.careerRecordHistoryPage) || 1;
  const historyLast = Math.ceil((Number(state.careerRecordHistoryTotal) || 0) / (Number(state.careerRecordHistoryPageSize) || 100));
  const historyPager = historyLast > 1 ? `<div class="button-row">${historyPage > 1 ? `<button type="button" class="button button--secondary" data-action="career-record-history-page" data-page="${historyPage - 1}">${h(labels.previous)}</button>` : ""}<span>${historyPage} / ${historyLast}</span>${historyPage < historyLast ? `<button type="button" class="button button--secondary" data-action="career-record-history-page" data-page="${historyPage + 1}">${h(labels.next)}</button>` : ""}</div>` : "";
  let history = "";
  if (state.careerRecordHistoryOpen) {
    let contents = `<p role="status">${h(careerRecordText(state, "saving"))}</p>`;
    if (!state.careerRecordHistoryLoading && state.careerRecordHistoryError) {
      contents = careerRecordError({ ...state, careerRecordError: state.careerRecordHistoryError });
    } else if (!state.careerRecordHistoryLoading) {
      const rows = (state.careerRecordHistory || []).map(item => {
        const sectionName = labels[item.section] || item.section || "";
        const actor = item.updatedBy ? ` · ${h(item.updatedBy)}` : "";
        const reason = item.reason ? ` · ${h(labels.reason)}: ${h(item.reason)}` : "";
        return `<li>${h(sectionName)} · v${h(item.version)} · ${h(item.updatedAt || "")}${actor}${reason}</li>`;
      }).join("");
      contents = `<ol>${rows}</ol>${historyPager}`;
    }
    history = `<section class="civil-status-group"><h2 class="section-title">${h(labels.history)}</h2>${contents}</section>`;
  }
  return `<section class="civil-status-group"><h2 class="section-title">${h(state.lang === "ar" ? "السجلات المرتبطة" : state.lang === "en" ? "Linked records" : "Enregistrements liés")}</h2><div class="button-row">${buttons}${historyButton}</div>${history}</section>`;
}
