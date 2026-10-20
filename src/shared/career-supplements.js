import { algeriaToday, isValidCareerDate } from "./career-dates.js";
import { normalizeWorkbookOption } from "../features/hr/career-workbook-logic.js";

export const careerSupplementKinds = Object.freeze(["termination", "special-case", "training", "qualification"]);
export const careerSupplementReferenceKinds = Object.freeze(["termination-reasons"]);

const deepFreeze = value => {
  if (Array.isArray(value)) value.forEach(deepFreeze);
  else if (value && typeof value === "object") Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
};

export const careerSupplementsWorkbook = deepFreeze({
  filename: "cours excel.xlsm",
  sha256: "971785f0973f534c4f3fb9b4dcd79f96f54e3e344d1aa974eb5de6b16d094be6",
  sheets: {
    qualification: { name: "المؤهلات العلمية", sheet: 15, table: "Tableau25", range: "A10:E11" },
    training: { name: "التكوين والرسكلة", sheet: 16, table: "Tableau2512", range: "A10:G11" },
    "special-case": { name: "الحالات_الخاصة", sheet: 17, table: "Tableau251217", range: "A10:K11" },
    termination: { name: "إنهاء علاقة العمل", sheet: 19, table: "Tableau25121742", range: "A10:G11", titleCell: "الحالات الخاصة" },
    "termination-reasons": {
      name: "أسباب إنهاء الخدمة", sheet: 3, sourceSheet: "liste_déroulante",
      definedName: "إنهاء_علاقة_العمل", range: "AZ2:AZ8", referenceOnly: true,
      usedBy: "termination.reason"
    }
  }
});

const field = (name, type, column, heading, fr, en, ar, extra = {}) => Object.freeze({
  name, type, column, workbookHeading: heading, label: Object.freeze({ fr, en, ar }), maxLength: 180, ...extra
});

const fieldsByKind = Object.freeze({
  termination: Object.freeze([
    field("reason", "select", "A", "السبب", "Motif", "Reason", "السبب", { required: true, optionsSource: "terminationReasons" }),
    field("decisionNo", "text", "B", "رقم القرار أو المقرر", "Numéro de la décision ou de l'arrêté", "Decision or order number", "رقم القرار أو المقرر"),
    field("decisionDate", "date", "C", "تاريخ القرار أو المقرر", "Date de la décision ou de l'arrêté", "Decision or order date", "تاريخ القرار أو المقرر"),
    field("financialVisaNo", "text", "D", "رقم تأشيرة المراقب المالي", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي"),
    field("financialVisaDate", "date", "E", "تاريخ تأشيرة المراقب المالي", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي"),
    field("startDate", "date", "F", "إبتداء من", "À compter du", "Effective from", "إبتداء من", { required: true }),
    field("notes", "textarea", "G", "الملاحظات", "Observations", "Notes", "الملاحظات")
  ]),
  "special-case": Object.freeze([
    field("topic", "select", "A", "الموضوع", "Situation particulière", "Special situation", "الموضوع", { required: true, optionsSource: "specialCaseTopics" }),
    field("fromDate", "date", "B", "من", "Du", "From", "من", { required: true }),
    field("toDate", "date", "C", "إلى", "Au", "To", "إلى"),
    field("duration", "text", "D", "المدة", "Durée", "Duration", "المدة"),
    field("reason", "text", "E", "السبب", "Motif", "Reason", "السبب"),
    field("decisionNo", "text", "F", "رقم القرار أو المقرر", "Numéro de la décision ou de l'arrêté", "Decision or order number", "رقم القرار أو المقرر"),
    field("decisionDate", "date", "G", "تاريخ القرار أو المقرر", "Date de la décision ou de l'arrêté", "Decision or order date", "تاريخ القرار أو المقرر"),
    field("financialVisaNo", "text", "H", "رقم تأشيرة المراقب المالي", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي"),
    field("financialVisaDate", "date", "I", "تاريخ تأشيرة المراقب المالي", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي"),
    field("endDate", "date", "J", "تاريخ إنتهاء  الوضعية الخاصة", "Date de fin de la situation particulière", "Special situation end date", "تاريخ إنتهاء  الوضعية الخاصة"),
    field("notes", "textarea", "K", "الملاحظات", "Observations", "Notes", "الملاحظات")
  ]),
  training: Object.freeze([
    field("topic", "select", "A", "الموضوع", "Thème", "Topic", "الموضوع", { required: true, optionsSource: "trainingNatures" }),
    field("fromDate", "date", "B", "من", "Du", "From", "من", { required: true }),
    field("toDate", "date", "C", "إلى", "Au", "To", "إلى", { required: true }),
    field("duration", "text", "D", "المدة", "Durée", "Duration", "المدة"),
    field("nature", "text", "E", "الطبيعة", "Nature", "Nature", "الطبيعة"),
    field("supervisingInstitution", "text", "F", "المؤسسة المشرفة على التكوين", "Établissement chargé de la formation", "Training institution", "المؤسسة المشرفة على التكوين"),
    field("country", "text", "G", "الدولة", "Pays", "Country", "الدولة")
  ]),
  qualification: Object.freeze([
    field("educationLevel", "select", "A", "المستوى الدراسي", "Niveau d'études", "Education level", "المستوى الدراسي", { required: true, optionsSource: "educationLevels" }),
    field("certificate", "select", "B", "الشهادة", "Diplôme", "Certificate", "الشهادة", { required: true, optionsSource: "certificates" }),
    field("specialty", "text", "C", "الشعبة", "Spécialité", "Specialty", "الشعبة"),
    field("obtainedDate", "date", "D", "تاريخ الحصول على الشهادة", "Date d'obtention du diplôme", "Qualification date", "تاريخ الحصول على الشهادة", { required: true }),
    field("institutionCountry", "text", "E", "المؤسسة - الدولة", "Établissement - pays", "Institution - country", "المؤسسة - الدولة")
  ])
});

const labels = Object.freeze({
  termination: Object.freeze({ fr: "Fin de la relation de travail", en: "End of employment", ar: "إنهاء علاقة العمل" }),
  "special-case": Object.freeze({ fr: "Situations particulières", en: "Special situations", ar: "الحالات الخاصة" }),
  training: Object.freeze({ fr: "Formation et recyclage", en: "Training and retraining", ar: "التكوين والرسكلة" }),
  qualification: Object.freeze({ fr: "Qualifications scientifiques", en: "Academic qualifications", ar: "المؤهلات العلمية" }),
  "termination-reasons": Object.freeze({ fr: "Motifs de fin de relation de travail", en: "Reasons for ending employment", ar: "أسباب إنهاء الخدمة" })
});

const terminationReasonLabels = Object.freeze([
  { fr: "Décès", en: "Death" },
  { fr: "Mutation", en: "Transfer" },
  { fr: "Retraite", en: "Retirement" },
  { fr: "Licenciement", en: "Dismissal" },
  { fr: "Révocation", en: "Revocation" },
  { fr: "Résiliation du contrat", en: "Contract termination" },
  { fr: "Démission", en: "Resignation" }
]);

const specialCaseTopicLabels = Object.freeze([
  { fr: "Détachement auprès d'un autre établissement ou organisme", en: "Secondment to another institution or body" },
  { fr: "Mise à disposition", en: "Placement at the disposal of another entity" },
  { fr: "Congé de longue maladie", en: "Long-term sick leave" },
  { fr: "Mise en position conservatoire", en: "Placement on precautionary suspension" },
  { fr: "Mise en disponibilité", en: "Placement on availability" }
]);

const trainingNatureLabels = Object.freeze([
  { fr: "Recyclage", en: "Refresher training" },
  { fr: "Actualisation des connaissances", en: "Knowledge update" },
  { fr: "Perfectionnement", en: "Skills enhancement" },
  { fr: "Formation préalable à la promotion", en: "Pre-promotion training" }
]);

const educationLevelLabels = Object.freeze([
  { fr: "Première année (enseignement primaire / enseignement fondamental)", en: "First year (primary / basic education)" },
  { fr: "Deuxième année (enseignement primaire / enseignement fondamental)", en: "Second year (primary / basic education)" },
  { fr: "Troisième année (enseignement primaire / enseignement fondamental)", en: "Third year (primary / basic education)" },
  { fr: "Quatrième année (enseignement primaire / enseignement fondamental)", en: "Fourth year (primary / basic education)" },
  { fr: "Cinquième année (enseignement primaire / enseignement fondamental)", en: "Fifth year (primary / basic education)" },
  { fr: "Année d'enseignement primaire / fondamental", en: "Year of primary / basic education" },
  { fr: "Première année primaire / enseignement fondamental", en: "First year of primary / basic education" },
  { fr: "Première année du moyen / septième année de l'enseignement fondamental", en: "First year of middle school / seventh year of basic education" },
  { fr: "Deuxième année du moyen / huitième année de l'enseignement fondamental", en: "Second year of middle school / eighth year of basic education" },
  { fr: "Troisième année du moyen / neuvième année de l'enseignement fondamental", en: "Third year of middle school / ninth year of basic education" },
  { fr: "Quatrième année de l'enseignement moyen", en: "Fourth year of middle school" },
  { fr: "Première année de l'enseignement secondaire", en: "First year of secondary school" },
  { fr: "Deuxième année de l'enseignement secondaire", en: "Second year of secondary school" },
  { fr: "Troisième année de l'enseignement secondaire", en: "Third year of secondary school" },
  { fr: "Quatrième année universitaire", en: "Fourth year of university" },
  { fr: "Première année universitaire", en: "First year of university" },
  { fr: "Deuxième année universitaire", en: "Second year of university" },
  { fr: "Troisième année universitaire", en: "Third year of university" },
  { fr: "Un semestre de magistère", en: "One semester of a Magister program" },
  { fr: "Deux semestres de magistère", en: "Two semesters of a Magister program" },
  { fr: "Trois semestres de magistère", en: "Three semesters of a Magister program" },
  { fr: "Quatre semestres de magistère", en: "Four semesters of a Magister program" },
  { fr: "Un semestre de master", en: "One semester of a master's program" },
  { fr: "Deux semestres de master", en: "Two semesters of a master's program" },
  { fr: "Trois semestres de master", en: "Three semesters of a master's program" },
  { fr: "Quatre semestres de master", en: "Four semesters of a master's program" },
  { fr: "Quatrième année de doctorat", en: "Fourth year of doctoral studies" },
  { fr: "Première année de doctorat", en: "First year of doctoral studies" },
  { fr: "Deuxième année de doctorat", en: "Second year of doctoral studies" },
  { fr: "Troisième année de doctorat", en: "Third year of doctoral studies" }
]);

const certificateLabels = Object.freeze([
  { fr: "Certificat d'études primaires", en: "Primary education certificate" },
  { fr: "Certificat d'enseignement fondamental", en: "Basic education certificate" },
  { fr: "Certificat d'enseignement moyen", en: "Middle school certificate" },
  { fr: "Certificat de formation professionnelle spécialisée de 12 mois", en: "12-month specialized vocational training certificate" },
  { fr: "Certificat d'aptitude professionnelle de 12 mois", en: "12-month professional aptitude certificate" },
  { fr: "Certificat d'aptitude professionnelle de 18 mois", en: "18-month professional aptitude certificate" },
  { fr: "Certificat de maîtrise professionnelle", en: "Professional mastery certificate" },
  { fr: "Deuxième année secondaire + 12 mois de formation", en: "Second year of secondary school + 12 months of training" },
  { fr: "Première année secondaire + 24 mois de formation", en: "First year of secondary school + 24 months of training" },
  { fr: "Baccalauréat", en: "Baccalaureate" },
  { fr: "Diplôme de technicien", en: "Technician certificate" },
  { fr: "Diplôme de technicien supérieur", en: "Higher technician certificate" },
  { fr: "Diplôme d'études universitaires appliquées", en: "Applied university studies diploma" },
  { fr: "Baccalauréat + 36 mois de formation", en: "Baccalaureate + 36 months of training" },
  { fr: "Licence (système classique)", en: "Licence degree (classic system)" },
  { fr: "Licence (système LMD)", en: "Licence degree (LMD system)" },
  { fr: "Diplôme d'études supérieures (DES)", en: "Postgraduate diploma (DES)" },
  { fr: "Diplôme de l'École nationale d'administration (décret 66-306, ancien système)", en: "National School of Administration diploma (Decree 66-306, former system)" },
  { fr: "Diplôme de l'École nationale d'administration (décret exécutif 06-419, nouveau système)", en: "National School of Administration diploma (Executive Decree 06-419, new system)" },
  { fr: "Diplôme de magistère", en: "Magister degree" },
  { fr: "Magistère d'accès aux corps de l'enseignement supérieur et de la recherche scientifique", en: "Magister degree for entry to higher education and scientific research corps" },
  { fr: "Baccalauréat + 5 années de formation supérieure", en: "Baccalaureate + 5 years of higher education" },
  { fr: "Diplôme d'ingénieur d'État", en: "State engineer diploma" },
  { fr: "Licence + post-graduation spécialisée", en: "Licence degree + specialized postgraduate studies" },
  { fr: "Diplôme de doctorat", en: "Doctoral degree" },
  { fr: "Doctorat en médecine", en: "Doctor of Medicine" },
  { fr: "Doctorat d'État", en: "State doctorate" },
  { fr: "Diplôme d'études médicales spécialisées (DEMS)", en: "Specialized medical studies diploma (DEMS)" },
  { fr: "Doctorat en sciences médicales (DEMS)", en: "Doctorate in medical sciences (DEMS)" },
  { fr: "Habilitation universitaire", en: "University habilitation" }
]);

const asOptions = (values, labelsByIndex = []) => Object.freeze(values.map((sourceValue, index) => Object.freeze({
  value: normalizeWorkbookOption(sourceValue),
  sourceValue,
  label: Object.freeze({
    fr: labelsByIndex[index]?.fr ?? sourceValue,
    en: labelsByIndex[index]?.en ?? sourceValue,
    ar: sourceValue
  })
})));

// Exact nonblank source cells from the workbook's named ranges. The source text
// remains available as sourceValue; normalized values are used for matching.
export const careerSupplementReferenceData = deepFreeze({
  terminationReasons: asOptions([
    "الوفاة", "النقل", "التقاعد", "التسريح", "العزل", "فسخ عقد", "الاستقالة"
  ], terminationReasonLabels),
  specialCaseTopics: asOptions([
    "الانتداب إلى مؤسسة أو هيئة أخرى", "الموضوع تحت تصرف", "العطلة المرضية طويلة المدى ", "موقف تحفظيا", "إحالة على الاستيداع"
  ], specialCaseTopicLabels),
  trainingNatures: asOptions([
    "الرسكلة", "تجديد المعلومات", "تحسين المستوى", "تكوين ماقبل الترقية"
  ], trainingNatureLabels),
  educationLevels: asOptions([
    "السنة الأولى (من التعليم الابتدائى/ من التعليم الاساسي)",
    "السنة الثانية (من التعليم الابتدائى/ من التعليم الاساسي)",
    "السنة الثالثة (من التعليم الابتدائى/ من التعليم الاساسي)",
    "السنة الرابعة (من التعليم الابتدائى/ من التعليم الاساسي)",
    "السنة الخامسة (من التعليم الابتدائى/ من التعليم الاساسي)",
    "السنة (من التعليم الابتدائى/ من التعليم الاساسي)",
    "السنة الأولى ابتدائى/ تعليم الاساسي",
    "السنة الأولى من التعليم المتوسط/  السابعة من التعليم الاساسي",
    "السنة الثانية من التعليم المتوسط/  الثامنة من التعليم الاساسي",
    "السنة الثالثة  من التعليم المتوسط/  التاسعة من التعليم الاساسي",
    "السنة الرابعة من التعليم المتوسط",
    "السنة الأولى من التعليم الثانوي",
    "السنة الثانية من التعليم الثانوي",
    "السنة الثالثة من التعليم الثانوي",
    "السنة الرابعة جامعي",
    "السنة الأولى جامعي",
    "السنة الثانية جامعي",
    "السنة الثالثة جامعي",
    "سداسي ماجستير ",
    "سداسيين  ماجستير ",
    "ثلاث سداسيات ماجستير ",
    "اربع سداسيات ماجستير ",
    "سداسي ماستر ",
    "سداسيين  ماستر ",
    "ثلاث سداسيات ماستر ",
    "اربع سداسيات ماستر ",
    "السنة الرابعة دكتوراه",
    "السنة الأولى دكتوراه",
    "السنة الثانية دكتوراه",
    "السنة الثالثة دكتوراه"
  ], educationLevelLabels),
  certificates: asOptions([
    "شهادة التعليم الابتدائي ",
    "شهادة التعليم الاساسي ",
    "شهادة التعليم المتوسط ",
    "شهادة التكوين المهني المتخصص لمدة  12 شهرا",
    "شهادة الكفاءة المهنية لمدة 12 شهرا",
    "شهادة الكفاءة المهنية لمدة 18 شهرا",
    "شهادة التحكم المهني",
    "السنة الثانية من التعليم الثانوي + 12 شهرا من التكوين ",
    "السنة الأولى من التعليم الثانوي + 24 شهرا من التكوين ",
    "شهادة البكالوريا",
    "شهادة تقني",
    "شهادة تقني سامي ",
    "شهادة الدراسات الجامعية التطبيقية",
    "شهادة البكالوريا + 36 شهرا من التكوين",
    "شهادة الليسانس ( نظام كلاسيكي)",
    "شهادة الليسانس ( نظام LMD)",
    "شهادة الدراسات العليا ( DES)",
    "شهادة المدرسة الوطنية للإدارة ( نظام المرسوم 66-306 النظام القديم)",
    "شهادة المدرسة الوطنية للإدارة ( نظام المرسوم التنفيذي 06-419 النظام الجديد )",
    "شهادة ماجسير",
    "شهادة ماجسير للالتحاق برتب التعليم العالي والبحث العلمي",
    "شهادة البكالوريا + 5 سنوات من التكوين العالي",
    "شهادة مهندس دولة",
    "شهادة الليسانس + ما بعد التدرج المتخصص",
    "شهادة  الدكتواره",
    "شهادة الدكتوراه في الطب",
    "شهادة الدكتوراه الدزلة",
    "شهادة الدراسات الطبية المتخصصة (DEMS)",
    "شهادة الدكتواره في العلوم الطبية (DEMS) ",
    "التأهيل الجامعي"
  ], certificateLabels)
});

const sourceKeyByField = Object.freeze({
  "termination.reason": "terminationReasons",
  "special-case.topic": "specialCaseTopics",
  "training.topic": "trainingNatures",
  "qualification.educationLevel": "educationLevels",
  "qualification.certificate": "certificates",
  "termination-reasons.reason": "terminationReasons"
});

const unsafeText = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u;
const hasValue = value => value !== undefined && value !== null && value !== "";
const plainObject = value => value && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

function referenceSource(references, key) {
  const snapshot = references?.data && typeof references.data === "object" ? references.data : references;
  const source = snapshot?.[key];
  return Array.isArray(source) ? source : null;
}

function sourceOption(sourceValue) {
  if (typeof sourceValue === "string") {
    const value = normalizeWorkbookOption(sourceValue);
    return value ? { value, sourceValue, label: { fr: sourceValue, en: sourceValue, ar: sourceValue } } : null;
  }
  if (!plainObject(sourceValue)) return null;
  const raw = typeof sourceValue.sourceValue === "string" ? sourceValue.sourceValue : sourceValue.value;
  if (typeof raw !== "string") return null;
  const value = normalizeWorkbookOption(sourceValue.value ?? raw);
  if (!value) return null;
  const source = sourceValue.sourceValue ?? raw;
  const label = plainObject(sourceValue.label) ? sourceValue.label : {};
  return { value, sourceValue: source, label: {
    fr: typeof label.fr === "string" ? label.fr : source,
    en: typeof label.en === "string" ? label.en : source,
    ar: typeof label.ar === "string" ? label.ar : source
  } };
}

export function supplementFields(kind) {
  return Object.hasOwn(fieldsByKind, kind) ? fieldsByKind[kind] : [];
}

export function supplementLabel(kind, language = "fr") {
  return Object.hasOwn(labels, kind) ? labels[kind][language] ?? labels[kind].fr : "";
}

export function supplementReferenceOptions(kind, name, references = careerSupplementReferenceData) {
  const key = sourceKeyByField[`${kind}.${name}`];
  if (!key) return [];
  const source = referenceSource(references, key);
  if (!source) return [];
  const seen = new Set();
  return source.flatMap(item => {
    const option = sourceOption(item);
    if (!option || seen.has(option.value)) return [];
    seen.add(option.value);
    return [option];
  });
}

export function supplementReferenceList(kind, references = careerSupplementReferenceData) {
  return kind === "termination-reasons" ? supplementReferenceOptions(kind, "reason", references) : [];
}

export function supplementEventDate(kind, data = {}) {
  if (kind === "termination") return data.startDate || "";
  if (kind === "special-case" || kind === "training") return data.fromDate || "";
  if (kind === "qualification") return data.obtainedDate || "";
  return "";
}

export function validateCareerSupplement(kind, input, context = {}) {
  const fields = supplementFields(kind);
  if (!fields.length) return { valid: false, errors: { kind: "INVALID_KIND" }, data: null };
  if (!plainObject(input) || Object.keys(input).length > 32) return { valid: false, errors: { data: "INVALID_DATA" }, data: null };
  context = plainObject(context) ? context : {};
  const allowed = new Set(fields.map(item => item.name));
  const errors = {};
  if (Object.keys(input).some(name => !allowed.has(name))) errors.data = "UNKNOWN_FIELD";
  const data = {};
  const now = context.today ? new Date(`${context.today}T12:00:00.000Z`) : context.now ?? new Date();
  const today = algeriaToday(now);
  const birthDate = typeof context.birthDate === "string" && isValidCareerDate(context.birthDate, now) ? context.birthDate : "";
  const references = Object.hasOwn(context, "references") ? context.references : careerSupplementReferenceData;
  for (const item of fields) {
    let value = input[item.name];
    if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
    if (value === undefined || value === null || value === "") {
      data[item.name] = "";
      if (item.required) errors[item.name] = "REQUIRED";
      continue;
    }
    if (typeof value !== "string") {
      errors[item.name] = "INVALID_VALUE";
      continue;
    }
    value = value.normalize("NFC").trim();
    if (item.type === "select") value = normalizeWorkbookOption(value);
    if (!value) {
      data[item.name] = "";
      if (item.required) errors[item.name] = "REQUIRED";
      continue;
    }
    data[item.name] = value;
    if (value.length > item.maxLength || unsafeText.test(value)) errors[item.name] = "INVALID_VALUE";
    else if (item.type === "date") {
      if (!isValidCareerDate(value, now)) {
        errors[item.name] = /^\d{4}-\d{2}-\d{2}$/u.test(value) && value > today ? "FUTURE_DATE" : "INVALID_DATE";
      } else if (birthDate && value < birthDate) errors[item.name] = "BEFORE_BIRTH";
    } else if (item.type === "select") {
      const key = sourceKeyByField[`${kind}.${item.name}`];
      const source = referenceSource(references, key);
      if (!source) errors[item.name] = "REFERENCE_UNAVAILABLE";
      else if (!supplementReferenceOptions(kind, item.name, references).some(option => option.value === value)) {
        errors[item.name] = "REFERENCE_NOT_FOUND";
      }
    }
  }
  if ((kind === "special-case" || kind === "training") && data.fromDate && data.toDate &&
      !errors.fromDate && !errors.toDate && data.toDate < data.fromDate) {
    errors.toDate = "BEFORE_START";
  }
  if (kind === "special-case" && data.fromDate && data.endDate && !errors.fromDate && !errors.endDate && data.endDate < data.fromDate) {
    errors.endDate = "BEFORE_START";
  }
  const valid = Object.keys(errors).length === 0;
  return { valid, errors, data: valid ? data : null };
}
