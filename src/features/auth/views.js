import { t } from "../../shared/i18n.js";
import { card } from "../../ui/components.js";

function passwordToggle(s, field) {
  return `<button type="button" class="password-toggle" data-action="toggle-password" data-field="${field}" aria-controls="${field}" aria-pressed="false" aria-label="${t(s.lang, "showPassword")}" title="${t(s.lang, "showPassword")}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="password-toggle__slash" d="M3 21 21 3"/></svg>
  </button>`;
}

export function login(s) {
  return `<div class="login-layout">${card(`
    <div class="login-heading"><h1>${t(s.lang, "signIn")}</h1><p>${t(s.lang, "loginIntro")}</p></div>
    <form id="login-form">
    <div class="field module-content"><label for="username">${t(s.lang, "username")}</label><input id="username" name="username" autocomplete="username" required></div>
    <div class="field"><label for="password">${t(s.lang, "password")}</label><div class="password-field"><input id="password" name="password" type="password" autocomplete="current-password" required>${passwordToggle(s, "password")}</div></div>
    ${s.formError || s.authError ? `<p class="form-error" role="alert">${t(s.lang, s.authError || "loginError")}</p>` : ""}
    <div class="button-row"><button class="button button--primary" type="submit">${t(s.lang, "signIn")}</button><button class="button button--secondary" type="button" data-action="help">${t(s.lang, "help")}</button></div>
    </form>`, "login-card")}</div>`;
}
