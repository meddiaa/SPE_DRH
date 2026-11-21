import { hasPermission } from "../../app/access.js";
import { t } from "../../shared/i18n.js";
import { card, h, pageHeading } from "../../ui/components.js";
import {
  careerFormField,
  careerFormProgress,
  careerReviewGroups
} from "./career-form-components.js";
import { civilStatusFields, civilStatusGroups } from "./civil-status-fields.js";
import { civilRegistryLegacyGeography, civilRegistryRequired } from "./civil-status-controller.js";
import { careerRecordActions, careerRecordError, careerRecordLinks, careerRecordText } from "./career-record-components.js";
import { careerPrintButton } from "./career-export-components.js";

const copy = {
  fr: {
    intro: "Consultez les données d’état civil associées au dossier de carrière.",
    notice: "Cet aperçu n’est pas enregistré.",
    review: "Vérifier le formulaire", edit: "Modifier", close: "Fermer", back: "Retour", next: "Suivant",
    lookup: "Vérifier le NIN",
    lookupPrompt: "Vérifiez le NIN dans le registre de l’état civil.",
    lookupRequired: "Vérifiez le NIN dans le registre de l’état civil pour continuer.",
    lookupInvalid: "Saisissez un NIN de 18 chiffres.",
    lookupPending: "Vérification dans le registre de l’état civil…",
    lookupVerified: "Identité vérifiée dans le registre de l’état civil.",
    lookupNotFound: "Aucun dossier d’état civil ne correspond à ce NIN.",
    lookupUnavailable: "La vérification de l’état civil est indisponible. Réessayez dans un moment.",
    accessDenied: "Accès réservé aux ressources humaines autorisées."
  },
  en: {
    intro: "Review the civil status details associated with the career record.",
    notice: "This preview is not saved.",
    review: "Review form", edit: "Edit", close: "Close", back: "Back", next: "Next",
    lookup: "Verify NIN",
    lookupPrompt: "Verify the NIN in the civil registry.",
    lookupRequired: "Verify the NIN in the civil registry to continue.",
    lookupInvalid: "Enter an 18-digit NIN.",
    lookupPending: "Checking the civil registry…",
    lookupVerified: "Identity verified in the civil registry.",
    lookupNotFound: "No civil registry record matches this NIN.",
    lookupUnavailable: "Civil registry verification is unavailable. Try again shortly.",
    accessDenied: "Access is limited to authorized HR staff."
  },
  ar: {
    intro: "راجع بيانات الحالة المدنية المرتبطة بملف المسار المهني.",
    notice: "هذه المعاينة غير محفوظة.",
    review: "مراجعة النموذج", edit: "تعديل", close: "إغلاق", back: "رجوع", next: "التالي",
    lookup: "التحقق من رقم التعريف الوطني",
    lookupPrompt: "تحقق من رقم التعريف الوطني في سجل الحالة المدنية.",
    lookupRequired: "تحقق من رقم التعريف الوطني في سجل الحالة المدنية للمتابعة.",
    lookupInvalid: "أدخل رقم تعريف وطني يتكون من 18 رقماً.",
    lookupPending: "جارٍ التحقق في سجل الحالة المدنية…",
    lookupVerified: "تم التحقق من الهوية في سجل الحالة المدنية.",
    lookupNotFound: "لا يوجد قيد في سجل الحالة المدنية يطابق رقم التعريف الوطني المدخل.",
    lookupUnavailable: "التحقق من الحالة المدنية غير متاح. حاول مجدداً بعد قليل.",
    accessDenied: "الوصول مخصص لموظفي الموارد البشرية المخولين."
  }
};

const language = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
const localized = (state, key) => copy[language(state)][key];
const steps = civilStatusGroups.slice(0, 5);
const stepFor = state => Number.isInteger(state.civilStatusStep) && state.civilStatusStep >= 1 && state.civilStatusStep <= steps.length
  ? state.civilStatusStep
  : 1;

function registryLookup(state) {
  const status = state.civilStatusRegistry?.status;
  const message = {
    required: "lookupRequired", invalid: "lookupInvalid", pending: "lookupPending", verified: "lookupVerified",
    notFound: "lookupNotFound", unavailable: "lookupUnavailable"
  }[status] || "lookupPrompt";
  const error = ["required", "invalid", "notFound", "unavailable"].includes(status);
  const role = error ? ' role="alert"' : status ? ' role="status"' : "";
  const lookupButton = status !== "verified" ? `<button type="button" class="button button--secondary" data-action="civil-status-registry-lookup" aria-describedby="civil-status-registry-feedback"${status === "pending" ? " disabled" : ""}>${h(localized(state, "lookup"))}</button>` : "";
  return `<div class="field">${lookupButton}<p id="civil-status-registry-feedback" class="${error ? "form-error" : "help-text"}"${role}>${h(localized(state, message))}</p></div>`;
}

function registryBirthFields(group, legacyData) {
  return [...group.fields.filter(name => !civilRegistryLegacyGeography.includes(name) || legacyData?.[name]), "birthRegistryCommuneCode"];
}

function form(state) {
  const step = stepFor(state);
  const group = steps[step - 1];
  const fieldsByName = new Map(civilStatusFields.map(field => [field.name, field]));
  const renderField = name => careerFormField(state, fieldsByName.get(name), state.civilStatusDraft, "civil-status");
  const registry = civilRegistryRequired(state);
  const lookup = registry && group.id === "identity";
  const names = lookup ? group.fields.filter(name => name !== "nin") : registry && group.id === "birth" ? registryBirthFields(group) : group.fields;
  const fields = `${lookup ? renderField("nin") + registryLookup(state) : ""}${names.map(renderField).join("")}`;
  const lookupBusy = lookup && state.civilStatusRegistry?.status === "pending";
  const error = state.civilStatusError ? `<p class="form-error" role="alert">${h(t(state.lang, state.civilStatusError))}</p>` : "";
  const back = step > 1
    ? `<button type="button" class="button button--secondary" data-action="civil-status-back">${h(localized(state, "back"))}</button>`
    : "";
  const nextLabel = step === steps.length ? localized(state, "review") : localized(state, "next");
  const notice = state.presentationMode ? localized(state, "notice") : careerRecordText(state, "save");
  return `${pageHeading(t(state.lang, "careerCivilStatus"), localized(state, "intro"))}${card(`${careerFormProgress(state, steps, step)}<p class="notice" role="note">${h(notice)}</p>${careerRecordLinks(state)}${error}${careerRecordError(state)}<form id="civil-status-form" novalidate><section class="civil-status-group" aria-labelledby="civil-status-active-group"><h2 class="section-title" id="civil-status-active-group">${h(group.title[language(state)])}</h2><div class="form-grid">${fields}</div></section><div class="button-row">${back}<button type="submit" class="button button--primary" data-action="civil-status-next"${lookupBusy ? " disabled" : ""}>${h(nextLabel)}</button><button type="button" class="button button--secondary" data-action="civil-status-close">${h(localized(state, "close"))}</button>${careerPrintButton(state)}</div></form>`, "civil-status-card")}`;
}

function review(state) {
  const editActions = steps.map((group, index) => `<button type="button" class="text-button" data-action="civil-status-edit" data-step="${index + 1}" aria-label="${h(`${localized(state, "edit")} ${group.title[language(state)]}`)}">${h(localized(state, "edit"))}: ${h(group.title[language(state)])}</button>`).join("");
  const notice = state.presentationMode ? localized(state, "notice") : careerRecordText(state, "save");
  const groups = civilRegistryRequired(state) ? civilStatusGroups.map(group => group.id === "birth"
    ? { ...group, fields: registryBirthFields(group, state.civilStatusDraft) } : group) : civilStatusGroups;
  return `${pageHeading(t(state.lang, "careerCivilStatus"), localized(state, "intro"))}${card(`${careerFormProgress(state, steps, steps.length, true)}<p class="notice" role="note">${h(notice)}</p>${careerRecordLinks(state)}${careerRecordError(state)}${careerReviewGroups(state, civilStatusFields, groups, state.civilStatusDraft)}<div class="button-row">${editActions}<button type="button" class="button button--secondary" data-action="civil-status-back">${h(localized(state, "back"))}</button><button type="button" class="button button--secondary" data-action="civil-status-close">${h(localized(state, "close"))}</button>${careerRecordActions(state)}</div>`, "civil-status-card")}`;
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
