import { t } from "../../shared/i18n.js";
import { h, button, card } from "../../ui/components.js";

export function login(s) {
  return `<div class="login-layout">${card(`
    <div class="login-heading"><h1>${t(s.lang, "signIn")}</h1><p>${t(s.lang, "loginIntro")}</p></div>
    <form id="login-form"><div class="notice">${t(s.lang, "demoLogin")}</div>
    <div class="field module-content"><label for="username">${t(s.lang, "username")}</label><input id="username" name="username" autocomplete="username" required></div>
    <div class="field"><label for="password">${t(s.lang, "password")}</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
    ${s.formError || s.authError ? `<p class="form-error" role="alert">${t(s.lang, s.authError || "loginError")}</p>` : ""}
    <div class="button-row"><button class="button button--primary" type="submit">${t(s.lang, "signIn")}</button><button class="button button--secondary" type="button" data-action="help">${t(s.lang, "help")}</button></div>
    <div class="login-register"><span>${t(s.lang, "noAccount")}</span><button type="button" class="text-button" data-action="create-account">${t(s.lang, "createAccount")}</button></div>
    </form>`, "login-card")}</div>`;
}

export function registrationForm(s) {
  const draft = s.registrationDraft || {};
  const field = (key, type, autocomplete, maxLength, optional = false) =>
    `<div class="field"><label for="reg-${key}">${t(s.lang, key)}${optional ? "" : ' <span class="required-mark">*</span>'}</label><input id="reg-${key}" name="${key}" type="${type}" autocomplete="${autocomplete}" maxlength="${maxLength}" value="${h(draft[key] || "")}" ${optional ? "" : "required"}></div>`;
  return `<div class="registration-layout">${card(`
    <div class="login-heading"><h1>${t(s.lang, "createAccount")}</h1><p>${t(s.lang, "accountRequestIntro")}</p></div>
    <div class="notice">${t(s.lang, "registrationDemoNotice")}</div>
    <form id="registration-form" class="module-content">
      <div class="form-grid">
        ${field("employeeNumber", "text", "off", 50)}
        ${field("dateOfBirth", "date", "bday", 10)}
        ${field("firstName", "text", "given-name", 100)}
        ${field("lastName", "text", "family-name", 100)}
        ${field("email", "email", "email", 100)}
        ${field("phone", "tel", "tel", 50, true)}
      </div>
      <p class="help-text">${t(s.lang, "emailAsUsername")}</p>
      <div class="form-grid module-content">
        <div class="field"><label for="reg-password">${t(s.lang, "password")} <span class="required-mark">*</span></label><input id="reg-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required><p class="help-text">${t(s.lang, "passwordHelp")}</p></div>
        <div class="field"><label for="reg-confirmPassword">${t(s.lang, "confirmPassword")} <span class="required-mark">*</span></label><input id="reg-confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div>
      </div>
      ${s.registrationError ? `<p class="form-error" role="alert">${t(s.lang, s.registrationError)}</p>` : ""}
      <div class="button-row">${button(t(s.lang, "backToLogin"), "login", "secondary")}<button type="submit" class="button button--primary">${t(s.lang, "sendAccountRequest")}</button></div>
    </form>`, "registration-card")}</div>`;
}

export function registrationSubmitted(s) {
  return `<div class="login-layout">${card(`<div class="login-heading"><h1>${t(s.lang, "accountRequestSent")}</h1><p>${t(s.lang, "accountRequestSentText")}</p></div><div class="button-row">${button(t(s.lang, "backToLogin"), "login", "primary")}</div>`, "login-card")}</div>`;
}
