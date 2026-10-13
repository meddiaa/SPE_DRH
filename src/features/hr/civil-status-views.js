import { hasPermission } from "../../app/access.js";
import { t } from "../../shared/i18n.js";
import { card, h, pageHeading } from "../../ui/components.js";
import {
  careerFormField,
  careerFormProgress,
  careerReviewGroups
} from "./career-form-components.js";
import { civilStatusFields, civilStatusGroups } from "./civil-status-fields.js";
import { careerRecordActions, careerRecordError, careerRecordLinks, careerRecordText } from "./career-record-components.js";
import { careerPrintButton } from "./career-export-components.js";

const copy = {
  fr: {
    intro: "Consultez les données d’état civil associées au dossier de carrière.",
    notice: "Cet aperçu n’est pas enregistré.",
    review: "Vérifier le formulaire", edit: "Modifier", close: "Fermer", back: "Retour", next: "Suivant",
    accessDenied: "Accès réservé aux ressources humaines autorisées."
  },
  en: {
    intro: "Review the civil status details associated with the career record.",
    notice: "This preview is not saved.",
    review: "Review form", edit: "Edit", close: "Close", back: "Back", next: "Next",
    accessDenied: "Access is limited to authorized HR staff."
  },
  ar: {
    intro: "راجع بيانات الحالة المدنية المرتبطة بملف المسار المهني.",
    notice: "هذه المعاينة غير محفوظة.",
    review: "مراجعة النموذج", edit: "تعديل", close: "إغلاق", back: "رجوع", next: "التالي",
    accessDenied: "الوصول مخصص لموظفي الموارد البشرية المخولين."
  }
};

const language = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
const localized = (state, key) => copy[language(state)][key];
const steps = civilStatusGroups.slice(0, 5);
const stepFor = state => Number.isInteger(state.civilStatusStep) && state.civilStatusStep >= 1 && state.civilStatusStep <= steps.length
  ? state.civilStatusStep
  : 1;

function form(state) {
  const step = stepFor(state);
  const group = steps[step - 1];
  const fieldsByName = new Map(civilStatusFields.map(field => [field.name, field]));
  const fields = group.fields.map(name => careerFormField(state, fieldsByName.get(name), state.civilStatusDraft, "civil-status")).join("");
  const error = state.civilStatusError ? `<p class="form-error" role="alert">${h(t(state.lang, state.civilStatusError))}</p>` : "";
  const back = step > 1
    ? `<button type="button" class="button button--secondary" data-action="civil-status-back">${h(localized(state, "back"))}</button>`
    : "";
  const nextLabel = step === steps.length ? localized(state, "review") : localized(state, "next");
  const notice = state.presentationMode ? localized(state, "notice") : careerRecordText(state, "save");
  return `${pageHeading(t(state.lang, "careerCivilStatus"), localized(state, "intro"))}${card(`${careerFormProgress(state, steps, step)}<p class="notice" role="note">${h(notice)}</p>${careerRecordLinks(state)}${error}${careerRecordError(state)}<form id="civil-status-form" novalidate><section class="civil-status-group" aria-labelledby="civil-status-active-group"><h2 class="section-title" id="civil-status-active-group">${h(group.title[language(state)])}</h2><div class="form-grid">${fields}</div></section><div class="button-row">${back}<button type="submit" class="button button--primary" data-action="civil-status-next">${h(nextLabel)}</button><button type="button" class="button button--secondary" data-action="civil-status-close">${h(localized(state, "close"))}</button>${careerPrintButton(state)}</div></form>`, "civil-status-card")}`;
}

function review(state) {
  const editActions = steps.map((group, index) => `<button type="button" class="text-button" data-action="civil-status-edit" data-step="${index + 1}" aria-label="${h(`${localized(state, "edit")} ${group.title[language(state)]}`)}">${h(localized(state, "edit"))}: ${h(group.title[language(state)])}</button>`).join("");
  const notice = state.presentationMode ? localized(state, "notice") : careerRecordText(state, "save");
  return `${pageHeading(t(state.lang, "careerCivilStatus"), localized(state, "intro"))}${card(`${careerFormProgress(state, steps, steps.length, true)}<p class="notice" role="note">${h(notice)}</p>${careerRecordLinks(state)}${careerRecordError(state)}${careerReviewGroups(state, civilStatusFields, civilStatusGroups, state.civilStatusDraft)}<div class="button-row">${editActions}<button type="button" class="button button--secondary" data-action="civil-status-back">${h(localized(state, "back"))}</button><button type="button" class="button button--secondary" data-action="civil-status-close">${h(localized(state, "close"))}</button>${careerRecordActions(state)}</div>`, "civil-status-card")}`;
}

export function civilStatus(state) {
  if (!state.signedIn || state.role !== "hr" || state.page !== "careerCivilStatus" ||
    (state.careerSectionMode !== undefined && state.careerSectionMode !== "form") ||
    !hasPermission(state, "employees.manage")) {
    return `${pageHeading(t(state.lang, "careerCivilStatus"))}${card(`<p class="notice" role="alert">${h(localized(state, "accessDenied"))}</p>`)}`;
  }
  if (!state.presentationMode && state.careerRecordMode === "loading") {
    return `${pageHeading(t(state.lang, "careerCivilStatus"), localized(state, "intro"))}${card(`<p role="status">${h(t(state.lang, "employeeDossierLoading"))}</p>`, "civil-status-card")}`;
  }
  if (!state.presentationMode && state.careerRecordMode === "unavailable") {
    return `${pageHeading(t(state.lang, "careerCivilStatus"), localized(state, "intro"))}${card(`${careerRecordError(state)}<div class="button-row"><button type="button" class="button button--secondary" data-action="civil-status-close">${h(localized(state, "close"))}</button></div>`, "civil-status-card")}`;
  }
  return state.civilStatusPhase === "review" ? review(state) : form(state);
}
