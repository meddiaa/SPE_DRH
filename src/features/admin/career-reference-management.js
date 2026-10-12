import { hasPermission } from "../../app/access.js";
import { apiRequest } from "../../api/request.js";
import { algeriaToday, isValidCareerDate } from "../../shared/career-dates.js";
import { button, card, dialogCloseButton, h, pageHeading } from "../../ui/components.js";

const endpoint = "/api/admin/career-references";
const editableTables = Object.freeze([
  "gradeIndexTable", "seniorityIndexTable", "seniorPositionAllowanceTable", "rankCategoryTable", "seniorFunctionCategoryTable"
]);
const schemas = Object.freeze({
  gradeIndexTable: Object.freeze({ fields: Object.freeze([
    Object.freeze({ key: "group", kind: "text" }), Object.freeze({ key: "category", kind: "numberOrText" }),
    Object.freeze({ key: "minimumIndex", kind: "number" }), Object.freeze({ key: "steps", kind: "numberArray" })
  ]) }),
  seniorityIndexTable: Object.freeze({ fields: Object.freeze([
    Object.freeze({ key: "category", kind: "text" }), Object.freeze({ key: "values", kind: "numberArray" })
  ]) }),
  seniorPositionAllowanceTable: Object.freeze({ fields: Object.freeze([
    Object.freeze({ key: "level", kind: "number" }), Object.freeze({ key: "allowance", kind: "number" })
  ]) }),
  rankCategoryTable: Object.freeze({ fields: Object.freeze([
    Object.freeze({ key: "rank", kind: "text" }), Object.freeze({ key: "category", kind: "number" })
  ]) }),
  seniorFunctionCategoryTable: Object.freeze({ fields: Object.freeze([
    Object.freeze({ key: "function", kind: "text" }), Object.freeze({ key: "category", kind: "text" })
  ]) })
});
const labels = {
  fr: {
    title: "Référentiels de carrière", intro: "Consultez les valeurs actives et préparez une nouvelle version provisoire.",
    active: "Version active", status: "Statut", effective: "Date d’effet", source: "Source", sourceCorrection: "Correction administrative",
    sourceDocument: "Document officiel", reason: "Motif", reasonHint: "Indiquez le motif de cette modification.",
    effectiveLabel: "Date d’effet de la version", chooseTable: "Table de référence", chooseRow: "Ligne à modifier",
    readonly: "Consultation seule", saveReview: "Vérifier la publication", confirm: "Créer cette version provisoire",
    edit: "Modifier les valeurs", cancel: "Fermer", reload: "Recharger la version active", loading: "Chargement des référentiels…",
    saving: "Création de la version…", reasonRequired: "Indiquez un motif d’au moins 5 caractères.",
    metadataInvalid: "Vérifiez la source et la date d’effet.", referenceInvalid: "Vérifiez les valeurs du référentiel.",
    unavailable: "Les référentiels sont indisponibles. Réessayez.", conflict: "La version active a changé. Rechargez-la avant de publier.",
    noActive: "Aucune version active n’est disponible.", noChanges: "Aucune modification n’a été apportée.",
    reviewTitle: "Vérifier la nouvelle version", nextVersion: "Nouvelle version", changed: "Lignes modifiées",
    row: "Ligne", step: "Échelon", provisional: "Provisoire", published: "La nouvelle version provisoire est active.",
    suppliedWorkbook: "Classeur fourni", hrCorrection: "Correction administrative", officialDocument: "Document officiel",
    tables: {
      gradeIndexTable: "Indices par grade", seniorityIndexTable: "Indices d’ancienneté", seniorPositionAllowanceTable: "Majoration du poste supérieur",
      rankCategoryTable: "Correspondance grade et catégorie", seniorFunctionCategoryTable: "Correspondance fonction et catégorie",
      seniorityHeaders: "En-têtes d’ancienneté"
    }, fields: { group: "Groupe", category: "Catégorie", minimumIndex: "Indice minimal", steps: "Indices par échelon", values: "Indices par durée", level: "Niveau", allowance: "Majoration", rank: "Grade", function: "Fonction" },
    rowLabel: "Ligne {row}", permission: "Accès réservé aux administrateurs autorisés."
  },
  en: {
    title: "Career references", intro: "Review active values and prepare a new provisional version.",
    active: "Active version", status: "Status", effective: "Effective date", source: "Source", sourceCorrection: "Administrative correction",
    sourceDocument: "Official document", reason: "Reason", reasonHint: "Enter the reason for this change.",
    effectiveLabel: "Version effective date", chooseTable: "Reference table", chooseRow: "Row to edit",
    readonly: "Read only", saveReview: "Review publication", confirm: "Create this provisional version",
    edit: "Edit values", cancel: "Close", reload: "Reload active version", loading: "Loading references…",
    saving: "Creating version…", reasonRequired: "Enter a reason with at least 5 characters.",
    metadataInvalid: "Check the source and effective date.", referenceInvalid: "Check the reference values.",
    unavailable: "References are unavailable. Try again.", conflict: "The active version changed. Reload it before publishing.",
    noActive: "No active version is available.", noChanges: "No changes have been made.",
    reviewTitle: "Review the new version", nextVersion: "New version", changed: "Changed rows",
    row: "Row", step: "Step", provisional: "Provisional", published: "The new provisional version is active.",
    suppliedWorkbook: "Supplied workbook", hrCorrection: "Administrative correction", officialDocument: "Official document",
    tables: {
      gradeIndexTable: "Grade indices", seniorityIndexTable: "Seniority indices", seniorPositionAllowanceTable: "Senior position allowance",
      rankCategoryTable: "Rank to category mapping", seniorFunctionCategoryTable: "Function to category mapping",
      seniorityHeaders: "Seniority headers"
    }, fields: { group: "Group", category: "Category", minimumIndex: "Minimum index", steps: "Step indices", values: "Duration indices", level: "Level", allowance: "Allowance", rank: "Rank", function: "Function" },
    rowLabel: "Row {row}", permission: "Access is limited to authorized administrators."
  },
  ar: {
    title: "مراجع المسار المهني", intro: "راجع القيم النشطة وأعد نسخة مؤقتة جديدة.",
    active: "النسخة النشطة", status: "الحالة", effective: "تاريخ السريان", source: "المصدر", sourceCorrection: "تصحيح إداري",
    sourceDocument: "وثيقة رسمية", reason: "السبب", reasonHint: "أدخل سبب هذا التعديل.",
    effectiveLabel: "تاريخ سريان النسخة", chooseTable: "جدول المرجع", chooseRow: "السطر المراد تعديله",
    readonly: "للقراءة فقط", saveReview: "مراجعة النشر", confirm: "إنشاء هذه النسخة المؤقتة",
    edit: "تعديل القيم", cancel: "إغلاق", reload: "إعادة تحميل النسخة النشطة", loading: "جارٍ تحميل المراجع…",
    saving: "جارٍ إنشاء النسخة…", reasonRequired: "أدخل سبباً لا يقل عن 5 أحرف.",
    metadataInvalid: "تحقق من المصدر وتاريخ السريان.", referenceInvalid: "تحقق من قيم المرجع.",
    unavailable: "تعذر تحميل المراجع أو نشرها. حاول مجدداً.", conflict: "تغيرت النسخة النشطة. أعد تحميلها قبل النشر.",
    noActive: "لا توجد نسخة نشطة.", noChanges: "لم يتم إجراء أي تعديل.",
    reviewTitle: "مراجعة النسخة الجديدة", nextVersion: "النسخة الجديدة", changed: "الأسطر المعدلة",
    row: "السطر", step: "الدرجة", provisional: "مؤقتة", published: "أصبحت النسخة المؤقتة الجديدة نشطة.",
    suppliedWorkbook: "المصنف المقدم", hrCorrection: "تصحيح إداري", officialDocument: "وثيقة رسمية",
    tables: {
      gradeIndexTable: "مؤشرات الرتب", seniorityIndexTable: "مؤشرات الأقدمية", seniorPositionAllowanceTable: "زيادة المنصب العالي",
      rankCategoryTable: "مطابقة الرتبة والصنف", seniorFunctionCategoryTable: "مطابقة الوظيفة والصنف",
      seniorityHeaders: "عناوين الأقدمية"
    }, fields: { group: "المجموعة", category: "الصنف", minimumIndex: "المؤشر الأدنى", steps: "مؤشرات الدرجات", values: "مؤشرات المدة", level: "المستوى", allowance: "الزيادة", rank: "الرتبة", function: "الوظيفة" },
    rowLabel: "السطر {row}", permission: "الوصول مخصص للمسؤولين المخولين."
  }
};

const tables = Object.freeze([...editableTables, "seniorityHeaders"]);
const translationsFor = state => labels[["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr"];
const authorized = state => state.signedIn === true && state.role === "admin" && hasPermission(state, "career_references.manage") &&
  state.presentationMode !== true && state.page === "careerReferences";
const clone = value => structuredClone(value);
const safeObject = value => value && typeof value === "object" && !Array.isArray(value);
const textIsSafe = value => typeof value === "string" && value.trim().length > 0 && value.length <= 180 &&
  !/[\u0000-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/u.test(value);
const sourceNames = Object.freeze(["hr-correction", "official-document"]);
const sourceLabel = (copy, source) => source === "hr-correction" ? copy.hrCorrection : source === "official-document" ? copy.officialDocument : copy.suppliedWorkbook;

function validateDraft(data, activeData) {
  if (!safeObject(data) || !safeObject(activeData) || Object.keys(data).length !== 6) return false;
  const allTables = [...editableTables, "seniorityHeaders"];
  if (!allTables.every(key => Object.hasOwn(data, key) && Array.isArray(data[key]))) return false;
  for (const table of editableTables) {
    const rows = data[table];
    if (!rows.length || rows.some(row => !safeObject(row))) return false;
    for (const row of rows) {
      for (const spec of schemas[table].fields) {
        const value = row[spec.key];
        if (spec.kind === "text" && !textIsSafe(value)) return false;
        if (spec.kind === "number" && !Number.isSafeInteger(value)) return false;
        if (spec.kind === "numberOrText" && !(Number.isSafeInteger(value) || textIsSafe(value))) return false;
        if (spec.kind === "numberArray" && (!Array.isArray(value) || !value.length || value.some(item => !Number.isSafeInteger(item)))) return false;
      }
    }
  }
  return JSON.stringify(data.seniorityHeaders) === JSON.stringify(activeData.seniorityHeaders);
}

function inputFrom(form, name) {
  const elements = Array.from(form?.elements || []);
  return elements.find(element => element.name === name)?.value;
}

function changedRows(previous, next) {
  return editableTables.reduce((total, table) => total + next[table].filter((row, index) =>
    JSON.stringify(row) !== JSON.stringify(previous[table][index])).length, 0);
}

function rowLabel(row, index, table, copy) {
  const value = table === "gradeIndexTable" ? `${row.group} · ${row.category}`
    : table === "seniorityIndexTable" ? row.category
      : table === "seniorPositionAllowanceTable" ? `${copy.fields.level} ${row.level}`
        : table === "rankCategoryTable" ? row.rank
          : table === "seniorFunctionCategoryTable" ? row.function
            : row;
  return `${copy.row} ${index + 1}: ${String(value ?? "")}`;
}

function renderEditor(state, copy) {
  const table = tables.includes(state.careerReferenceTable) ? state.careerReferenceTable : editableTables[0];
  const rows = state.careerReferenceDraft?.[table] || [];
  const rowIndex = Math.min(Math.max(0, Number(state.careerReferenceRow) || 0), Math.max(0, rows.length - 1));
  const row = rows[rowIndex];
  const tabs = tables.map(name => `<button type="button" class="button button--${name === table ? "primary" : "secondary"}" data-action="career-reference-table" data-table="${h(name)}"${state.careerReferenceBusy ? " disabled" : ""}>${h(copy.tables[name])}</button>`).join("");
  const rowSelector = rows.length ? `<div class="field"><label for="career-reference-row">${h(copy.chooseRow)}</label><select id="career-reference-row" name="careerReferenceRow" data-action="career-reference-row"${state.careerReferenceBusy ? " disabled" : ""}>${rows.map((item, index) => `<option value="${index}"${index === rowIndex ? " selected" : ""}>${h(rowLabel(item, index, table, copy))}</option>`).join("")}</select></div>` : "";
  let editor;
  if (table === "seniorityHeaders") {
    editor = `<ol class="career-reference-header-list">${rows.map((header, index) => `<li><span>${h(rowLabel(header, index, table, copy))}</span><bdi dir="auto">${h(header)}</bdi></li>`).join("")}</ol>`;
  } else if (row) {
    const fields = schemas[table].fields.map(spec => {
      const value = row[spec.key];
      if (spec.kind === "numberArray") return `<fieldset class="career-reference-values"><legend>${h(copy.fields[spec.key])}</legend>${value.map((item, index) => {
        const header = spec.key === "steps" ? `${copy.step} ${index}`
          : state.careerReferenceDraft.seniorityHeaders?.[index] ?? String(index + 1);
        return `<div class="field"><label for="career-reference-${h(spec.key)}-${index}">${h(header)}</label><input id="career-reference-${h(spec.key)}-${index}" name="${h(spec.key)}-${index}" type="number" step="1" required value="${h(item)}" data-reference-table="${h(table)}" data-reference-row="${rowIndex}" data-reference-field="${h(spec.key)}" data-reference-index="${index}"${state.careerReferenceBusy ? " disabled" : ""}></div>`;
      }).join("")}</fieldset>`;
      const type = spec.kind === "number" || spec.kind === "numberOrText" && Number.isSafeInteger(value) ? "number" : "text";
      const inputValue = type === "number" ? String(value ?? "") : String(value ?? "");
      return `<div class="field"><label for="career-reference-${h(spec.key)}">${h(copy.fields[spec.key])}</label><input id="career-reference-${h(spec.key)}" name="${h(spec.key)}" type="${type}"${type === "number" ? ' step="1"' : ' maxlength="180"'} required value="${h(inputValue)}" data-reference-table="${h(table)}" data-reference-row="${rowIndex}" data-reference-field="${h(spec.key)}"${state.careerReferenceBusy ? " disabled" : ""}></div>`;
    }).join("");
    editor = `<div class="form-grid career-reference-row-editor">${fields}</div>`;
  } else editor = `<p role="status">${h(copy.noActive)}</p>`;
  const metadata = `<div class="form-grid"><div class="field"><label for="career-reference-source">${h(copy.source)}</label><select id="career-reference-source" name="careerReferenceSource" required${state.careerReferenceBusy ? " disabled" : ""}><option value="hr-correction"${state.careerReferenceSource === "hr-correction" ? " selected" : ""}>${h(copy.sourceCorrection)}</option><option value="official-document"${state.careerReferenceSource === "official-document" ? " selected" : ""}>${h(copy.sourceDocument)}</option></select></div><div class="field"><label for="career-reference-effective-from">${h(copy.effectiveLabel)}</label><input id="career-reference-effective-from" name="careerReferenceEffectiveFrom" type="date" max="${h(algeriaToday())}" required value="${h(state.careerReferenceEffectiveFrom || "")}"${state.careerReferenceBusy ? " disabled" : ""}></div><div class="field"><label for="career-reference-reason">${h(copy.reason)}</label><textarea id="career-reference-reason" name="careerReferenceReason" minlength="5" maxlength="500" required${state.careerReferenceBusy ? " disabled" : ""}>${h(state.careerReferenceReason || "")}</textarea><small class="help-text">${h(copy.reasonHint)}</small></div></div>`;
  const actions = `<div class="button-row"><button type="submit" class="button button--primary" data-action="career-reference-review"${state.careerReferenceBusy || state.careerReferenceConflict ? " disabled" : ""}>${h(copy.saveReview)}</button><button type="button" class="button button--secondary" data-action="career-reference-close"${state.careerReferenceBusy ? " disabled" : ""}>${h(copy.cancel)}</button></div>`;
  return `<form id="career-reference-form" novalidate><nav class="button-row career-reference-tables" aria-label="${h(copy.chooseTable)}">${tabs}</nav>${rowSelector}${editor}${metadata}${actions}</form>`;
}

function renderReview(state, copy) {
  const rows = changedRows(state.careerReferenceActive.data, state.careerReferenceDraft);
  const copyReason = String(state.careerReferenceReason || "");
  const conflict = state.careerReferenceConflict ? `<p class="form-error" role="alert">${h(copy.conflict)}</p><div class="button-row"><button type="button" class="button button--secondary" data-action="career-reference-reload"${state.careerReferenceBusy ? " disabled" : ""}>${h(copy.reload)}</button><button type="button" class="button button--secondary" data-action="career-reference-edit"${state.careerReferenceBusy ? " disabled" : ""}>${h(copy.edit)}</button></div>` : "";
  const controls = state.careerReferenceConflict ? conflict : `<div class="button-row"><button type="button" class="button button--secondary" data-action="career-reference-edit"${state.careerReferenceBusy ? " disabled" : ""}>${h(copy.edit)}</button><button type="button" class="button button--primary" data-action="career-reference-confirm"${state.careerReferenceBusy ? " disabled" : ""}>${h(state.careerReferenceBusy ? copy.saving : copy.confirm)}</button></div>`;
  return `<section class="career-reference-review"><h3>${h(copy.reviewTitle)}</h3><dl class="detail-grid"><div class="detail-item"><dt>${h(copy.active)}</dt><dd>${h(state.careerReferenceVersion)}</dd></div><div class="detail-item"><dt>${h(copy.nextVersion)}</dt><dd>${h(Number(state.careerReferenceVersion) + 1)}</dd></div><div class="detail-item"><dt>${h(copy.status)}</dt><dd>${h(copy.provisional)}</dd></div><div class="detail-item"><dt>${h(copy.source)}</dt><dd>${h(sourceLabel(copy, state.careerReferenceSource))}</dd></div><div class="detail-item"><dt>${h(copy.effective)}</dt><dd><bdi dir="ltr">${h(state.careerReferenceEffectiveFrom)}</bdi></dd></div><div class="detail-item"><dt>${h(copy.changed)}</dt><dd>${h(rows)}</dd></div><div class="detail-item"><dt>${h(copy.reason)}</dt><dd>${h(copyReason)}</dd></div></dl></section>${controls}`;
}

export function careerReferenceDialog(state) {
  if (!authorized(state) || state.careerReferenceOpen !== true) return "";
  const copy = translationsFor(state);
  const busy = state.careerReferenceBusy === true;
  const header = `<header class="career-reference-heading"><div><h2 id="career-reference-title">${h(copy.title)}</h2><p>${h(copy.intro)}</p></div>${dialogCloseButton(state, "career-reference-close", busy)}</header>`;
  const errorKey = state.careerReferenceError;
  const error = errorKey ? `<p class="form-error" role="alert">${h(copy[errorKey] || copy.unavailable)}</p>` : "";
  let content;
  if (busy && !state.careerReferenceActive) content = `<p role="status">${h(copy.loading)}</p>`;
  else if (!state.careerReferenceActive) content = `<p role="alert">${h(copy.noActive)}</p><button type="button" class="button button--secondary" data-action="career-reference-reload">${h(copy.reload)}</button>`;
  else {
    const active = state.careerReferenceActive;
    const activeSummary = `<section class="career-reference-active"><h3>${h(copy.active)} v${h(active.version)}</h3><dl class="detail-grid"><div class="detail-item"><dt>${h(copy.status)}</dt><dd>${h(active.status === "PROVISIONAL" ? copy.provisional : active.status)}</dd></div><div class="detail-item"><dt>${h(copy.source)}</dt><dd>${h(sourceLabel(copy, active.source))}</dd></div><div class="detail-item"><dt>${h(copy.effective)}</dt><dd><bdi dir="ltr">${h(active.effectiveFrom)}</bdi></dd></div></dl></section>`;
    content = `${activeSummary}${error}${state.careerReferencePublished ? `<p role="status">${h(copy.published)}</p>` : state.careerReferencePhase === "review" ? renderReview(state, copy) : renderEditor(state, copy)}`;
  }
  return `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--registration career-reference-dialog" role="dialog" aria-modal="true" aria-labelledby="career-reference-title">${header}${content}</section></div>`;
}

export function careerReferencesPage(state) {
  const copy = translationsFor(state);
  if (!state.signedIn || state.role !== "admin" || !hasPermission(state, "career_references.manage") || state.page !== "careerReferences") {
    return `${pageHeading(h(copy.title))}${card(`<p class="notice" role="alert">${h(copy.permission)}</p>`)}`;
  }
  const actionLabel = state.lang === "en" ? "Manage references" : state.lang === "ar" ? "إدارة المراجع" : "Gérer les référentiels";
  const note = state.presentationMode
    ? `<p class="help-text" role="note">${state.lang === "en" ? "Reference management is disabled in presentation mode." : state.lang === "ar" ? "إدارة المراجع معطلة في وضع العرض." : "La gestion des référentiels est désactivée en mode présentation."}</p>`
    : "";
  const action = state.presentationMode
    ? `<button type="button" class="button button--secondary" disabled>${h(actionLabel)}</button>`
    : button(h(actionLabel), "career-reference-open", "primary");
  return `${pageHeading(h(copy.title), h(copy.intro))}${card(`${note}<div class="button-row">${action}</div>`)}`;
}

export function createCareerReferenceManagement({ state, draw }) {
  let flowVersion = 0;

  const resetValues = () => {
    state.careerReferenceOpen = false;
    state.careerReferenceLoading = false;
    state.careerReferenceBusy = false;
    state.careerReferenceActive = null;
    state.careerReferenceDraft = null;
    state.careerReferenceVersion = 0;
    state.careerReferenceTable = editableTables[0];
    state.careerReferenceRow = 0;
    state.careerReferencePhase = "edit";
    state.careerReferenceSource = "hr-correction";
    state.careerReferenceReason = "";
    state.careerReferenceEffectiveFrom = "";
    state.careerReferenceError = "";
    state.careerReferenceConflict = false;
    state.careerReferencePublished = false;
  };

  function reset() {
    flowVersion += 1;
    resetValues();
  }

  function ownsFlow(version, epoch, page) {
    return version === flowVersion && epoch === state.authEpoch && state.page === page && authorized(state) && state.careerReferenceOpen;
  }

  async function load({ replace = false } = {}) {
    if (!authorized(state) || state.careerReferenceBusy || !state.careerReferenceOpen) return false;
    const version = ++flowVersion;
    const epoch = state.authEpoch;
    const page = state.page;
    state.careerReferenceLoading = true;
    state.careerReferenceBusy = true;
    state.careerReferenceError = "";
    draw();
    try {
      const result = await apiRequest(endpoint);
      if (!ownsFlow(version, epoch, page)) return false;
      if (!result.ok || !result.body?.active?.data || !Number.isSafeInteger(Number(result.body.active.version))) throw new Error("references unavailable");
      const active = result.body.active;
      state.careerReferenceActive = clone(active);
      state.careerReferenceDraft = clone(active.data);
      state.careerReferenceVersion = Number(active.version);
      state.careerReferenceTable = editableTables[0];
      state.careerReferenceRow = 0;
      state.careerReferencePhase = "edit";
      state.careerReferenceSource = "hr-correction";
      state.careerReferenceReason = "";
      state.careerReferenceEffectiveFrom = active.effectiveFrom || algeriaToday();
      state.careerReferenceConflict = false;
      state.careerReferencePublished = false;
      return true;
    } catch {
      if (ownsFlow(version, epoch, page)) state.careerReferenceError = "unavailable";
      return false;
    } finally {
      if (ownsFlow(version, epoch, page)) {
        state.careerReferenceLoading = false;
        state.careerReferenceBusy = false;
        draw();
      }
    }
  }

  async function open() {
    if (!authorized(state) || state.careerReferenceBusy) return false;
    resetValues();
    state.careerReferenceOpen = true;
    draw();
    return load();
  }

  async function reload() {
    if (!authorized(state) || state.careerReferenceBusy || !state.careerReferenceOpen) return false;
    state.careerReferenceConflict = false;
    return load({ replace: true });
  }

  function close() {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy) return false;
    reset();
    draw();
    return true;
  }

  function selectTable(table) {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy || !tables.includes(table)) return false;
    state.careerReferenceTable = table;
    state.careerReferenceRow = 0;
    draw();
    return true;
  }

  function selectRow(row) {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy) return false;
    const table = state.careerReferenceTable;
    const rows = state.careerReferenceDraft?.[table];
    const index = Number(row);
    if (!Array.isArray(rows) || !Number.isSafeInteger(index) || index < 0 || index >= rows.length) return false;
    state.careerReferenceRow = index;
    draw();
    return true;
  }

  function updateField(table, rowIndex, fieldName, value, valueIndex = null) {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy || state.careerReferencePhase !== "edit") return false;
    const spec = Object.hasOwn(schemas, table) ? schemas[table].fields.find(field => field.key === fieldName) : null;
    const rows = state.careerReferenceDraft?.[table];
    const index = Number(rowIndex);
    if (!spec || !Array.isArray(rows) || !Number.isSafeInteger(index) || index < 0 || index >= rows.length) return false;
    const draft = clone(state.careerReferenceDraft);
    const row = draft[table][index];
    if (spec.kind === "numberArray") {
      const itemIndex = Number(valueIndex);
      if (!Number.isSafeInteger(itemIndex) || itemIndex < 0 || itemIndex >= row[fieldName].length) return false;
      row[fieldName][itemIndex] = value === "" ? "" : Number(value);
    } else if (spec.kind === "number") row[fieldName] = value === "" ? "" : Number(value);
    else if (spec.kind === "numberOrText" && Number.isSafeInteger(row[fieldName])) row[fieldName] = value === "" ? "" : Number(value);
    else if (typeof value === "string" && value.length <= 180) row[fieldName] = value;
    else return false;
    state.careerReferenceDraft = draft;
    state.careerReferenceError = "";
    return true;
  }

  function updateMetadata(name, value) {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy || state.careerReferencePhase !== "edit") return false;
    if (name === "careerReferenceSource") {
      if (!sourceNames.includes(value)) return false;
      state.careerReferenceSource = value;
    } else if (name === "careerReferenceReason") {
      if (typeof value !== "string" || value.length > 500) return false;
      state.careerReferenceReason = value;
    } else if (name === "careerReferenceEffectiveFrom") {
      if (typeof value !== "string" || value.length > 10) return false;
      state.careerReferenceEffectiveFrom = value;
    } else return false;
    state.careerReferenceError = "";
    return true;
  }

  function review(form) {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy || state.careerReferenceConflict || !state.careerReferenceActive) return false;
    const elements = Array.from(form?.elements || []);
    for (const element of elements) {
      const table = element.dataset?.referenceTable;
      if (table) updateField(table, element.dataset.referenceRow, element.dataset.referenceField, element.value, element.dataset.referenceIndex);
    }
    const source = inputFrom(form, "careerReferenceSource") ?? state.careerReferenceSource;
    const reason = String(inputFrom(form, "careerReferenceReason") ?? state.careerReferenceReason).trim();
    const effectiveFrom = String(inputFrom(form, "careerReferenceEffectiveFrom") ?? state.careerReferenceEffectiveFrom);
    state.careerReferenceSource = source;
    state.careerReferenceReason = reason;
    state.careerReferenceEffectiveFrom = effectiveFrom;
    if (reason.length < 5 || reason.length > 500) state.careerReferenceError = "reasonRequired";
    else if (!sourceNames.includes(source) || !isValidCareerDate(effectiveFrom)) state.careerReferenceError = "metadataInvalid";
    else if (!validateDraft(state.careerReferenceDraft, state.careerReferenceActive.data)) state.careerReferenceError = "referenceInvalid";
    else if (JSON.stringify(state.careerReferenceDraft) === JSON.stringify(state.careerReferenceActive.data)) state.careerReferenceError = "noChanges";
    else {
      state.careerReferenceError = "";
      state.careerReferencePhase = "review";
      state.careerReferencePublished = false;
      draw();
      return true;
    }
    draw();
    return false;
  }

  function edit() {
    if (!authorized(state) || !state.careerReferenceOpen || state.careerReferenceBusy || !state.careerReferenceActive) return false;
    state.careerReferencePhase = "edit";
    state.careerReferenceError = "";
    draw();
    return true;
  }

  async function confirm() {
    if (!authorized(state) || state.careerReferenceBusy || !state.careerReferenceOpen || state.careerReferencePhase !== "review" ||
        state.careerReferenceConflict || !state.careerReferenceActive || !validateDraft(state.careerReferenceDraft, state.careerReferenceActive.data)) return false;
    if (!sourceNames.includes(state.careerReferenceSource) || state.careerReferenceReason.length < 5 || !isValidCareerDate(state.careerReferenceEffectiveFrom)) return false;
    const version = ++flowVersion;
    const epoch = state.authEpoch;
    const page = state.page;
    state.careerReferenceBusy = true;
    state.careerReferenceError = "";
    draw();
    try {
      const result = await apiRequest(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({ data: clone(state.careerReferenceDraft), source: state.careerReferenceSource,
          reason: state.careerReferenceReason, expectedVersion: state.careerReferenceVersion,
          effectiveFrom: state.careerReferenceEffectiveFrom })
      });
      if (!ownsFlow(version, epoch, page)) return false;
      if (result.status === 409) {
        state.careerReferenceConflict = true;
        state.careerReferenceError = "conflict";
        return false;
      }
      if (result.status === 400) {
        state.careerReferenceError = "referenceInvalid";
        return false;
      }
      if (!result.ok || !result.body?.snapshot?.data) throw new Error("reference publication unavailable");
      const active = clone(result.body.snapshot);
      state.careerReferenceActive = active;
      state.careerReferenceDraft = clone(active.data);
      state.careerReferenceVersion = Number(active.version);
      state.careerReferencePhase = "published";
      state.careerReferencePublished = true;
      return true;
    } catch {
      if (ownsFlow(version, epoch, page)) state.careerReferenceError = "unavailable";
      return false;
    } finally {
      if (ownsFlow(version, epoch, page)) {
        state.careerReferenceBusy = false;
        draw();
      }
    }
  }

  return { open, close, reload, reset, selectTable, selectRow, updateField, updateMetadata, review, edit, confirm };
}
