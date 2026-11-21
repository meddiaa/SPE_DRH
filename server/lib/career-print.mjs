import { readFileSync } from "node:fs";
import { civilStatusFields, savedCivilStatusGroups } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { isFormReferenceField, resolveFormReferenceField } from "../../src/features/hr/form-reference-fields.js";

const sections = [
  { id: "civil", key: "civil", labels: { fr: "État civil", en: "Civil status", ar: "الحالة المدنية" },
    empty: { fr: "Aucun dossier d’état civil enregistré", en: "No civil status record is saved", ar: "لا يوجد سجل للحالة المدنية" },
    fields: civilStatusFields },
  { id: "initial", key: "careerInitialSituation", labels: { fr: "Situation administrative initiale", en: "Initial administrative situation", ar: "الوضعية الإدارية الأولية" },
    empty: { fr: "Aucun dossier de situation initiale enregistré", en: "No initial administrative record is saved", ar: "لا يوجد سجل للوضعية الإدارية الأولية" },
    form: administrativeStatusForms.careerInitialSituation },
  { id: "current", key: "careerCurrentSituation", labels: { fr: "Situation administrative actuelle", en: "Current administrative situation", ar: "الوضعية الإدارية الحالية" },
    empty: { fr: "Aucun dossier de situation actuelle enregistré", en: "No current administrative record is saved", ar: "لا يوجد سجل للوضعية الحالية" },
    form: administrativeStatusForms.careerCurrentSituation }
];

const text = {
  fr: { republic: "République algérienne démocratique et populaire", ministry: "Ministère des Hydrocarbures",
    title: "Dossier de carrière", notice: "Dossier interne du personnel", generated: "Généré le", employee: "Agent",
    employeeNumber: "Matricule", internalCode: "Code interne", blank: "—" },
  en: { republic: "People’s Democratic Republic of Algeria", ministry: "Ministry of Hydrocarbons",
    title: "Career dossier", notice: "Internal personnel dossier", generated: "Generated", employee: "Employee",
    employeeNumber: "Employee number", internalCode: "Internal code", blank: "—" },
  ar: { republic: "الجمهورية الجزائرية الديمقراطية الشعبية", ministry: "وزارة المحروقات",
    title: "الملف المهني", notice: "ملف داخلي للموظفين", generated: "تاريخ الإنشاء", employee: "الموظف",
    employeeNumber: "رقم الموظف", internalCode: "الرمز الداخلي", blank: "—" }
};

const careerPrintStyles = readFileSync(new URL("../../src/features/hr/career-print.css", import.meta.url), "utf8");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/gu, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function localized(value, lang, fallback = "") {
  if (value && typeof value === "object") return value[lang] ?? value.en ?? value.fr ?? value.ar ?? fallback;
  return value ?? fallback;
}

function snapshotFor(container, record, versionKey, idKey) {
  const snapshots = Array.isArray(container?.snapshots) ? container.snapshots : [];
  const wanted = record?.[versionKey];
  if (wanted !== undefined && wanted !== null) {
    return snapshots.find(snapshot => Number(snapshot?.[idKey]) === Number(wanted)) ?? null;
  }
  return container?.active ?? null;
}

function optionFromFormSnapshot(field, value, catalog, recordData, lang) {
  if (!isFormReferenceField(field)) return null;
  const resolved = resolveFormReferenceField(field, catalog, recordData);
  if (!Array.isArray(resolved.options) || resolved.options === field.options) return null;
  const found = resolved.options.find(option => String(option?.value) === String(value));
  return found ? localized(found.label, lang, String(value)) : null;
}

function careerReferenceValue(fieldName, value, data, lang) {
  const tableName = fieldName === "recruitmentGrade" || fieldName === "currentGrade" ? "rankCategoryTable"
    : fieldName === "seniorFunction" ? "seniorFunctionCategoryTable" : null;
  const rowKey = tableName === "rankCategoryTable" ? "rank" : "function";
  const rows = tableName ? data?.[tableName] : null;
  const row = Array.isArray(rows) ? rows.find(item => String(item?.[rowKey]) === String(value)) : null;
  return row ? localized(row.label ?? row.labels, lang, row[rowKey]) : null;
}

function fieldValue(field, value, lang, formData, referencesData, recordData) {
  if (value === null || value === undefined || value === "") return text[lang].blank;
  const formLabel = optionFromFormSnapshot(field, value, formData, recordData, lang);
  if (formLabel !== null) return formLabel;
  const referenceValue = careerReferenceValue(field.name, value, referencesData, lang);
  if (referenceValue !== null && referenceValue !== undefined) return referenceValue;
  return value;
}

function valueMarkup(value, field) {
  const content = escapeHtml(value);
  const direction = /(?:code|number|nin|socialSecurity|phone|index|category|count|level|step)/iu.test(field.name)
    ? "ltr" : field.direction === "rtl" ? "rtl" : "auto";
  return `<bdi dir="${direction}">${content}</bdi>`;
}

function renderGroups(section, record, lang, formSnapshot, referenceSnapshot) {
  const data = record?.data && typeof record.data === "object" ? record.data : {};
  const fieldMap = new Map((section.fields ?? section.form.fields).map(field => [field.name, field]));
  const groups = section.id === "civil" ? savedCivilStatusGroups(data) : section.form.groups;
  return groups.map(group => {
    const entries = group.fields.map(name => {
      const field = fieldMap.get(name);
      if (!field || !Object.hasOwn(data, name)) return "";
      const label = escapeHtml(localized(field.label, lang, name));
      const value = fieldValue(field, data[name], lang, formSnapshot?.data ?? formSnapshot,
        referenceSnapshot?.data ?? referenceSnapshot, data);
      return `<div class="field-row"><dt>${label}</dt><dd>${valueMarkup(value, field)}</dd></div>`;
    }).join("");
    return `<section class="group" aria-labelledby="${section.id}-${escapeHtml(group.id)}"><h3 id="${section.id}-${escapeHtml(group.id)}">${escapeHtml(localized(group.title, lang, group.id))}</h3><dl>${entries}</dl></section>`;
  }).join("");
}

export function renderCareerDossierHtml({ employee = {}, records = {}, references = {}, formReferences = {}, lang = "fr", stylesheetHref } = {}) {
  const language = ["fr", "en", "ar"].includes(lang) ? lang : "fr";
  const rtl = language === "ar";
  const copy = text[language];
  const stylePolicy = stylesheetHref ? "'self'" : "'unsafe-inline'";
  const stylesheet = stylesheetHref
    ? `<link rel="stylesheet" href="${escapeHtml(stylesheetHref)}">`
    : `<style>\n${careerPrintStyles}\n</style>`;
  const employeeName = [employee.firstName, employee.lastName].filter(value => value !== undefined && value !== null && value !== "").join(" ");
  const generatedAt = new Date().toISOString();
  const employeeMeta = [
    [copy.employeeNumber, employee.employeeNumber],
    [copy.internalCode, employee.internalCode]
  ].filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([label, value]) => `<div class="identity-item"><dt>${escapeHtml(label)}</dt><dd><bdi dir="ltr">${escapeHtml(value)}</bdi></dd></div>`).join("");

  const renderedSections = sections.map(section => {
    const record = records?.[section.id];
    const title = escapeHtml(section.labels[language]);
    if (!record?.data || typeof record.data !== "object") {
      return `<section class="record-section" aria-labelledby="section-${section.id}"><h2 id="section-${section.id}">${title}</h2><p class="empty">${escapeHtml(section.empty[language])}</p></section>`;
    }
    const formSnapshot = snapshotFor(formReferences, record, "formReferenceVersionId", "versionId");
    const referenceSnapshot = snapshotFor(references, record, "referenceVersionId", "id");
    return `<section class="record-section" aria-labelledby="section-${section.id}"><h2 id="section-${section.id}">${title}</h2>${renderGroups(section, record, language, formSnapshot, referenceSnapshot)}</section>`;
  }).join("");

  return `<!doctype html>
<html lang="${language}"${rtl ? ' dir="rtl"' : ' dir="ltr"'}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${stylePolicy}; font-src 'self'; img-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>${escapeHtml(copy.title)}</title>
${stylesheet}
</head>
<body>
<header><p class="republic">${escapeHtml(copy.republic)}</p><p class="ministry">${escapeHtml(copy.ministry)}</p><h1>${escapeHtml(copy.title)}</h1><p class="notice">${escapeHtml(copy.notice)}</p><p class="generated">${escapeHtml(copy.generated)}: <time datetime="${generatedAt}">${generatedAt}</time></p></header>
<dl class="identity"><div class="identity-name"><dt>${escapeHtml(copy.employee)}</dt><dd>${valueMarkup(employeeName || copy.blank, { name: "employeeName" })}</dd></div>${employeeMeta}</dl>
<main>${renderedSections}</main>
</body>
</html>`;
}
