import { h } from "./components.js";

const kinds = new Set(["submit", "back", "discard", "logout", "edit"]);
const copy = Object.freeze({
  submit: {
    fr: ["Confirmer l’envoi", "Envoyer les informations saisies ?"],
    en: ["Confirm action", "Do you want to proceed with this action?"],
    ar: ["تأكيد الإرسال", "هل تريد إرسال المعلومات التي أدخلتها؟"]
  },
  back: {
    fr: ["Confirmer le retour", "Voulez-vous quitter cette étape ?"],
    en: ["Confirm going back", "Do you want to leave this step?"],
    ar: ["تأكيد الرجوع", "هل تريد مغادرة هذه الخطوة؟"]
  },
  discard: {
    fr: ["Abandonner les modifications ?", "Les modifications non enregistrées seront perdues."],
    en: ["Discard your changes?", "Your unsaved changes will be lost."],
    ar: ["هل تريد إلغاء التغييرات؟", "ستفقد التغييرات غير المحفوظة."]
  },
  logout: {
    fr: ["Confirmer la déconnexion", "Voulez-vous vous déconnecter de cet espace ?"],
    en: ["Confirm sign out", "Do you want to sign out of this workspace?"],
    ar: ["تأكيد تسجيل الخروج", "هل تريد تسجيل الخروج من مساحة العمل هذه؟"]
  },
  edit: {
    fr: ["Revenir à la modification ?", "Vous pouvez modifier les informations avant de les enregistrer."],
    en: ["Return to editing?", "You can change the information before saving it."],
    ar: ["العودة إلى التعديل؟", "يمكنك تعديل المعلومات قبل حفظها."]
  },
  confirm: { fr: "Confirmer", en: "Confirm", ar: "تأكيد" },
  discardAction: { fr: "Abandonner", en: "Discard", ar: "إلغاء التغييرات" },
  cancel: { fr: "Annuler", en: "Cancel", ar: "إلغاء" }
});

const localized = (values, lang) => values[lang] || values.fr;

function snapshot(context) {
  return structuredClone(context ?? null);
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function createActionConfirmation({ state, draw, getContext, execute, restoreFocus = () => {} }) {
  let pending = null;

  function clear(restore = false) {
    const hadPending = !!pending || !!state.actionConfirmation;
    pending = null;
    state.actionConfirmation = null;
    if (hadPending) draw();
    if (restore) restoreFocus();
    return hadPending;
  }

  function request(kind, payload) {
    if (!kinds.has(kind) || pending) return false;
    pending = { kind, payload, context: snapshot(getContext()) };
    state.actionConfirmation = { kind };
    draw();
    return true;
  }

  async function confirm() {
    const current = pending;
    if (!current) return false;
    const isCurrent = canonical(current.context) === canonical(snapshot(getContext()));
    clear(false);
    if (!isCurrent) {
      restoreFocus();
      return false;
    }
    await execute(current.payload, { kind: current.kind, context: current.context });
    return true;
  }

  return {
    request,
    confirm,
    cancel: () => clear(true),
    invalidate: () => clear(false)
  };
}

export function actionConfirmationView(state) {
  const kind = state.actionConfirmation?.kind;
  if (!kinds.has(kind)) return "";
  const lang = state.lang in copy[kind] ? state.lang : "fr";
  const [title, explanation] = copy[kind][lang];
  const confirmLabel = kind === "discard" ? localized(copy.discardAction, lang) : localized(copy.confirm, lang);
  const confirmClass = kind === "discard" ? "button--danger" : "button--success";
  return `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="action-confirmation-title" aria-describedby="action-confirmation-description" lang="${lang}">
    <button type="button" class="dialog-close" data-action="action-cancel" aria-label="${localized(copy.cancel, lang)}" title="${localized(copy.cancel, lang)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19"/></svg></button>
    <h2 id="action-confirmation-title">${h(title)}</h2>
    <p id="action-confirmation-description">${h(explanation)}</p>
    <div class="button-row"><button type="button" class="button ${confirmClass}" data-action="action-confirm" data-kind="${kind}">${h(confirmLabel)}</button><button type="button" class="button button--danger" data-action="action-cancel">${localized(copy.cancel, lang)}</button></div>
  </section></div>`;
}
