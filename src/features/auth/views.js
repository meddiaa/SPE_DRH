import { t } from "../../shared/i18n.js";
import { h, button, card, dialogCloseButton } from "../../ui/components.js";

function passwordToggle(s, field) {
  return `<button type="button" class="password-toggle" data-action="toggle-password" data-field="${field}" aria-controls="${field}" aria-pressed="false" aria-label="${t(s.lang, "showPassword")}" title="${t(s.lang, "showPassword")}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="password-toggle__slash" d="M3 21 21 3"/></svg>
  </button>`;
}

export function login(s) {
  const accountStatus = s.authError === "accountPendingLogin" || s.authError === "accountRejectedLogin";
  const statusDialog = accountStatus ? `<div class="modal-backdrop"><section class="confirm-dialog ${s.authError === "accountRejectedLogin" ? "confirm-dialog--danger" : ""}" role="dialog" aria-modal="true" aria-labelledby="account-status-title" aria-describedby="account-status-description">
    ${dialogCloseButton(s, "dismiss-account-status")}
    <h2 id="account-status-title">${t(s.lang, s.authError === "accountPendingLogin" ? "accountPendingTitle" : "accountRejectedTitle")}</h2>
    <p id="account-status-description">${t(s.lang, s.authError)}</p>
    ${s.authError === "accountRejectedLogin" && s.authDetail ? `<div class="message-box message-box--warning"><h3>${t(s.lang, "accountRejectionReason")}</h3><p>${h(s.authDetail)}</p></div>` : ""}
    <div class="button-row button-row--end"><button type="button" class="button button--primary" data-action="dismiss-account-status">${t(s.lang, "close")}</button></div>
  </section></div>` : "";
  return `<div class="login-layout">${card(`
    <div class="login-heading"><h1>${t(s.lang, "signIn")}</h1><p>${t(s.lang, "loginIntro")}</p></div>
    <form id="login-form"><div class="notice">${t(s.lang, "demoLogin")}</div>
    <div class="field module-content"><label for="username">${t(s.lang, "username")}</label><input id="username" name="username" autocomplete="username" required></div>
    <div class="field"><label for="password">${t(s.lang, "password")}</label><div class="password-field"><input id="password" name="password" type="password" autocomplete="current-password" required>${passwordToggle(s, "password")}</div></div>
    ${s.formError || (s.authError && !accountStatus) ? `<p class="form-error" role="alert">${t(s.lang, s.authError || "loginError")}</p>` : ""}
    <div class="button-row"><button class="button button--primary" type="submit">${t(s.lang, "signIn")}</button><button class="button button--secondary" type="button" data-action="help">${t(s.lang, "help")}</button></div>
    <div class="login-register"><span>${t(s.lang, "noAccount")}</span><button type="button" class="text-button" data-action="create-account">${t(s.lang, "createAccount")}</button></div>
    </form>`, "login-card")}</div>${statusDialog}`;
}

export function registrationForm(s) {
  const draft = s.registrationDraft || {};
  const field = (key, type, autocomplete, maxLength, optional = false) =>
    `<div class="field"><label for="reg-${key}">${t(s.lang, key)}${optional ? "" : ' <span class="required-mark">*</span>'}</label><input id="reg-${key}" name="${key}" type="${type}" autocomplete="${autocomplete}" maxlength="${maxLength}" value="${h(draft[key] || "")}" ${optional ? "" : "required"}></div>`;
  return `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--registration" role="dialog" aria-modal="true" aria-labelledby="registration-form-title">
    ${dialogCloseButton(s, "login", s.registrationBusy)}
    <div class="login-heading"><h2 id="registration-form-title">${t(s.lang, "createAccount")}</h2><p>${t(s.lang, "accountRequestIntro")}</p></div>
    <div class="control-group registration-languages" aria-label="${t(s.lang, "language")}">${["fr", "en", "ar"].map(lang => `<button type="button" class="language-button" data-action="language" data-lang="${lang}" aria-pressed="${s.lang === lang}">${lang.toUpperCase()}</button>`).join("")}</div>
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
        <div class="field"><label for="reg-password">${t(s.lang, "password")} <span class="required-mark">*</span></label><div class="password-field"><input id="reg-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>${passwordToggle(s, "reg-password")}</div><p class="help-text">${t(s.lang, "passwordHelp")}</p></div>
        <div class="field"><label for="reg-confirmPassword">${t(s.lang, "confirmPassword")} <span class="required-mark">*</span></label><div class="password-field"><input id="reg-confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>${passwordToggle(s, "reg-confirmPassword")}</div></div>
      </div>
      ${s.registrationError ? `<p class="form-error" role="alert">${t(s.lang, s.registrationError)}</p>` : ""}
      <div class="button-row">${button(t(s.lang, "backToLogin"), "login", "secondary", s.registrationBusy ? "disabled" : "")}<button type="submit" class="button button--primary" ${s.registrationBusy ? "disabled" : ""}>${t(s.lang, "sendAccountRequest")}</button></div>
    </form></section></div>`;
}

export function registrationSubmitted(s) {
  return `${login(s)}<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="registration-submitted-title" aria-describedby="registration-submitted-description">
    ${dialogCloseButton(s, "login")}
    <h2 id="registration-submitted-title">${t(s.lang, "accountRequestSent")}</h2>
    <div id="registration-submitted-description"><p>${t(s.lang, "accountRequestSentText")}</p><p>${t(s.lang, "accountRequestCheckLater")}</p></div>
    <div class="button-row button-row--end">${button(t(s.lang, "backToLogin"), "login")}</div>
  </section></div>`;
}
