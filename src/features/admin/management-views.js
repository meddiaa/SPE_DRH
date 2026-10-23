import { t } from "../../shared/i18n.js";
import { h, button, dialogCloseButton, formStepper } from "../../ui/components.js";
import { documentTemplateFields, documentTemplateLimits, accountRoles, accountPasswordPolicy } from "../../shared/admin-management.js";
import { managementLabel as label } from "./management-labels.js";
import { hasPermission } from "../../app/access.js";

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
    return `<form id="management-employee-search" class="filter-bar"><div class="field"><label for="management-search">${h(label(lang, "employeeSearch"))}</label><input id="management-search" name="q" maxlength="100" value="${h(data.q)}" autocomplete="off"></div><button type="submit" class="button button--primary">${t(lang, "search")}</button></form>${feedback}<ul class="account-employee-list">${data.employees.map(employee => `<li class="account-employee-card"><div><strong>${h(employee.displayName)}</strong><span><bdi>${h(employee.employeeNumber)}</bdi></span></div>${button(label(lang, "selectEmployee"), "management-select-employee", "primary", `data-id="${h(employee.id)}"`)}</li>`).join("")}</ul>${!data.employees.length && !data.error ? `<p role="status">${h(label(lang, "noEmployees"))}</p>` : ""}<div class="button-row">${data.error ? button(label(lang, "retryEmployees"), "management-employees-page", "primary", `data-page="${data.page}"`) : ""}${data.page > 1 ? button(t(lang, "previous"), "management-employees-page", "secondary", `data-page="${data.page - 1}"`) : ""}${data.page * 25 < data.total ? button(t(lang, "next"), "management-employees-page", "primary", `data-page="${data.page + 1}"`) : ""}${cancel}</div>`;
  }
  const input = (name, type, caption, extra = "") => `<div class="field"><label for="management-${name}">${h(caption)} *</label><input id="management-${name}" name="${name}" type="${type}" required${data.fields.includes(name) ? ' aria-invalid="true"' : ""} ${extra}></div>`;
  const roles = { employee: "roleEmployeeDescription", hr: "roleHrDescription", admin: "roleAdminDescription" };
  const roleOptions = `<fieldset class="account-role-options"><legend>${t(lang, "role")} *</legend>${accountRoles.map(role => `<label class="account-role-option"><input type="radio" name="role" value="${role}"${role === data.draft.role ? " checked" : ""} required><span><strong>${t(lang, role)}</strong><span>${h(label(lang, roles[role]))}</span></span></label>`).join("")}</fieldset>`;
  return `${identity}<form id="management-form" novalidate>${roleOptions}${input("username", "text", t(lang, "username"), `value="${h(data.draft.username)}" maxlength="100" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr"`)}<div class="button-row account-password-actions">${button(label(lang, "generatePassword"), "management-generate-password", "secondary")}${button(t(lang, data.passwordVisible ? "hidePassword" : "showPassword"), "management-toggle-password", "secondary", `aria-pressed="${data.passwordVisible}" aria-controls="management-password management-confirmPassword"`)}</div><div class="form-grid">${input("password", data.passwordVisible ? "text" : "password", label(lang, "password"), `minlength="${accountPasswordPolicy.minLength}" maxlength="${accountPasswordPolicy.maxLength}" autocomplete="new-password" dir="ltr" spellcheck="false"`)}${input("confirmPassword", data.passwordVisible ? "text" : "password", label(lang, "confirmPassword"), `maxlength="${accountPasswordPolicy.maxLength}" autocomplete="new-password" dir="ltr" spellcheck="false"`)}</div>${data.passwordGenerated ? `<p class="account-password-notice" role="status">${h(label(lang, "generatedPassword"))}</p>` : ""}${feedback}<div class="button-row"><button type="submit" class="button button--primary">${h(label(lang, "review"))}</button>${cancel}</div></form>`;
}

export function templateEditorFields(state, template, errors = []) {
  const lang = state.lang;
  const field = (name, body) => `<div class="field"><label for="admin-${name}">${h(label(lang, name))} *</label>${body}${errors.includes(name.replace("template", "").toLowerCase()) ? `<p class="field-error">${h(label(lang, "invalid"))}</p>` : ""}</div>`;
  const invalid = name => errors.includes(name) ? ' aria-invalid="true"' : "";
  return `${field("templateLanguage", `<select id="admin-templateLanguage" name="templateLanguage" required>${["ar", "fr", "en"].map(language => `<option value="${language}"${template.language === language ? " selected" : ""}>${{ar:"العربية",fr:"Français",en:"English"}[language]}</option>`).join("")}</select>`)}${field("templateTitle", `<input id="admin-templateTitle" name="templateTitle" maxlength="${documentTemplateLimits.titleCharacters}" required value="${h(template.title)}"${invalid("title")}>`)}${field("templateBody", `<textarea id="admin-templateBody" name="templateBody" rows="12" maxlength="${documentTemplateLimits.bodyCharacters}" required dir="${template.language === "ar" ? "rtl" : "ltr"}"${invalid("body")}>${h(template.body)}</textarea>`)}<details class="template-token-help"><summary>${h(label(lang, "tokens"))}</summary><div class="button-row">${documentTemplateFields.map(key => `<button type="button" class="button button--secondary" data-action="template-insert-field" data-key="${key}">${h(label(lang, key))}</button>`).join("")}</div></details>`;
}

export function adminManagementDialog(state) {
  const data = state.adminManagement;
  if (!data?.mode || !state.signedIn || state.role !== "admin" || state.presentationMode ||
      !hasPermission(state, data.mode === "account" ? "users.manage" : "catalog.manage")) return "";
  const lang = state.lang;
  const close = dialogCloseButton(state, "management-close", data.busy);
  const cancel = button(t(lang, "cancel"), "management-close", "danger", data.busy ? "disabled" : "");
  let title = label(lang, data.mode === "account" ? "createAccount" : data.mode === "letterhead" ? "letterhead" : "template");
  const feedback = data.error ? `<p class="form-error" role="alert">${h(label(lang, data.error))}</p>` : "";
  let content;
  if (data.discard) {
    title = label(lang, "discardTitle");
    content = `<p>${h(label(lang, "discardText"))}</p><div class="button-row">${button(t(lang, "confirm"), "management-discard", "success")}${cancel}</div>`;
  } else if (data.confirm) {
    title = label(lang, data.mode === "account" ? "confirmAccount" : data.mode === "letterhead" ? "confirmLetterhead" : "confirmTemplate");
    content = data.mode === "account" ? `<dl class="detail-grid"><div><dt>${t(lang, "identity")}</dt><dd>${h(data.selected?.displayName)} · <bdi>${h(data.selected?.employeeNumber)}</bdi></dd></div><div><dt>${t(lang, "username")}</dt><dd><bdi>${h(data.draft.username)}</bdi></dd></div><div><dt>${t(lang, "role")}</dt><dd>${t(lang, data.draft.role)}</dd></div></dl>` :
      data.mode === "letterhead" ? `<p>${h(label(lang, "letterheadScope"))}</p>${letterheadPreview(state, data)}` :
      `<h3>${h(data.draft.title)}</h3><div class="document-text-preview" dir="${data.draft.language === "ar" ? "rtl" : "ltr"}">${h(data.draft.body)}</div>`;
    content += `${feedback}<div class="button-row">${button(t(lang, "confirm"), "management-save", "success", data.busy ? "disabled" : "")}${button(t(lang, "back"), "management-back", "primary", data.busy ? "disabled" : "")}${cancel}</div>`;
  } else if (data.loading) content = `<p role="status">${t(lang, "checkingSession")}</p>${cancel}`;
  else if (data.mode === "account") {
    content = accountWizardFields(state, feedback, cancel);
  } else content = `<form id="management-form" novalidate>${data.mode === "letterhead" ? letterheadEditor(state, data) : templateEditorFields(state, data.draft, data.fields)}<div class="field"><label for="management-reason">${h(label(lang, "reason"))} *</label><textarea id="management-reason" name="reason" minlength="5" maxlength="500" required${data.fields.includes("reason") ? ' aria-invalid="true"' : ""}>${h(data.reason)}</textarea></div>${feedback}<div class="button-row"><button type="submit" class="button button--primary">${h(label(lang, "review"))}</button>${cancel}</div></form>`;
  const progress = data.mode === "account" && !data.discard ? formStepper(state, data.confirm ? 3 : data.accountStep,
    [label(lang, "chooseEmployee"), label(lang, "accountCredentials"), label(lang, "accountReview")],
    { className: "account-stepper", label: label(lang, "accountSteps") }) : "";
  return `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form admin-management-dialog" role="dialog" aria-modal="true" aria-labelledby="management-title"${data.busy ? ' aria-busy="true"' : ""}>${close}<h2 id="management-title">${h(title)}</h2>${progress}${content}</section></div>`;
}
