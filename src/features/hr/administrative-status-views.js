import { hasPermission } from "../../app/access.js";
import { t } from "../../shared/i18n.js";
import { card, h, pageHeading } from "../../ui/components.js";
import { careerFormField, careerFormProgress, careerReviewGroups } from "./career-form-components.js";
import { administrativeStatusForms } from "./administrative-status-fields.js";
import { careerCivilEmployeeChoices, careerRecordActions, careerRecordError, careerRecordLinks, careerRecordText } from "./career-record-components.js";
import { careerPrintButton } from "./career-export-components.js";

const copy = {
  fr: {
    missingInitialStatus: "La situation administrative n’a pas été enregistrée dans ce dossier. Sélectionnez-la, puis terminez la vérification et confirmez l’enregistrement pour la conserver.",
    initialTitle: "Situation administrative au premier recrutement",
    currentTitle: "Situation administrative actuelle",
    initialIntro: "Aperçu du formulaire de situation administrative au premier recrutement.",
    currentIntro: "Aperçu du formulaire de situation administrative actuelle.",
    notice: "Cet aperçu reste temporaire et n’est pas enregistré.",
    review: "Vérifier le formulaire", edit: "Modifier", close: "Fermer", back: "Retour", next: "Suivant",
    accessDenied: "Accès réservé aux ressources humaines autorisées."
  },
  en: {
    missingInitialStatus: "Administrative status has not been saved in this record. Select it, then finish the review and confirm saving to keep it.",
    initialTitle: "Administrative status at initial recruitment",
    currentTitle: "Current administrative status",
    initialIntro: "Preview of the administrative status form at initial recruitment.",
    currentIntro: "Preview of the current administrative status form.",
    notice: "This preview is temporary and is not saved.",
    review: "Review form", edit: "Edit", close: "Close", back: "Back", next: "Next",
    accessDenied: "Access is limited to authorized HR staff."
  },
  ar: {
    missingInitialStatus: "لم تُحفظ الوضعية الإدارية في هذا الملف. اخترها، ثم أكمل المراجعة وأكد الحفظ للاحتفاظ بها.",
    initialTitle: "الوضعية الإدارية عند أول توظيف",
    currentTitle: "الوضعية الإدارية الحالية",
    initialIntro: "معاينة استمارة الوضعية الإدارية عند أول توظيف.",
    currentIntro: "معاينة استمارة الوضعية الإدارية الحالية.",
    notice: "هذه المعاينة مؤقتة ولا يتم حفظها.",
    review: "مراجعة الاستمارة", edit: "تعديل", close: "إغلاق", back: "رجوع", next: "التالي",
    accessDenied: "الوصول مخصص لموظفي الموارد البشرية المخولين."
  }
};

const language = state => ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
const text = (state, key) => copy[language(state)][key];
const stepsFor = form => form.groups;
const stepFor = (state, steps) => Number.isInteger(state.careerAdministrativeStep) &&
  state.careerAdministrativeStep >= 1 && state.careerAdministrativeStep <= steps.length
  ? state.careerAdministrativeStep : 1;

function heading(state, key) {
  const isInitial = key === "careerInitialSituation";
  return [text(state, isInitial ? "initialTitle" : "currentTitle"), text(state, isInitial ? "initialIntro" : "currentIntro")];
}

function formView(state, form, key) {
  const lang = language(state);
  const steps = stepsFor(form);
  const step = stepFor(state, steps);
  const group = steps[step - 1];
  const fields = new Map(form.fields.map(field => [field.name, field]));
  const groupFields = group.fields.map(name => fields.get(name)).filter(Boolean);
  const missingStatus = key === "careerInitialSituation" && !state.presentationMode && state.careerRecordVersion > 0 &&
    !state.careerAdministrativeDraft?.administrativeStatus && group.fields.includes("administrativeStatus")
    ? `<p class="notice" role="note" data-notice="initial-status-missing">${h(text(state, "missingInitialStatus"))}</p>` : "";
  const renderedFields = missingStatus + groupFields.map(field => careerFormField(state, field, state.careerAdministrativeDraft, "administrative-status")).join("");
  const error = state.careerAdministrativeError
    ? `<p class="form-error" role="alert">${h(t(state.lang, state.careerAdministrativeError))}</p>` : "";
  const [title, intro] = heading(state, key);
  if (state.careerRecordChoosingEmployee && !state.presentationMode) {
    return `${pageHeading(title, intro)}${card(careerCivilEmployeeChoices(state), "civil-status-card")}`;
  }
  const back = step > 1
    ? `<button type="button" class="button button--secondary" data-action="administrative-status-back">${h(text(state, "back"))}</button>` : "";
  const nextLabel = step === steps.length ? text(state, "review") : text(state, "next");
  const groupId = `administrative-status-group-${h(group.id)}`;
  const notice = state.presentationMode ? text(state, "notice") : careerRecordText(state, "save");
  return `${pageHeading(title, intro)}${card(`${careerFormProgress(state, steps, step)}<p class="notice" role="note">${h(notice)}</p>${careerRecordLinks(state)}${error}${careerRecordError(state)}<form id="administrative-status-form" novalidate><section class="civil-status-group" aria-labelledby="${groupId}"><h2 class="section-title" id="${groupId}">${h(group.title[lang])}</h2><div class="form-grid">${renderedFields}</div></section><div class="button-row">${back}<button type="submit" class="button button--primary" data-action="administrative-status-next">${h(nextLabel)}</button><button type="button" class="button button--secondary" data-action="administrative-status-close">${h(text(state, "close"))}</button>${careerPrintButton(state)}</div></form>`, "civil-status-card")}`;
}

function reviewView(state, form, key) {
  const lang = language(state);
  const steps = stepsFor(form);
  const [title, intro] = heading(state, key);
  const groups = careerReviewGroups(state, form.fields, form.groups, state.careerAdministrativeDraft);
  const editActions = steps.map((group, index) => `<button type="button" class="text-button" data-action="administrative-status-edit" data-step="${index + 1}" aria-label="${h(`${text(state, "edit")} ${group.title[lang]}`)}">${h(text(state, "edit"))}: ${h(group.title[lang])}</button>`).join("");
  const notice = state.presentationMode ? text(state, "notice") : careerRecordText(state, "save");
  return `${pageHeading(title, intro)}${card(`${careerFormProgress(state, steps, steps.length, true)}<p class="notice" role="note">${h(notice)}</p>${careerRecordLinks(state)}${groups}${careerRecordError(state)}<div class="button-row">${editActions}<button type="button" class="button button--secondary" data-action="administrative-status-back">${h(text(state, "back"))}</button><button type="button" class="button button--secondary" data-action="administrative-status-close">${h(text(state, "close"))}</button>${careerRecordActions(state)}</div>`, "civil-status-card")}`;
}

export function administrativeStatus(state) {
  const key = state.page;
  const form = Object.hasOwn(administrativeStatusForms, key) ? administrativeStatusForms[key] : null;
  if (!form || !state.signedIn || state.role !== "hr" ||
    (state.careerSectionMode !== undefined && state.careerSectionMode !== "form") ||
    !hasPermission(state, "employees.manage")) {
    return `${pageHeading(t(state.lang, key || "careerInitialSituation"))}${card(`<p class="notice" role="alert">${h(text(state, "accessDenied"))}</p>`)}`;
  }
  if (!state.presentationMode && state.careerRecordMode === "loading") {
    const [title, intro] = heading(state, key);
    return `${pageHeading(title, intro)}${card(`<p role="status">${h(t(state.lang, "employeeDossierLoading"))}</p>`, "civil-status-card")}`;
  }
  if (!state.presentationMode && state.careerRecordMode === "unavailable") {
    const [title, intro] = heading(state, key);
    return `${pageHeading(title, intro)}${card(`${careerRecordError(state)}<div class="button-row"><button type="button" class="button button--secondary" data-action="administrative-status-close">${h(text(state, "close"))}</button></div>`, "civil-status-card")}`;
  }
  return state.careerAdministrativePhase === "review" ? reviewView(state, form, key) : formView(state, form, key);
}
