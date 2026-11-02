// Public error vocabulary. Never derive user-facing text from an exception.
const definitions = Object.freeze({
  INVALID_REQUEST: ["Bad request", "Vérifiez les informations saisies.", "Check the information entered.", "تحقق من المعلومات المدخلة."],
  AUTHENTICATION_REQUIRED: ["Authentication required", "Connectez-vous pour continuer.", "Sign in to continue.", "سجّل الدخول للمتابعة."],
  FORBIDDEN: ["Forbidden", "Vous n’avez pas accès à cette action.", "You do not have access to this action.", "ليس لديك صلاحية لتنفيذ هذا الإجراء."],
  NOT_FOUND: ["Not found", "La page ou les informations demandées ne sont pas disponibles.", "The requested page or information is not available.", "الصفحة أو المعلومات المطلوبة غير متاحة."],
  METHOD_NOT_ALLOWED: ["Method not allowed", "Cette action n’est pas disponible ici.", "This action is not available here.", "هذا الإجراء غير متاح هنا."],
  CONFLICT: ["Request conflict", "Les informations ont changé. Vérifiez leur état avant de continuer.", "The information has changed. Check its current state before continuing.", "تغيّرت المعلومات. تحقق من حالتها الحالية قبل المتابعة."],
  RATE_LIMITED: ["Too many requests", "Trop de tentatives. Patientez avant de réessayer.", "Too many attempts. Wait before trying again.", "محاولات كثيرة. انتظر قبل المحاولة مجدداً."],
  SERVICE_UNAVAILABLE: ["Service temporarily unavailable", "Le service est temporairement indisponible. Réessayez dans un moment.", "The service is temporarily unavailable. Try again shortly.", "الخدمة غير متاحة مؤقتاً. حاول مجدداً بعد قليل."],
  UNEXPECTED_ERROR: ["Internal server error", "Une erreur inattendue s’est produite. Réessayez dans un moment.", "An unexpected error occurred. Try again shortly.", "حدث خطأ غير متوقع. حاول مجدداً بعد قليل."],
  UNEXPECTED_RESPONSE: ["Unexpected server response", "La réponse du service n’a pas pu être vérifiée. Réessayez dans un moment.", "The service response could not be verified. Try again shortly.", "تعذر التحقق من استجابة الخدمة. حاول مجدداً بعد قليل."],
  NETWORK_UNAVAILABLE: ["Unable to reach service", "Impossible de joindre le service. Vérifiez votre connexion.", "Unable to reach the service. Check your connection.", "تعذر الاتصال بالخدمة. تحقق من اتصالك."],
  REQUEST_FAILED: ["Request failed", "L’action n’a pas pu aboutir. Vérifiez les informations puis réessayez.", "The action could not be completed. Check the information and try again.", "تعذر إتمام الإجراء. تحقق من المعلومات وحاول مجدداً."]
});

const codes = Object.freeze({ 0: "NETWORK_UNAVAILABLE", 400: "INVALID_REQUEST", 401: "AUTHENTICATION_REQUIRED",
  403: "FORBIDDEN", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED", 408: "SERVICE_UNAVAILABLE", 409: "CONFLICT",
  422: "INVALID_REQUEST", 429: "RATE_LIMITED", 502: "SERVICE_UNAVAILABLE", 503: "SERVICE_UNAVAILABLE", 504: "SERVICE_UNAVAILABLE" });

export function safeRequestId(value) {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value) ? value : null;
}

export function publicError(status, { code, requestId } = {}) {
  const key = typeof code === "string" && Object.hasOwn(definitions, code) ? code : codes[status] ||
    (status >= 500 ? "UNEXPECTED_ERROR" : "REQUEST_FAILED");
  const id = safeRequestId(requestId);
  return { error: definitions[key][0], code: key, ...(id ? { requestId: id } : {}) };
}

export function errorCopy(code, lang = "ar") {
  const locale = { fr: 1, en: 2, ar: 3 }[lang] || 3;
  const definition = Object.hasOwn(definitions, code) ? definitions[code] : definitions.UNEXPECTED_ERROR;
  const labels = {
    title: ["Action impossible", "Unable to complete this action", "تعذر إتمام الإجراء"],
    notFound: ["Page introuvable", "Page not found", "الصفحة غير موجودة"],
    unavailable: ["Service indisponible", "Service unavailable", "الخدمة غير متاحة"],
    unexpected: ["Erreur inattendue", "Unexpected error", "خطأ غير متوقع"],
    dismiss: ["Fermer le message", "Dismiss message", "إغلاق الرسالة"],
    reference: ["Référence", "Reference", "المرجع"],
    returnLabel: ["Ouvrir le portail", "Open the portal", "فتح البوابة"],
    uncertain: ["Vérifiez si la modification a été appliquée avant de la confirmer à nouveau.",
      "Check whether the change was applied before confirming it again.", "تحقق مما إذا كان التغيير قد سُجّل قبل تأكيده مجدداً."],
    ministry: ["Ministère des Hydrocarbures", "Ministry of Hydrocarbons", "وزارة المحروقات"]
  };
  const copy = Object.fromEntries(Object.entries(labels).map(([key, values]) => [key, values[locale - 1]]));
  return { ...copy, title: code === "NOT_FOUND" ? copy.notFound :
    ["SERVICE_UNAVAILABLE", "NETWORK_UNAVAILABLE"].includes(code) ? copy.unavailable :
      ["UNEXPECTED_ERROR", "UNEXPECTED_RESPONSE"].includes(code) ? copy.unexpected : copy.title,
    message: definition[locale] };
}
