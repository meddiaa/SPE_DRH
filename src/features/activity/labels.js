const uiLabels = {
  search: ["Rechercher", "Search", "بحث"],
  action: ["Action", "Action", "الإجراء"],
  allActions: ["Toutes les actions", "All actions", "كل الإجراءات"],
  from: ["Du", "From", "من"],
  to: ["Au", "To", "إلى"],
  outcome: ["Résultat", "Outcome", "النتيجة"],
  allOutcomes: ["Tous les résultats", "All outcomes", "كل النتائج"],
  success: ["Réussie", "Succeeded", "نجاح"],
  failed: ["Échec", "Failed", "فشل"],
  activityFilter: ["Filtrer", "Filter", "تصفية"],
  activityResult: ["Résultat", "Outcome", "النتيجة"],
  actorId: ["Identifiant utilisateur", "User ID", "معرّف المستخدم"],
  actorUsername: ["Nom de compte", "Account username", "اسم المستخدم"]
};

const actionLabels = {
  LOGIN: ["Connexion", "Login", "تسجيل الدخول"],
  LOGOUT: ["Déconnexion", "Logout", "تسجيل الخروج"],
  CREATE: ["Création", "Created", "إنشاء"],
  READ: ["Consultation", "Viewed", "عرض"],
  UPDATE: ["Modification", "Updated", "تعديل"],
  DELETE: ["Suppression", "Deleted", "حذف"],
  APPROVE: ["Approbation", "Approved", "موافقة"],
  REJECT: ["Refus", "Rejected", "رفض"],
  GENERATE_DOCUMENT: ["Génération de document", "Document generated", "إنشاء وثيقة"],
  OTHER: ["Autre action", "Other action", "إجراء آخر"]
};

const unknownAction = ["Action administrative", "Administrative action", "إجراء إداري"];

const entityLabels = {
  account: ["Compte", "Account", "حساب"],
  career: ["Dossier professionnel", "Personnel record", "ملف مهني"],
  documents: ["Documents", "Documents", "الوثائق"],
  leave: ["Congés", "Leave", "العطل"],
  personnel: ["Personnel", "Personnel", "الموظفون"],
  references: ["Référentiels", "Reference data", "البيانات المرجعية"],
  security: ["Sécurité", "Security", "الأمن"],
  civilRegistry: ["Consultation de l’état civil", "Civil registry lookup", "استعلام الحالة المدنية"],
  activity: ["Historique", "Activity history", "سجل النشاطات"],
  generic: ["Dossier", "Record", "سجل"]
};

const localeIndex = lang => ({ fr: 0, en: 1, ar: 2 }[lang] ?? 0);

export const activityLabel = (lang, key) => uiLabels[key]?.[localeIndex(lang)] ?? key;
export const activityActionLabel = (lang, action) => actionLabels[action]?.[localeIndex(lang)] ?? unknownAction[localeIndex(lang)];

export function activityEntityLabel(lang, type) {
  const category = type === "CIVIL_REGISTRY_LOOKUP" ? "civilRegistry" :
    type === "SECURITY_EVENT" ? "security" : type === "ACTIVITY_FEED" ? "activity" :
    /^(USER|ACCOUNT|REGISTRATION)/u.test(type) ? "account" :
      /^(EMPLOYEE|CAREER)/u.test(type) ? "career" :
        /^(DOCUMENT|PAPER_NOTIFICATION|MINISTRY_LETTERHEAD)/u.test(type) ? "documents" :
          /^LEAVE/u.test(type) ? "leave" :
            /^(PERSONNEL|DIRECTION)/u.test(type) ? "personnel" :
              /^(FORM_REFERENCE|CAREER_REFERENCE|DOCUMENT_TYPE|LEAVE_TYPE)/u.test(type) ? "references" : "generic";
  return entityLabels[category][localeIndex(lang)];
}
