import { t } from "../../shared/i18n.js";
import { h, button, dialogCloseButton, formStepper } from "../../ui/components.js";
import { documentTemplateFields, documentTemplateLimits, accountRoles, accountPasswordPolicy } from "../../shared/admin-management.js";
import { managementLabel as label } from "./management-labels.js";
import { hasPermission } from "../../app/access.js";
import { icon } from "../../ui/icons.js";

const languages = { ar: "العربية", fr: "Français", en: "English" };

export function adminEditorDialog(state, { id, title, close, busy, wide, management, employeePicker, content }) {
  return `<div class="modal-backdrop"><section class="confirm-dialog admin-editor-dialog${wide ? " admin-editor-dialog--wide" : ""}${management ? " admin-management-dialog" : ""}${employeePicker ? " admin-editor-dialog--employee-picker" : ""}" role="dialog" aria-modal="true" aria-labelledby="${id}"${busy ? ' aria-busy="true"' : ""}>
    ${dialogCloseButton(state, close, busy)}<h2 id="${id}" tabindex="-1">${h(title)}</h2>${content}</section></div>`;
}

export function adminEditorActions(primary, secondary = "", cancel = "") {
  return `<div class="button-row admin-editor-actions">${primary}${secondary}${cancel}</div>`;
}

export function adminNameFields(state, prefix, draft, errors = [], disabled = "") {
  const { lang } = state;
  return `<fieldset class="admin-editor-group"><legend>${h(label(lang, "catalogNames"))}</legend>
    <div class="form-grid admin-editor-names">${[["Fr", "fr"], ["Ar", "ar"], ["En", "en"]].map(([suffix, language]) => {
      const name = `name${suffix}`;
      return `<div class="field"><label for="${prefix}-${name}">${t(lang, `catalogName${suffix}`)}</label><input id="${prefix}-${name}" name="${name}" value="${h(draft[name])}" dir="${language === "ar" ? "rtl" : "ltr"}" lang="${language}" minlength="3" maxlength="120" required ${errors.includes(`names.${language}`) ? 'aria-invalid="true"' : ""} ${disabled}></div>`;
    }).join("")}</div></fieldset>`;
}

export function adminNameSummary(lang, draft) {
  return `<dl class="detail-grid admin-editor-summary">${["Fr", "Ar", "En"].map(suffix =>
    `<div><dt>${t(lang, `catalogName${suffix}`)}</dt><dd><bdi lang="${suffix.toLowerCase()}">${h(draft[`name${suffix}`])}</bdi></dd></div>`).join("")}</dl>`;
}

export function templateReview(lang, { language, title, body }) {
  return `<section class="admin-template-preview"><h3>${h(label(lang, "templatePreview"))}</h3>
    <p>${h(label(lang, "templateLanguage"))} · <bdi lang="${h(language)}">${h(languages[language])}</bdi></p>
    <div class="admin-template-paper" lang="${h(language)}" dir="${language === "ar" ? "rtl" : "ltr"}"><h4>${h(title)}</h4><div class="document-text-preview">${h(body)}</div></div></section>`;
}

function letterheadPreview(state, data) {
  return `<div class="shared-letterhead-preview"><p><strong>${h(label(state.lang, "letterheadFile"))}</strong></p><p><bdi>${h(data.uploadName || "")}</bdi></p></div>`;
}

function letterheadEditor(state, data) {
  return `<p data-help-tip>${h(label(state.lang, "letterheadScope"))}</p><p><a class="button button--secondary" href="/api/admin/document-letterhead/source" download="ministry-letterhead.docx">${h(label(state.lang, "downloadLetterhead"))}</a>${data.currentFileName ? ` <bdi>${h(data.currentFileName)}</bdi>` : ""}</p><div class="field"><label for="management-letterheadFile">${h(label(state.lang, "letterheadFile"))} *</label><input id="management-letterheadFile" name="letterheadFile" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"${data.fields.includes("letterheadFile") ? ' aria-invalid="true"' : ""} aria-describedby="letterhead-upload-help"><p class="help-text" id="letterhead-upload-help">${h(label(state.lang, "letterheadUploadHelp"))}</p>${data.uploadName ? `<p><bdi>${h(data.uploadName)}</bdi></p>` : ""}</div>`;
}

function accountWizardFields(state, feedback, cancel) {
  const data = state.adminManagement, lang = state.lang;
  const person = data.selected;
  const identity = person ? `<div class="account-identity"><div><strong>${h(person.displayName)}</strong><span><bdi>${h(person.employeeNumber)}</bdi></span></div>${button(label(lang, "changeEmployee"), "management-change-employee", "secondary")}</div>` : "";
  if (data.accountStep === 1) {
    const results = data.loading ? `<p role="status">${h(label(lang, "loadingEmployees"))}</p>` : data.error ? feedback :
      data.employees.length ? `<p class="filter-count" role="status">${t(lang, "resultCount").replace("{count}", h(data.total))}</p><ul class="account-employee-list">${data.employees.map(employee =>
        `<li class="account-employee-card"><div><strong>${h(employee.displayName)}</strong><span><bdi>${h(employee.employeeNumber)}</bdi></span></div>
          ${button(label(lang, "selectEmployee"), "management-select-employee", "secondary", `data-id="${h(employee.id)}" aria-label="${h(label(lang, "selectEmployee"))} · ${h(employee.displayName)} · ${h(employee.employeeNumber)}"`)}</li>`).join("")}</ul>` :
        `<p role="status">${h(label(lang, "noEmployees"))}</p>`;
    const previous = !data.loading && !data.error && data.page > 1
      ? button(t(lang, "previous"), "management-employees-page", "secondary", `data-page="${data.page - 1}"`) : "";
    const next = !data.loading && !data.error && data.page * 25 < data.total
      ? button(t(lang, "next"), "management-employees-page", "primary", `data-page="${data.page + 1}"`) : "";
    const retry = data.error ? button(label(lang, "retryEmployees"), "management-employees-page", "primary", `data-page="${data.page}"`) : "";
    return `<form id="management-employee-search" class="admin-employee-search" role="search">
      <div class="field"><label for="management-search">${h(label(lang, "employeeSearch"))}</label>
        <div class="admin-employee-search__input">${icon("search")}<input id="management-search" name="q" type="search" maxlength="100" value="${h(data.q)}" autocomplete="off" enterkeyhint="search"></div></div>
      ${data.q ? button(label(lang, "clearEmployeeSearch"), "management-clear-search", "secondary") : ""}</form>
      <div class="account-employee-results">${results}</div>${adminEditorActions(next || retry, previous, cancel)}`;
  }
  const input = (name, type, caption, extra = "") => `<div class="field"><label for="management-${name}">${h(caption)} *</label><input id="management-${name}" name="${name}" type="${type}" required${data.fields.includes(name) ? ' aria-invalid="true"' : ""} ${extra}></div>`;
  const roles = { employee: "roleEmployeeDescription", hr: "roleHrDescription", admin: "roleAdminDescription" };
  const roleOptions = `<fieldset class="account-role-options"><legend>${t(lang, "role")} *</legend>${accountRoles.map(role => `<label class="account-role-option"><input type="radio" name="role" value="${role}"${role === data.draft.role ? " checked" : ""} required><span><strong>${t(lang, role)}</strong><span>${h(label(lang, roles[role]))}</span></span></label>`).join("")}</fieldset>`;
  const passwordType = data.passwordVisible ? "text" : "password";
  const passwordAttributes = `maxlength="${accountPasswordPolicy.maxLength}" autocomplete="new-password" dir="ltr" spellcheck="false"`;
  return `${identity}<form id="management-form" novalidate>
    ${roleOptions}
    <fieldset class="admin-editor-group"><legend>${h(label(lang, "accountCredentials"))}</legend>
      ${input("username", "text", t(lang, "username"), `value="${h(data.draft.username)}" maxlength="100" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr"`)}
      <div class="button-row account-password-actions">
        ${button(label(lang, "generatePassword"), "management-generate-password", "secondary")}
        ${button(t(lang, data.passwordVisible ? "hidePassword" : "showPassword"), "management-toggle-password", "secondary", `aria-pressed="${data.passwordVisible}" aria-controls="management-password management-confirmPassword"`)}
      </div>
      <div class="form-grid">
        ${input("password", passwordType, label(lang, "password"), `minlength="${accountPasswordPolicy.minLength}" ${passwordAttributes} aria-describedby="management-password-help"`)}
        ${input("confirmPassword", passwordType, label(lang, "confirmPassword"), passwordAttributes)}
      </div>
      <p class="help-text" id="management-password-help" data-help-essential>${h(label(lang, "passwordMinimum").replace("{count}", accountPasswordPolicy.minLength))}</p>
      ${data.passwordGenerated ? `<p class="account-password-notice" role="status">${h(label(lang, "generatedPassword"))}</p>` : ""}
    </fieldset>
    ${feedback}
    ${adminEditorActions(`<button type="submit" class="button button--primary">${h(label(lang, "reviewAction"))}</button>`, "", cancel)}
  </form>`;
}

export function templateEditorFields(state, template, errors = []) {
  const lang = state.lang;
  const field = (name, body) => `<div class="field"><label for="admin-${name}">${h(label(lang, name))} *</label>${body}${errors.includes(name.replace("template", "").toLowerCase()) ? `<p class="field-error">${h(label(lang, "invalid"))}</p>` : ""}</div>`;
  const invalid = name => errors.includes(name) ? ' aria-invalid="true"' : "";
  const direction = template.language === "ar" ? "rtl" : "ltr";
  return `<fieldset class="admin-editor-group"><legend>${h(label(lang, "documentContent"))}</legend>
    <div class="form-grid">
      ${field("templateLanguage", `<select id="admin-templateLanguage" name="templateLanguage" required>${Object.entries(languages).map(([language, name]) => `<option lang="${language}" value="${language}"${template.language === language ? " selected" : ""}>${name}</option>`).join("")}</select>`)}
      ${field("templateTitle", `<input id="admin-templateTitle" name="templateTitle" maxlength="${documentTemplateLimits.titleCharacters}" required value="${h(template.title)}" lang="${h(template.language)}" dir="${direction}"${invalid("title")}>`)}
    </div>
    <div class="admin-template-layout">
      ${field("templateBody", `<textarea id="admin-templateBody" name="templateBody" rows="12" maxlength="${documentTemplateLimits.bodyCharacters}" required lang="${h(template.language)}" dir="${direction}"${invalid("body")}>${h(template.body)}</textarea>`)}
      <div class="admin-template-tools" role="group" aria-labelledby="admin-template-tokens"><h3 id="admin-template-tokens">${h(label(lang, "tokens"))}</h3>
        <p>${h(label(lang, "tokenHelp"))}</p>
        <div class="admin-template-tokens">${documentTemplateFields.map(key => `<button type="button" class="button button--secondary" data-action="template-insert-field" data-key="${key}">${h(label(lang, key))}</button>`).join("")}</div>
      </div>
    </div></fieldset>`;
}

export function adminManagementDialog(state) {
  const data = state.adminManagement;
  if (!data?.mode || !state.signedIn || state.role !== "admin" || state.presentationMode ||
      !hasPermission(state, data.mode === "account" ? "users.manage" : "catalog.manage")) return "";
  const lang = state.lang;
  const cancel = button(t(lang, "cancel"), "management-close", "danger", data.busy ? "disabled" : "");
  let title = label(lang, data.mode === "account" ? "createAccount" : data.mode === "letterhead" ? "letterhead" : "template");
  const feedback = data.error ? `<p class="form-error" role="alert">${h(label(lang, data.error))}</p>` : "";
  let content;
  if (data.discard) {
    title = label(lang, "discardTitle");
    content = `<p>${h(label(lang, "discardText"))}</p>${adminEditorActions(button(label(lang, "keepEditing"), "management-close", "primary", "data-action-style"), button(label(lang, "discardChanges"), "management-discard", "danger"))}`;
  } else if (data.confirm) {
    title = label(lang, data.mode === "account" ? "confirmAccount" : data.mode === "letterhead" ? "confirmLetterhead" : "confirmTemplate");
    content = data.mode === "account" ? `<dl class="detail-grid admin-editor-summary"><div><dt>${t(lang, "identity")}</dt><dd>${h(data.selected?.displayName)} · <bdi>${h(data.selected?.employeeNumber)}</bdi></dd></div><div><dt>${t(lang, "username")}</dt><dd><bdi>${h(data.draft.username)}</bdi></dd></div><div><dt>${t(lang, "role")}</dt><dd>${t(lang, data.draft.role)}</dd></div></dl>` :
      data.mode === "letterhead" ? `<p>${h(label(lang, "letterheadScope"))}</p>${letterheadPreview(state, data)}` :
      `${templateReview(lang, data.draft)}<div class="admin-editor-reason"><strong>${h(label(lang, "reason"))}</strong><p>${h(data.reason)}</p></div>`;
    const saveLabel = data.mode === "account" ? label(lang, "createAccount") :
      data.mode === "template" ? label(lang, "publishTemplate") : t(lang, "confirm");
    const disabled = data.busy ? "disabled" : "";
    content += feedback + adminEditorActions(button(saveLabel, "management-save", "success", disabled),
      button(label(lang, "editDetails"), "management-back", "secondary", disabled), cancel);
  } else if (data.mode === "account") {
    content = accountWizardFields(state, feedback, cancel);
  } else if (data.loading) content = `<p role="status">${t(lang, "checkingSession")}</p>${adminEditorActions("", "", cancel)}`;
  else if (!data.baseline) content = feedback + adminEditorActions(button(t(lang, "reload"), "management-reload-template", "primary"), "", cancel);
  else content = `<form id="management-form" novalidate>
    ${data.mode === "letterhead" ? letterheadEditor(state, data) : templateEditorFields(state, data.draft, data.fields)}
    <div class="field"><label for="management-reason">${h(label(lang, "reason"))} *</label>
      <input id="management-reason" name="reason" value="${h(data.reason)}" minlength="5" maxlength="500" required${data.fields.includes("reason") ? ' aria-invalid="true"' : ""}></div>
    ${feedback}${adminEditorActions(`<button type="submit" class="button button--primary">${h(label(lang, "reviewAction"))}</button>`, "", cancel)}</form>`;
  const progress = data.mode === "account" && !data.discard ? formStepper(state, data.confirm ? 3 : data.accountStep,
    [label(lang, "chooseEmployee"), label(lang, "accountCredentials"), label(lang, "accountReview")],
    { className: "account-stepper", label: label(lang, "accountSteps") }) : "";
  return adminEditorDialog(state, { id: "management-title", title, close: "management-close", busy: data.busy,
    wide: data.mode === "template" && !data.discard, management: true,
    employeePicker: data.mode === "account" && data.accountStep === 1 && !data.discard, content: progress + content });
}
