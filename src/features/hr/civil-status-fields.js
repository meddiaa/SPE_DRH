const label = (fr, en, ar) => Object.freeze({ fr, en, ar });
const option = (value, fr = value, en = value, ar = value) => Object.freeze({
  value, label: label(fr, en, ar)
});

const genderOptions = Object.freeze([
  option("ذكر", "Masculin", "Male", "ذكر"),
  option("أنثى", "Féminin", "Female", "أنثى")
]);
const maritalOptions = Object.freeze([
  option("أعزب", "Célibataire", "Single", "أعزب"),
  option("عزباء", "Célibataire", "Single", "عزباء"),
  option("متزوج", "Marié", "Married", "متزوج"),
  option("متزوجة", "Mariée", "Married", "متزوجة"),
  option("أرمل", "Veuf", "Widowed", "أرمل"),
  option("أرملة", "Veuve", "Widowed", "أرملة")
]);

const wilayaNames = [
  "أدرار", "الشلف", "الأغواط", "أم البواقي", "باتنة", "بجاية", "بسكرة", "بشار", "البليدة", "البويرة",
  "تمنراست", "تبسة", "تلمسان", "تيارت", "تيزي وزو", "الجزائر", "الجلفة", "جيجل", "سطيف", "سعيدة",
  "سكيكدة", "سيدي بلعباس", "عنابة", "قالمة", "قسنطينة", "المدية", "مستغانم", "المسيلة", "معسكر", "ورقلة",
  "وهران", "البيض", "إليزي", "برج بوعريريج", "بومرداس", "الطارف", "تندوف", "تيسمسيلت", "الوادي", "خنشلة",
  "سوق أهراس", "تيبازة", "ميلة", "عين الدفلى", "النعامة", "عين تموشنت", "غرداية", "غليزان", "تيميمون",
  "برج باجي مختار", "أولاد جلال", "بني عباس", "عين صالح", "عين قزام", "تقرت", "جانت", "المغير", "المنيعة",
  "آفلو", "بريكة", "القنطرة", "بير العاتر", "العريشة", "قصر الشلالة", "عين وسارة", "مسعد", "قصر البخاري",
  "بوسعادة", "الأبيض سيدي الشيخ"
];
const wilayaDisplayNames = [
  ["Adrar", "Adrar"], ["Chlef", "Chlef"], ["Laghouat", "Laghouat"], ["Oum El Bouaghi", "Oum El Bouaghi"],
  ["Batna", "Batna"], ["Béjaïa", "Bejaia"], ["Biskra", "Biskra"], ["Béchar", "Bechar"], ["Blida", "Blida"],
  ["Bouira", "Bouira"], ["Tamanrasset", "Tamanrasset"], ["Tébessa", "Tebessa"], ["Tlemcen", "Tlemcen"],
  ["Tiaret", "Tiaret"], ["Tizi Ouzou", "Tizi Ouzou"], ["Alger", "Algiers"], ["Djelfa", "Djelfa"], ["Jijel", "Jijel"],
  ["Sétif", "Setif"], ["Saïda", "Saida"], ["Skikda", "Skikda"], ["Sidi Bel Abbès", "Sidi Bel Abbes"],
  ["Annaba", "Annaba"], ["Guelma", "Guelma"], ["Constantine", "Constantine"], ["Médéa", "Medea"],
  ["Mostaganem", "Mostaganem"], ["M'Sila", "M'Sila"], ["Mascara", "Mascara"], ["Ouargla", "Ouargla"],
  ["Oran", "Oran"], ["El Bayadh", "El Bayadh"], ["Illizi", "Illizi"], ["Bordj Bou Arréridj", "Bordj Bou Arreridj"],
  ["Boumerdès", "Boumerdes"], ["El Tarf", "El Tarf"], ["Tindouf", "Tindouf"], ["Tissemsilt", "Tissemsilt"],
  ["El Oued", "El Oued"], ["Khenchela", "Khenchela"], ["Souk Ahras", "Souk Ahras"], ["Tipaza", "Tipaza"],
  ["Mila", "Mila"], ["Aïn Defla", "Ain Defla"], ["Naâma", "Naama"], ["Aïn Témouchent", "Ain Temouchent"],
  ["Ghardaïa", "Ghardaia"], ["Relizane", "Relizane"], ["Timimoun", "Timimoun"], ["Bordj Badji Mokhtar", "Bordj Badji Mokhtar"],
  ["Ouled Djellal", "Ouled Djellal"], ["Béni Abbès", "Beni Abbes"], ["In Salah", "In Salah"], ["In Guezzam", "In Guezzam"],
  ["Touggourt", "Touggourt"], ["Djanet", "Djanet"], ["El M'Ghair", "El M'Ghair"], ["El Meniaa", "El Meniaa"],
  ["Aflou", "Aflou"], ["Barika", "Barika"], ["El Kantara", "El Kantara"], ["Bir el Ater", "Bir el Ater"],
  ["El Aricha", "El Aricha"], ["Ksar Chellala", "Ksar Chellala"], ["Aïn Oussera", "Ain Oussera"], ["Messaad", "Messaad"],
  ["Ksar el Boukhari", "Ksar el Boukhari"], ["Bou Saâda", "Bou Saada"], ["El Abiodh Sidi Cheikh", "El Abiodh Sidi Cheikh"]
];
const wilayaOptions = Object.freeze(wilayaNames.map((name, index) => option(name, wilayaDisplayNames[index][0], wilayaDisplayNames[index][1], name)));
const yesNoOptions = Object.freeze([
  option("نعم", "Oui", "Yes", "نعم"),
  option("لا", "Non", "No", "لا")
]);

const field = (name, fr, en, ar, type = "text", options = undefined, extra = {}) => Object.freeze({
  id: name,
  name,
  key: name,
  label: label(fr, en, ar),
  type,
  required: true,
  maxLength: 120,
  direction: "ltr",
  ...((options && { options }) || {}),
  ...extra
});

export const civilStatusFields = Object.freeze([
  field("firstNameAr", "Prénom en arabe", "First name in Arabic", "الاسم", "text", undefined, { maxLength: 100, nameScript: "Arabic", direction: "rtl", sourceCell: "B2" }),
  field("familyNameAr", "Nom en arabe", "Family name in Arabic", "اللقب", "text", undefined, { maxLength: 100, nameScript: "Arabic", direction: "rtl", sourceCell: "B4" }),
  field("familyNameLatin", "Nom de famille en caractères latins", "Family name in Latin characters", "اللقب بالحروف اللاتينية", "text", undefined, { maxLength: 100, nameScript: "Latin", sourceCell: "B6" }),
  field("firstNameLatin", "Prénom en caractères latins", "First name in Latin characters", "الاسم بالحروف اللاتينية", "text", undefined, { maxLength: 100, nameScript: "Latin", sourceCell: "B8" }),
  field("birthDate", "Date de naissance", "Date of birth", "تاريخ الميلاد", "date", undefined, { sourceCell: "B10" }),
  field("birthWilaya", "Wilaya de naissance", "Birth wilaya", "الولاية", "select", wilayaOptions, { sourceCell: "F2", sourceRange: "AQ1:AQ70" }),
  field("birthDaira", "Daïra de naissance", "Birth daira", "الدائرة", "text", undefined, { sourceCell: "F4", maxLength: 100, direction: "auto" }),
  field("birthCommune", "Commune de naissance", "Birth commune", "البلدية", "text", undefined, { sourceCell: "F6", maxLength: 100, direction: "auto" }),
  field("birthPlace", "Lieu de naissance", "Place of birth", "المكان", "text", undefined, { sourceCell: "F8", maxLength: 120, direction: "auto" }),
  field("birthDateEstimated", "Date de naissance présumée", "Presumed date of birth", "تاريخ الميلاد مفترض", "select", yesNoOptions, { sourceCell: "F10", sourceRange: "AU1:AU2" }),
  field("fatherFirstNameAr", "Prénom du père en arabe", "Father’s first name in Arabic", "اسم الأب", "text", undefined, { sourceCell: "B12", maxLength: 100, nameScript: "Arabic", direction: "rtl" }),
  field("fatherFirstNameLatin", "Prénom du père en caractères latins", "Father’s first name in Latin characters", "اسم الأب بالحروف اللاتينية", "text", undefined, { sourceCell: "F12", maxLength: 100, nameScript: "Latin" }),
  field("motherFirstNameAr", "Prénom de la mère en arabe", "Mother’s first name in Arabic", "اسم الأم", "text", undefined, { sourceCell: "B14", maxLength: 100, nameScript: "Arabic", direction: "rtl" }),
  field("motherFirstNameLatin", "Prénom de la mère en caractères latins", "Mother’s first name in Latin characters", "اسم الأم بالحروف اللاتينية", "text", undefined, { sourceCell: "F14", maxLength: 100, nameScript: "Latin" }),
  field("motherFamilyNameAr", "Nom de la mère en arabe", "Mother’s family name in Arabic", "لقب الأم", "text", undefined, { sourceCell: "B16", maxLength: 100, nameScript: "Arabic", direction: "rtl" }),
  field("motherFamilyNameLatin", "Nom de la mère en caractères latins", "Mother’s family name in Latin characters", "لقب الأم بالحروف اللاتينية", "text", undefined, { sourceCell: "F16", maxLength: 100, nameScript: "Latin" }),
  field("gender", "Sexe", "Gender", "الجنس", "select", genderOptions, { sourceCell: "B18", sourceRange: "AH2:AH3" }),
  field("maritalStatus", "Situation familiale", "Marital status", "الحالة العائلية", "select", maritalOptions, { sourceCell: "B20", sourceRange: "AI2:AI8" }),
  field("childrenCount", "Nombre d’enfants", "Number of children", "عدد الأولاد", "number", undefined, { sourceCell: "F20", inputMode: "numeric", min: 0, step: 1 }),
  field("nin", "Numéro d’identification national (NIN)", "National identification number (NIN)", "رقم التعريف الوطني (NIN)", "text", undefined, { sourceCell: "B22", inputMode: "numeric", maxLength: 18, validationRule: "nin" }),
  field("socialSecurityNumber", "Numéro de sécurité sociale", "Social security number", "رقم الضمان الاجتماعي", "text", undefined, { sourceCell: "F22", inputMode: "numeric", maxLength: 14, validationRule: "socialSecurityNumber" }),
  field("address", "Adresse", "Address", "العنوان", "textarea", undefined, { sourceCell: "F24", maxLength: 300, direction: "auto" }),
  field("phone", "Numéro de téléphone", "Phone number", "رقم الهاتف", "tel", undefined, { sourceCell: "F26", inputMode: "numeric", maxLength: 10, validationRule: "phone" }),
  field("birthActNumber", "Numéro d’acte de naissance", "Birth certificate record number", "رقم عقد الميلاد", "text", undefined, {
    required: false, readonly: true, disabled: true, maxLength: 4,
    derivedFrom: "nin:11-14", inputMode: "numeric"
  }),
  field("internalCode", "Code interne", "Internal code", "الرمز الداخلي", "text", undefined, {
    sourceCell: "B24", required: false, readonly: true, disabled: true, maxLength: 64,
    pending: true,
    pendingLabel: label("En attente d’une attribution officielle", "Pending official assignment", "بانتظار التخصيص الرسمي")
  })
]);

const group = (id, fr, en, ar, fields) => Object.freeze({ id, title: label(fr, en, ar), fields: Object.freeze(fields) });
export const civilStatusGroups = Object.freeze([
  group("identity", "Identité", "Identity", "الهوية", ["firstNameAr", "familyNameAr", "familyNameLatin", "firstNameLatin", "nin"]),
  group("birth", "Naissance", "Birth", "الميلاد", ["birthDate", "birthActNumber", "birthWilaya", "birthDaira", "birthCommune", "birthPlace", "birthDateEstimated"]),
  group("parents", "Parents", "Parents", "الوالدان", ["fatherFirstNameAr", "fatherFirstNameLatin", "motherFirstNameAr", "motherFirstNameLatin", "motherFamilyNameAr", "motherFamilyNameLatin"]),
  group("family", "Situation familiale", "Family status", "الوضعية العائلية", ["gender", "maritalStatus", "childrenCount"]),
  group("contact", "Contact", "Contact", "الاتصال", ["socialSecurityNumber", "address", "phone"]),
  group("code", "Code interne", "Internal code", "الرمز الداخلي", ["internalCode"])
]);
