import { seniorityHeaders } from "./career-workbook-data.js";
import { normalizeWorkbookOption, seniorFunctionCategories } from "./career-workbook-logic.js";

const label = (fr, en, ar) => Object.freeze({ fr, en, ar });
const field = (name, fr, en, ar, sourceCell, sourceSheet, type = "text", extra = {}) => Object.freeze({
  name, label: label(fr, en, ar), type, required: true, maxLength: 120,
  sourceCell, sourceSheet, ...extra,
  ...(["gradeCategory", "gradeIndex", "indexAllowance", "seniorFunctionIndex"].includes(name)
    ? { required: false, readonly: true, calculated: true,
      type: name === "gradeCategory" ? "text" : type }
    : {})
});

const currentSheet = "الوضعية الادارية الحالية";
const initialSheet = "الوضعية الادارية عند اول توظيف";
const dropdownSheet = "liste_déroulante";
const functionCategoryOptions = Object.freeze(seniorFunctionCategories().map(value => Object.freeze({
  value, sourceValue: value, label: label(value, value, value)
})));

// These source values come from the workbook's named dropdown ranges. Arabic source
// values remain the submitted values; the locale labels add a translated description.
const dropdownValues = {"relationship":["متعاقد بعقد محدد المدة بالتوقيت الكامل","متعاقد بعقد غير محدد المدة بالتوقيت الكامل","متعاقد بعقد محدد المدة بالتوقيت الجزئي","متعاقد بعقد غير محدد المدة بالتوقيت الجزئي","مرسم","متربص"],"relationshipTranslations":{"fr":[["متعاقد بعقد محدد المدة بالتوقيت الكامل","Contractuel à durée déterminée à temps plein"],["متعاقد بعقد غير محدد المدة بالتوقيت الكامل","Contractuel à durée indéterminée à temps plein"],["متعاقد بعقد محدد المدة بالتوقيت الجزئي","Contractuel à durée déterminée à temps partiel"],["متعاقد بعقد غير محدد المدة بالتوقيت الجزئي","Contractuel à durée indéterminée à temps partiel"],["مرسم","Fonctionnaire titularisé"],["متربص","Stagiaire"]],"en":[["متعاقد بعقد محدد المدة بالتوقيت الكامل","Fixed-term full-time contract"],["متعاقد بعقد غير محدد المدة بالتوقيت الكامل","Indefinite-term full-time contract"],["متعاقد بعقد محدد المدة بالتوقيت الجزئي","Fixed-term part-time contract"],["متعاقد بعقد غير محدد المدة بالتوقيت الجزئي","Indefinite-term part-time contract"],["مرسم","Tenured civil servant"],["متربص","Probationary employee"]]},"status":["الانتداب من مؤسسة أو هيئة أخرى","الانتداب إلى مؤسسة أو هيئة أخرى","الموضوع تحت تصرف","العطلة المرضية طويلة المدى ","الاستقالة","النقل","في حالة خدمة","الوفاة ","موقف تحفظيا","إحالة على الاستيداع","التقاعد","العزل ","التسريح","إنهاء المهام","فسخ عقد العمل"],"statusTranslations":{"fr":[["الانتداب من مؤسسة أو هيئة أخرى","Détachement depuis un autre organisme"],["الانتداب إلى مؤسسة أو هيئة أخرى","Détachement vers un autre organisme"],["الموضوع تحت تصرف","Mis à disposition"],["العطلة المرضية طويلة المدى ","Congé de maladie de longue durée"],["الاستقالة","Démission"],["النقل","Mutation"],["في حالة خدمة","En activité"],["الوفاة ","Décès"],["موقف تحفظيا","Suspension conservatoire"],["إحالة على الاستيداع","Mise en disponibilité"],["التقاعد","Retraite"],["العزل ","Révocation"],["التسريح","Licenciement"],["إنهاء المهام","Fin de fonctions"],["فسخ عقد العمل","Résiliation du contrat de travail"]],"en":[["الانتداب من مؤسسة أو هيئة أخرى","Seconded from another organization"],["الانتداب إلى مؤسسة أو هيئة أخرى","Seconded to another organization"],["الموضوع تحت تصرف","Placed at disposal"],["العطلة المرضية طويلة المدى ","Long-term sick leave"],["الاستقالة","Resignation"],["النقل","Transfer"],["في حالة خدمة","In active service"],["الوفاة ","Death"],["موقف تحفظيا","Precautionary suspension"],["إحالة على الاستيداع","Placed on availability"],["التقاعد","Retirement"],["العزل ","Dismissal from office"],["التسريح","Layoff"],["إنهاء المهام","End of duties"],["فسخ عقد العمل","Employment contract termination"]]},"ranks":["رئيس المترجمين التراجمة","رئيس المحللين","رئيس المهندسين في  المخبر والصيانة","رئيس المهندسين في الإحصائيات","رئيس المهندسين في الإعلام الآلي","رئيس الوثائقيين أمناء المحفوظات","متصرف مستشار","المترجم - الترجمان الرئيسي ","متصرف رئيسي","محلل رئيسي ","مهندس رئيسي في  المخبر والصيانة","مهندس رئيسي في الإحصائيات","مهندس رئيسي في الإعلام الآلي","وثائقي أمين المحفوظات رئيسي","المترجم الترجمان المتخصص","متصرف محلل","وثائقي أمين محفوظات محلل","مهندس الدولة في الإحصائيات","مهندس الدولة في الإعلام الآلي","مهندس الدولة في  المخبر والصيانة","المترجم - الترجمان ","متصرف","محلل إقتصادي","مساعد مهندس مستوى 2 في المخبر والصيانة ","مساعد مهندس مستوى 2 في الإحصائيات ","مساعد مهندس مستوى 2 في الإعلام الآلي","وثائقي أمين المحفوظات","مساعد وثائقي أمين محفوظات رئيسي","مساعد متصرف","مهندس التطبيقي في  المخبر والصيانة ","مساعد مهندس مستوى 1 في المخبر والصيانة ","مهندس التطبيقي في الإحصائيات","مساعد مهندس مستوى 1 في الإحصائيات ","مهندس التطبيقي في الإعلام الآلي","مساعد مهندس مستوى 1 في الإعلام الآلي","تقني سامي في  المخبر والصيانة","تقني سامي في الإحصائيات","تقني سامي في الإعلام الآلي","كاتب مديرية رئيسي","محاسب إداري رئيسي","مساعد وثائقي أمين محفوظات","ملحق رئيسي للإدارة","ملحق الإدارة","تقني في  المخبر والصيانة","تقني في الإحصائيات","تقني في الإعلام الآلي","عون إدارة رئيسي","كاتب مديرية","محاسب إداري","معاون تقني","عون إدارة","عون تقني في الوثائق والمحفوظات","معاون تقني في  المخبر والصيانة","معاون تقني في الإحصائيات","معاون تقني في الإعلام الآلي","كاتب","عون تقني في  المخبر و الصيانة","عون تقني في الإحصائيات","عون تقني في الإعلام الآلي","عون حفظ البيانات","عون مكتب","مساعد محاسب إداري","رئيس المهندسين في الطاقة والمناجم","مهندس رئيسي في الطاقة والمناجم","مهندس دولة في الطاقة والمناجم ","مساعد مهندس مستوى 2 في الطاقة والمناجم ","مهندس تطبيقي في الطاقة والمناجم","مساعد مهندس مستوى 1 في الطاقة والمناجم ","تقني سامي في الطاقة والمناجم","تقني في الطاقة والمناجم","عامل مهنـــــي خارج الصنف","عامل مهني من الصنف الأول","سائق السيارات من الصنف الأول","عامل مهني من الصنف الثاني ","حاجب رئيسي","سائق السيارات من الصنف الثاني","حاجب ","عامل مهني من الصنف الثالث","عامل مهني من المستوى الرابع","عون الوقاية من المستوى الثاني","عامل مهني من المستوى الثالث","عون الخدمة من المستوى الثالث","عون الوقاية من المستوى الأول","سائق السيارة من المستوى الثالث ورئيس حظيرة","سائق السيارة من المستوى الثاني","عامل مهني من المستوى الثاني","عون خدمة من المستوى الثاني","سائق السيارة من المستوى الأول","حارس","عامل مهني من المستوى ","عون الخدمة من المستوى الأول"],"grades":[0,1,2,3,4,5,6,7,8,9,10,11,12]};

const normalizeOptionText = normalizeWorkbookOption;
const replaceTerms = (source, terms) => {
  let result = normalizeOptionText(source);
  for (const [from, to] of terms) result = result.replaceAll(from, to);
  return result.replace(/\s+/gu, " ").trim();
};

const rankFrench = [
  ["رئيس المترجمين التراجمة", "Traducteur-interprète en chef"], ["رئيس المحللين", "Analyste en chef"],
  ["رئيس المهندسين", "Ingénieur en chef"], ["رئيس الوثائقيين أمناء المحفوظات", "Documentaliste archiviste en chef"],
  ["متصرف مستشار", "Administrateur conseiller"], ["المترجم - الترجمان الرئيسي", "Traducteur-interprète principal"],
  ["المترجم الترجمان المتخصص", "Traducteur-interprète spécialisé"], ["المترجم الترجمان", "Traducteur-interprète"],
  ["محلل رئيسي", "Analyste principal"], ["محلل إقتصادي", "Analyste économique"], ["محلل", "Analyste"],
  ["مهندس رئيسي", "Ingénieur principal"], ["مهندس الدولة", "Ingénieur d’État"], ["مهندس تطبيقي", "Ingénieur d’application"],
  ["مساعد مهندس مستوى 2", "Assistant ingénieur de niveau 2"], ["مساعد مهندس مستوى 1", "Assistant ingénieur de niveau 1"],
  ["وثائقي أمين المحفوظات رئيسي", "Documentaliste archiviste principal"], ["وثائقي أمين المحفوظات محلل", "Documentaliste archiviste analyste"],
  ["مساعد وثائقي أمين محفوظات رئيسي", "Assistant documentaliste archiviste principal"], ["مساعد وثائقي أمين محفوظات", "Assistant documentaliste archiviste"],
  ["وثائقي أمين المحفوظات", "Documentaliste archiviste"], ["مهندس التطبيق", "Ingénieur d’application"], ["تقني سامي", "Technicien supérieur"],
  ["كاتب مديرية رئيسي", "Secrétaire principal de direction"], ["كاتب مديرية", "Secrétaire de direction"],
  ["محاسب إداري رئيسي", "Comptable administratif principal"], ["محاسب إداري", "Comptable administratif"],
  ["ملحق رئيسي للإدارة", "Attaché principal d’administration"], ["ملحق الإدارة", "Attaché d’administration"],
  ["عون إدارة رئيسي", "Agent principal d’administration"], ["عون إدارة", "Agent d’administration"],
  ["معاون تقني", "Adjoint technique"], ["عون تقني", "Agent technique"], ["عون حفظ البيانات", "Agent de saisie"],
  ["عون مكتب", "Agent de bureau"], ["كاتب", "Secrétaire"], ["عامل مهني خارج الصنف", "Ouvrier professionnel hors catégorie"],
  ["عامل مهني من الصنف الأول", "Ouvrier professionnel de 1re catégorie"], ["عامل مهني من الصنف الثاني", "Ouvrier professionnel de 2e catégorie"],
  ["عامل مهني من الصنف الثالث", "Ouvrier professionnel de 3e catégorie"], ["عامل مهني من المستوى الرابع", "Ouvrier professionnel de niveau 4"],
  ["عامل مهني من المستوى الثالث", "Ouvrier professionnel de niveau 3"], ["عامل مهني من المستوى الثاني", "Ouvrier professionnel de niveau 2"],
  ["عامل مهني من المستوى الأول", "Ouvrier professionnel de niveau 1"], ["سائق السيارات من الصنف الأول", "Conducteur automobile de 1re catégorie"],
  ["سائق السيارات من الصنف الثاني", "Conducteur automobile de 2e catégorie"], ["سائق السيارة من المستوى الثالث ورئيس حظيرة", "Conducteur automobile de niveau 3 et chef de parc"],
  ["سائق السيارة من المستوى الثالث", "Conducteur automobile de niveau 3"], ["سائق السيارة من المستوى الثاني", "Conducteur automobile de niveau 2"],
  ["سائق السيارة من المستوى الأول", "Conducteur automobile de niveau 1"], ["حاجب رئيسي", "Appariteur principal"],
  ["حاجب", "Appariteur"], ["عون الوقاية من المستوى الثاني", "Agent de prévention de niveau 2"],
  ["عون الوقاية من المستوى الأول", "Agent de prévention de niveau 1"], ["عون الخدمة من المستوى الثالث", "Agent de service de niveau 3"],
  ["عون خدمة من المستوى الثاني", "Agent de service de niveau 2"], ["عون الخدمة من المستوى الأول", "Agent de service de niveau 1"],
  ["حارس", "Gardien"], ["خارج الصنف", "hors catégorie"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في الإحصائيات", "en statistiques"], ["في الإعلام الآلي", "en informatique"], ["في الطاقة والمناجم", "en énergie et mines"],
  ["في الوثائق والمحفوظات", "en documentation et archives"], ["في المختبر و الصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر و الصيانة", "en laboratoire et maintenance"],
  ["في المختبر والصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر و الصيانة", "en laboratoire et maintenance"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
  ["في المختبر والصيانة", "en laboratoire et maintenance"]
];
const rankEnglish = rankFrench.map(([source, fr]) => [source, ({
  "Traducteur-interprète en chef": "Chief translator-interpreter", "Analyste en chef": "Chief analyst",
  "Ingénieur en chef": "Chief engineer", "Documentaliste archiviste en chef": "Chief records archivist",
  "Administrateur conseiller": "Counsellor administrator", "Traducteur-interprète principal": "Principal translator-interpreter",
  "Traducteur-interprète spécialisé": "Specialist translator-interpreter", "Traducteur-interprète": "Translator-interpreter",
  "Analyste principal": "Principal analyst", "Analyste économique": "Economic analyst", "Analyste": "Analyst",
  "Ingénieur principal": "Principal engineer", "Ingénieur d’État": "State engineer", "Ingénieur d’application": "Application engineer",
  "Assistant ingénieur de niveau 2": "Assistant engineer, level 2", "Assistant ingénieur de niveau 1": "Assistant engineer, level 1",
  "Documentaliste archiviste principal": "Principal records archivist", "Documentaliste archiviste analyste": "Records archivist analyst",
  "Assistant documentaliste archiviste principal": "Assistant principal records archivist", "Assistant documentaliste archiviste": "Assistant records archivist",
  "Documentaliste archiviste": "Records archivist", "Technicien supérieur": "Senior technician", "Secrétaire principal de direction": "Senior executive secretary",
  "Secrétaire de direction": "Executive secretary", "Comptable administratif principal": "Principal administrative accountant",
  "Comptable administratif": "Administrative accountant", "Attaché principal d’administration": "Principal administrative attaché",
  "Attaché d’administration": "Administrative attaché", "Agent principal d’administration": "Principal administrative officer",
  "Agent d’administration": "Administrative officer", "Adjoint technique": "Technical assistant", "Agent technique": "Technical officer",
  "Agent de saisie": "Data entry officer", "Agent de bureau": "Office assistant", "Secrétaire": "Secretary",
  "Ouvrier professionnel hors catégorie": "Professional worker, out of grade", "Ouvrier professionnel de 1re catégorie": "Professional worker, category 1",
  "Ouvrier professionnel de 2e catégorie": "Professional worker, category 2", "Ouvrier professionnel de 3e catégorie": "Professional worker, category 3",
  "Ouvrier professionnel de niveau 4": "Professional worker, level 4", "Ouvrier professionnel de niveau 3": "Professional worker, level 3",
  "Ouvrier professionnel de niveau 2": "Professional worker, level 2", "Ouvrier professionnel de niveau 1": "Professional worker, level 1",
  "Conducteur automobile de 1re catégorie": "Driver, category 1", "Conducteur automobile de 2e catégorie": "Driver, category 2",
  "Conducteur automobile de niveau 3 et chef de parc": "Driver, level 3 and fleet supervisor", "Conducteur automobile de niveau 3": "Driver, level 3",
  "Conducteur automobile de niveau 2": "Driver, level 2", "Conducteur automobile de niveau 1": "Driver, level 1",
  "Appariteur principal": "Principal usher", "Appariteur": "Usher", "Agent de prévention de niveau 2": "Prevention officer, level 2",
  "Agent de prévention de niveau 1": "Prevention officer, level 1", "Agent de service de niveau 3": "Service officer, level 3",
  "Agent de service de niveau 2": "Service officer, level 2", "Agent de service de niveau 1": "Service officer, level 1",
  "Gardien": "Guard"
}[fr] ?? fr) ]);

const rankTerms = {
  fr: [
    ["معاون تقني", "Adjoint technique"],
    ["عون تقني", "Agent technique"],

    ["مساعد محاسب إداري", "Aide-comptable administratif"],
    ["مساعد متصرف", "Administrateur adjoint"],
    ["مهندس التطبيقي", "Ingénieur d’application"],
    ["مهندس دولة", "Ingénieur d’État"],
    ["تقني سامي", "Technicien supérieur"],
    ["تقني", "Technicien"],
    ["في المخبر والصيانة", "en laboratoire et maintenance"],
    ["في المخبر و الصيانة", "en laboratoire et maintenance"],
    ["من المستوى", "de niveau"],

    ["مساعد مهندس مستوى 2", "Assistant ingénieur de niveau 2"], ["مساعد مهندس مستوى 1", "Assistant ingénieur de niveau 1"],
    ["رئيس الوثائقيين أمناء المحفوظات", "Documentaliste archiviste en chef"], ["رئيس المترجمين التراجمة", "Traducteur-interprète en chef"],
    ["رئيس المحللين", "Analyste en chef"], ["رئيس المهندسين", "Ingénieur en chef"], ["متصرف مستشار", "Administrateur conseiller"],
    ["وثائقي أمين المحفوظات", "Documentaliste archiviste"], ["وثائقي أمين محفوظات", "Documentaliste archiviste"],
    ["المترجم - الترجمان", "Traducteur-interprète"], ["مترجم - الترجمان", "Traducteur-interprète"],
    ["المترجم", "Traducteur"], ["الترجمان", "Interprète"], ["محاسب إداري", "Comptable administratif"],
    ["كاتب مديرية", "Secrétaire de direction"], ["ملحق الإدارة", "Attaché d’administration"], ["ملحق للإدارة", "Attaché d’administration"],
    ["عون إدارة", "Agent d’administration"], ["عامل مهني", "Ouvrier professionnel"], ["سائق السيارات", "Conducteur automobile"],
    ["سائق السيارة", "Conducteur automobile"], ["عون الوقاية", "Agent de prévention"], ["عون الخدمة", "Agent de service"],
    ["عون خدمة", "Agent de service"], ["تقني سامي", "Technicien supérieur"], ["مساعد مهندس", "Assistant ingénieur"],
    ["مهندس رئيسي", "Ingénieur principal"], ["مهندس الدولة", "Ingénieur d’État"], ["مهندس تطبيقي", "Ingénieur d’application"],
    ["مهندس التطبيق", "Ingénieur d’application"], ["مهندس", "Ingénieur"], ["متصرف", "Administrateur"], ["محلل", "Analyste"],
    ["رئيسي", "principal"], ["رئيس", "Chef"], ["كاتب", "Secrétaire"], ["حاجب", "Appariteur"], ["حارس", "Gardien"],
    ["معاون تقني", "Adjoint technique"], ["عون تقني", "Agent technique"], ["عون مكتب", "Agent de bureau"],
    ["عون حفظ البيانات", "Agent de saisie"], ["خارج الصنف", "hors catégorie"], ["من الصنف الأول", "de 1re catégorie"],
    ["من الصنف الثاني", "de 2e catégorie"], ["من الصنف الثالث", "de 3e catégorie"], ["من المستوى الرابع", "de niveau 4"],
    ["من المستوى الثالث", "de niveau 3"], ["من المستوى الثاني", "de niveau 2"], ["من المستوى الأول", "de niveau 1"],
    ["في الطاقة والمناجم", "en énergie et mines"], ["في الإحصائيات", "en statistiques"], ["في الإعلام الآلي", "en informatique"],
    ["في الوثائق والمحفوظات", "en documentation et archives"], ["في المختبر والصيانة", "en laboratoire et maintenance"],
    ["في المختبر و الصيانة", "en laboratoire et maintenance"]
  ],
  en: [
    ["معاون تقني", "Technical assistant"],
    ["عون تقني", "Technical officer"],

    ["مساعد محاسب إداري", "Assistant administrative accountant"],
    ["مساعد متصرف", "Assistant administrator"],
    ["مهندس التطبيقي", "Application engineer"],
    ["مهندس دولة", "State engineer"],
    ["تقني سامي", "Senior technician"],
    ["تقني", "Technician"],
    ["في المخبر والصيانة", "in laboratory and maintenance"],
    ["في المخبر و الصيانة", "in laboratory and maintenance"],
    ["من المستوى", "level"],

    ["مساعد مهندس مستوى 2", "Assistant engineer, level 2"], ["مساعد مهندس مستوى 1", "Assistant engineer, level 1"],
    ["رئيس الوثائقيين أمناء المحفوظات", "Chief records archivist"], ["رئيس المترجمين التراجمة", "Chief translator-interpreter"],
    ["رئيس المحللين", "Chief analyst"], ["رئيس المهندسين", "Chief engineer"], ["متصرف مستشار", "Counsellor administrator"],
    ["وثائقي أمين المحفوظات", "Records archivist"], ["وثائقي أمين محفوظات", "Records archivist"],
    ["المترجم - الترجمان", "Translator-interpreter"], ["مترجم - الترجمان", "Translator-interpreter"],
    ["المترجم", "Translator"], ["الترجمان", "Interpreter"], ["محاسب إداري", "Administrative accountant"],
    ["كاتب مديرية", "Executive secretary"], ["ملحق الإدارة", "Administrative attaché"], ["ملحق للإدارة", "Administrative attaché"],
    ["عون إدارة", "Administrative officer"], ["عامل مهني", "Professional worker"], ["سائق السيارات", "Driver"],
    ["سائق السيارة", "Driver"], ["عون الوقاية", "Prevention officer"], ["عون الخدمة", "Service officer"],
    ["عون خدمة", "Service officer"], ["تقني سامي", "Senior technician"], ["مساعد مهندس", "Assistant engineer"],
    ["مهندس رئيسي", "Principal engineer"], ["مهندس الدولة", "State engineer"], ["مهندس تطبيقي", "Application engineer"],
    ["مهندس التطبيق", "Application engineer"], ["مهندس", "Engineer"], ["متصرف", "Administrator"], ["محلل", "Analyst"],
    ["رئيسي", "principal"], ["رئيس", "Chief"], ["كاتب", "Secretary"], ["حاجب", "Usher"], ["حارس", "Guard"],
    ["معاون تقني", "Technical assistant"], ["عون تقني", "Technical officer"], ["عون مكتب", "Office assistant"],
    ["عون حفظ البيانات", "Data entry officer"], ["خارج الصنف", "out of grade"], ["من الصنف الأول", "category 1"],
    ["من الصنف الثاني", "category 2"], ["من الصنف الثالث", "category 3"], ["من المستوى الرابع", "level 4"],
    ["من المستوى الثالث", "level 3"], ["من المستوى الثاني", "level 2"], ["من المستوى الأول", "level 1"],
    ["في الطاقة والمناجم", "in energy and mines"], ["في الإحصائيات", "in statistics"], ["في الإعلام الآلي", "in computing"],
    ["في الوثائق والمحفوظات", "in documentation and archives"], ["في المختبر والصيانة", "in laboratory and maintenance"],
    ["في المختبر و الصيانة", "in laboratory and maintenance"]
  ]
};


const localizedOptions = (values, frenchMap, englishMap, sourceRange, fallbackFrench, fallbackEnglish) => Object.freeze(values.map(sourceValue => {
  const value = normalizeOptionText(sourceValue);
  const fr = frenchMap.get(value) ?? fallbackFrench?.(value) ?? value;
  const en = englishMap.get(value) ?? fallbackEnglish?.(value) ?? value;
  return Object.freeze({ value, sourceValue, label: label(`${fr} — ${sourceValue}`, `${en} — ${sourceValue}`, sourceValue) });
}));
const mapFrom = entries => new Map(entries.map(([source, translated]) => [normalizeOptionText(source), translated]));
const relationshipOptions = localizedOptions(dropdownValues.relationship,
  mapFrom(dropdownValues.relationshipTranslations.fr), mapFrom(dropdownValues.relationshipTranslations.en), "AG2:AG8");
const statusOptions = localizedOptions(dropdownValues.status,
  mapFrom(dropdownValues.statusTranslations.fr), mapFrom(dropdownValues.statusTranslations.en), "AK2:AK17");
const rankOptions = localizedOptions(dropdownValues.ranks,
  mapFrom(rankFrench), mapFrom(rankEnglish), "AB2:AB93",
  value => replaceTerms(value, rankTerms.fr), value => replaceTerms(value, rankTerms.en));
const gradeOptions = Object.freeze(dropdownValues.grades.map(value => Object.freeze({
  value: String(value), sourceValue: value, label: label(`Échelon ${value}`, `Step ${value}`, String(value))
})));

const seniorityOptions = Object.freeze(seniorityHeaders.map((value, index) => Object.freeze({
  value, sourceValue: value, label: label(`${index * 2} ans`, `${index * 2} years`, value)
})));
const text = (name, fr, en, ar, cell, sheet, extra = {}) => field(name, fr, en, ar, cell, sheet, "text", extra);
const date = (name, fr, en, ar, cell, sheet) => field(name, fr, en, ar, cell, sheet, "date");
const number = (name, fr, en, ar, cell, sheet, extra = {}) => field(name, fr, en, ar, cell, sheet, "number", extra);
const select = (name, fr, en, ar, cell, sheet, options) => field(name, fr, en, ar, cell, sheet, "select", {
  options, sourceRange: options === relationshipOptions ? "AG2:AG8" : options === statusOptions ? "AK2:AK17" : options === rankOptions ? "AB2:AB93" : "Tableau2[[#Headers],[0]:[12]]",
  ...(["recruitmentGrade", "currentGrade"].includes(name) ? { maxLength: 180 } : {})
});

const initialFields = [
  text("internalCode", "Code interne", "Internal code", "الرقم التعريفي الداخلي", "B2", initialSheet, {
    required: false, readonly: true, disabled: true, pending: true,
    pendingLabel: label("En attente des règles d’attribution", "Pending assignment rules", "بانتظار قواعد التخصيص")
  }),
  text("firstName", "Prénom", "First name", "الاسم", "B4", initialSheet, { required: false, readonly: true, disabled: true }),
  text("familyName", "Nom", "Family name", "اللقب", "F4", initialSheet, { required: false, readonly: true, disabled: true }),
  select("employmentRelationship", "Nature de la relation de travail", "Employment relationship", "طبيعة علاقة العمل", "B6", initialSheet, relationshipOptions),
  select("recruitmentGrade", "Grade actuel", "Current grade", "الرتبة الحالية", "B8", initialSheet, rankOptions),
  select("administrativeStatus", "Situation administrative", "Administrative status", "الوضعية الإدارية", "G2", "bas_situ_adm_pre_recru", statusOptions),
  date("recruitmentStartDate", "Date de prise de fonction", "Start date", "ابتداء من", "F8", initialSheet),
  text("recruitmentDecisionNumber", "Numéro de la décision ou de l’arrêté", "Decision or order number", "رقم القرار أو المقرر", "B10", initialSheet),
  date("recruitmentDecisionDate", "Date de la décision ou de l’arrêté", "Decision or order date", "تاريخ القرار أو المقرر", "F10", initialSheet),
  text("recruitmentFinancialVisaNumber", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي", "B12", initialSheet),
  date("recruitmentFinancialVisaDate", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي", "F12", initialSheet),
  text("seniorFunction", "Intitulé de la fonction supérieure", "Senior function title", "تسمية الوظيفة العليا", "B14", initialSheet, { maxLength: 180 }),
  date("seniorFunctionStartDate", "Date de prise de fonction", "Start date", "ابتداء من", "F14", initialSheet),
  text("seniorFunctionDecisionNumber", "Numéro de la décision ou de l’arrêté", "Decision or order number", "رقم القرار أو المقرر", "B16", initialSheet),
  date("seniorFunctionDecisionDate", "Date de la décision ou de l’arrêté", "Decision or order date", "تاريخ القرار أو المقرر", "F16", initialSheet),
  text("seniorFunctionDgfpVisaNumber", "Numéro du visa de la DGFP", "DGFP visa number", "رقم تأشيرة م.ع.و.ع", "B18", initialSheet),
  date("seniorFunctionDgfpVisaDate", "Date du visa de la DGFP", "DGFP visa date", "تاريخ تأشيرة م.ع.و.ع", "F18", initialSheet),
  text("seniorFunctionFinancialVisaNumber", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي", "B20", initialSheet),
  date("seniorFunctionFinancialVisaDate", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي", "F20", initialSheet),
  field("category", "Catégorie", "Category", "الصنف", "B22", initialSheet, "select", { options: functionCategoryOptions }),
  field("seniorFunctionSeniority", "Ancienneté dans la fonction supérieure", "Seniority in the senior function", "الأقدمية في الوظيفة العليا", "B24", initialSheet, "select", { options: seniorityOptions, sourceRange: "Tableau7[[#Headers],[0]:[(24) سنة]]" }),
  number("seniorFunctionIndex", "Indice", "Index", "الرقم الاستدلالي", "F24", initialSheet)
];

const currentFields = [
  text("internalCode", "Code interne", "Internal code", "الرقم التعريفي الداخلي", "B2", currentSheet, {
    required: false, readonly: true, disabled: true, pending: true,
    pendingLabel: label("En attente des règles d’attribution", "Pending assignment rules", "بانتظار قواعد التخصيص")
  }),
  text("firstName", "Prénom", "First name", "الاسم", "B4", currentSheet, { required: false, readonly: true, disabled: true }),
  text("familyName", "Nom", "Family name", "اللقب", "F4", currentSheet, { required: false, readonly: true, disabled: true }),
  select("employmentRelationship", "Nature de la relation de travail", "Employment relationship", "طبيعة علاقة العمل", "B6", currentSheet, relationshipOptions),
  select("administrativeStatus", "Situation administrative", "Administrative status", "الوضعية الإدارية", "B8", currentSheet, statusOptions),
  date("statusEffectiveDate", "Date de prise d’effet", "Effective date", "ابتداء من", "F8", currentSheet),
  text("statusDecisionNumber", "Numéro de la décision ou de l’arrêté", "Decision or order number", "رقم القرار أو المقرر", "B10", currentSheet),
  date("statusDecisionDate", "Date de la décision ou de l’arrêté", "Decision or order date", "تاريخ القرار أو المقرر", "F10", currentSheet),
  text("statusFinancialVisaNumber", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي", "B12", currentSheet),
  date("statusFinancialVisaDate", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي", "F12", currentSheet),
  select("currentGrade", "Grade actuel", "Current grade", "الرتبة الحالية", "B14", currentSheet, rankOptions),
  date("gradeEffectiveDate", "Date de prise d’effet", "Effective date", "ابتداء من", "F14", currentSheet),
  text("gradeDecisionNumber", "Numéro de la décision ou de l’arrêté", "Decision or order number", "رقم القرار أو المقرر", "B16", currentSheet),
  date("gradeDecisionDate", "Date de la décision ou de l’arrêté", "Decision or order date", "تاريخ القرار أو المقرر", "F16", currentSheet),
  text("gradeFinancialVisaNumber", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي", "B18", currentSheet),
  date("gradeFinancialVisaDate", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي", "F18", currentSheet),
  number("gradeCategory", "Catégorie", "Category", "الصنف", "B20", currentSheet),
  select("gradeStep", "Échelon", "Step", "الدرجة", "B22", currentSheet, gradeOptions),
  date("gradeStepEffectiveDate", "Date de prise d’effet", "Effective date", "ابتداء من", "F22", currentSheet),
  number("gradeIndex", "Indice", "Index", "الرقم الإستدلالي", "B24", currentSheet),
  text("seniorPosition", "Poste supérieur", "Senior position", "المنصب العالي", "B26", currentSheet),
  date("seniorPositionStartDate", "Date de prise de fonction", "Start date", "ابتداء من", "F26", currentSheet),
  text("seniorPositionDecisionNumber", "Numéro de la décision ou de l’arrêté", "Decision or order number", "رقم القرار أو المقرر", "B28", currentSheet),
  date("seniorPositionDecisionDate", "Date de la décision ou de l’arrêté", "Decision or order date", "تاريخ القرار أو المقرر", "F28", currentSheet),
  text("seniorPositionFinancialVisaNumber", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي", "B30", currentSheet),
  date("seniorPositionFinancialVisaDate", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي", "F30", currentSheet),
  number("seniorPositionLevel", "Niveau", "Level", "المستوى", "B32", currentSheet),
  number("indexAllowance", "Majoration indiciaire", "Index allowance", "الزيادة الاستدلالية", "F32", currentSheet),
  text("seniorFunction", "Intitulé de la fonction supérieure", "Senior function title", "تسمية الوظيفة العليا", "B35", currentSheet, { maxLength: 180 }),
  date("seniorFunctionStartDate", "Date de prise d’effet", "Effective date", "ابتداء من", "F35", currentSheet),
  text("seniorFunctionDecisionNumber", "Numéro de la décision ou de l’arrêté", "Decision or order number", "رقم القرار أو المقرر", "B37", currentSheet),
  date("seniorFunctionDecisionDate", "Date de la décision ou de l’arrêté", "Decision or order date", "تاريخ القرار أو المقرر", "F37", currentSheet),
  text("seniorFunctionDgfpVisaNumber", "Numéro du visa de la DGFP", "DGFP visa number", "رقم تأشيرة م.ع.و.ع", "B39", currentSheet),
  date("seniorFunctionDgfpVisaDate", "Date du visa de la DGFP", "DGFP visa date", "تاريخ تأشيرة م.ع.و.ع", "F39", currentSheet),
  text("seniorFunctionFinancialVisaNumber", "Numéro du visa du contrôleur financier", "Financial controller visa number", "رقم تأشيرة المراقب المالي", "B41", currentSheet),
  date("seniorFunctionFinancialVisaDate", "Date du visa du contrôleur financier", "Financial controller visa date", "تاريخ تأشيرة المراقب المالي", "F41", currentSheet),
  field("seniorFunctionCategory", "Catégorie", "Category", "الصنف", "B43", currentSheet, "select", { options: functionCategoryOptions }),
  field("seniorFunctionSeniority", "Ancienneté dans la fonction supérieure", "Seniority in the senior function", "الأقدمية في الوظيفة العليا", "B45", currentSheet, "select", { options: seniorityOptions, sourceRange: "Tableau7[[#Headers],[0]:[(24) سنة]]" }),
  number("seniorFunctionIndex", "Indice", "Index", "الرقم الإستدلالي", "F45", currentSheet)
];

const group = (id, fr, en, ar, fields) => Object.freeze({ id, title: label(fr, en, ar), fields: Object.freeze(fields) });
const forms = {
  careerInitialSituation: Object.freeze({
    fields: Object.freeze(initialFields),
    groups: Object.freeze([
      group("identity", "Identité", "Identity", "الهوية", ["internalCode", "firstName", "familyName"]),
      group("employment", "Situation au recrutement", "Recruitment details", "الوضعية عند التوظيف", ["employmentRelationship", "recruitmentGrade", "administrativeStatus", "recruitmentStartDate", "recruitmentDecisionNumber", "recruitmentDecisionDate", "recruitmentFinancialVisaNumber", "recruitmentFinancialVisaDate"]),
      group("senior-function", "Fonction supérieure", "Senior function", "الوظيفة العليا", ["seniorFunction", "seniorFunctionStartDate", "seniorFunctionDecisionNumber", "seniorFunctionDecisionDate", "seniorFunctionDgfpVisaNumber", "seniorFunctionDgfpVisaDate", "seniorFunctionFinancialVisaNumber", "seniorFunctionFinancialVisaDate", "category", "seniorFunctionSeniority", "seniorFunctionIndex"])
    ])
  }),
  careerCurrentSituation: Object.freeze({
    fields: Object.freeze(currentFields),
    groups: Object.freeze([
      group("identity", "Identité", "Identity", "الهوية", ["internalCode", "firstName", "familyName"]),
      group("administrative-status", "Situation administrative", "Administrative status", "الوضعية الإدارية", ["employmentRelationship", "administrativeStatus", "statusEffectiveDate", "statusDecisionNumber", "statusDecisionDate", "statusFinancialVisaNumber", "statusFinancialVisaDate"]),
      group("grade", "Grade", "Grade", "الرتبة", ["currentGrade", "gradeEffectiveDate", "gradeDecisionNumber", "gradeDecisionDate", "gradeFinancialVisaNumber", "gradeFinancialVisaDate", "gradeCategory", "gradeStep", "gradeStepEffectiveDate", "gradeIndex"]),
      group("position", "Poste supérieur", "Senior position", "المنصب العالي", ["seniorPosition", "seniorPositionStartDate", "seniorPositionDecisionNumber", "seniorPositionDecisionDate", "seniorPositionFinancialVisaNumber", "seniorPositionFinancialVisaDate", "seniorPositionLevel", "indexAllowance"]),
      group("senior-function", "Fonction supérieure", "Senior function", "الوظيفة العليا", ["seniorFunction", "seniorFunctionStartDate", "seniorFunctionDecisionNumber", "seniorFunctionDecisionDate", "seniorFunctionDgfpVisaNumber", "seniorFunctionDgfpVisaDate", "seniorFunctionFinancialVisaNumber", "seniorFunctionFinancialVisaDate", "seniorFunctionCategory", "seniorFunctionSeniority", "seniorFunctionIndex"])
    ])
  })
};

export const administrativeStatusForms = Object.freeze(forms);
