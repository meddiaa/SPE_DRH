import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { accountInputErrors, accountPasswordPolicy, templateInputErrors, documentTemplateFields } from "../../shared/admin-management.js";
import { letterheadUploadMaxBytes } from "../../shared/document-letterhead.js";

const empty = () => ({ mode: "", loading: false, busy: false, error: "", fields: [], confirm: false, discard: false,
  draft: {}, baseline: "", employees: [], selected: null, q: "", page: 1, total: 0, accountStep: 1,
  passwordVisible: false, passwordGenerated: false, typeId: "", version: 0, reason: "" });
export function createAdminManagement({ state, draw, reloadUsers, reloadCatalog, request = apiRequest }) {
  let generation = 0, password = "", confirmationPassword = "", letterheadFile = null;
  let searchTimer;
  const current = () => state.adminManagement;
  const allowed = permission => state.signedIn && state.role === "admin" && !state.presentationMode && hasPermission(state, permission);
  function cancelEmployeeSearch() { clearTimeout(searchTimer); searchTimer = undefined; }
  function reset() { cancelEmployeeSearch(); generation++; password = ""; confirmationPassword = ""; letterheadFile = null; state.adminManagement = empty(); }
  reset();
  const dirty = () => !!current()?.mode && (!!letterheadFile || !!password || !!current().reason || !!current().selected ||
    (current().baseline !== "" && JSON.stringify(current().draft) !== current().baseline));
  function capture(form) {
    if (!form || !current().mode || current().busy || current().confirm || current().discard) return;
    const data = current(), value = key => form.elements?.namedItem?.(key)?.value ?? form.elements?.[key]?.value;
    if (data.mode === "account") {
      if (value("username") !== undefined) data.draft.username = value("username");
      if (value("role") !== undefined) data.draft.role = value("role");
      if (value("password") !== undefined) {
        if (password !== value("password")) data.passwordGenerated = false;
        password = value("password");
      }
      if (value("confirmPassword") !== undefined) confirmationPassword = value("confirmPassword");
    } else {
      if (data.mode === "letterhead") {
        const input = form.elements?.namedItem?.("letterheadFile") ?? form.elements?.letterheadFile;
        const selected = input?.files?.[0];
        if (selected) { letterheadFile = selected; data.uploadName = selected.name; data.uploadSize = selected.size; }
      }
      for (const [key, name] of [["language", "templateLanguage"], ["title", "templateTitle"], ["body", "templateBody"]]) {
        if (value(name) !== undefined) data.draft[key] = value(name);
      }
      if (value("reason") !== undefined) data.reason = value("reason");
    }
  }
  function selectEmployee(id) {
    const data = current();
    if (!allowed("users.manage") || data.mode !== "account" || data.accountStep !== 1 || searchTimer !== undefined || data.loading || data.busy || data.confirm || data.discard) return;
    const selected = data.employees.find(person => String(person.id) === String(id));
    if (!selected) return;
    if (data.selected?.id !== selected.id) {
      password = ""; confirmationPassword = ""; data.passwordVisible = false; data.passwordGenerated = false;
      if (!data.draft.username || data.draft.username === `agent.${data.selected?.id}`) data.draft.username = `agent.${selected.id}`;
    }
    data.selected = selected; data.accountStep = 2; data.fields = []; data.error = ""; draw();
  }
  function restoreCredentials(form) {
    const data = current();
    if (!form || !allowed("users.manage") || data.mode !== "account" || data.accountStep !== 2 || data.confirm || data.discard) return;
    const input = name => form.elements?.namedItem?.(name) ?? form.elements?.[name];
    if (input("password")) input("password").value = password;
    if (input("confirmPassword")) input("confirmPassword").value = confirmationPassword;
  }
  function generatePassword() {
    const data = current();
    if (!allowed("users.manage") || data.mode !== "account" || data.accountStep !== 2 || data.busy || data.confirm || data.discard) return;
    try {
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(accountPasswordPolicy.generatedLength));
      // 256 is divisible by 64, so each character is selected without modulo bias.
      password = Array.from(bytes, byte => alphabet[byte & 63]).join("");
      confirmationPassword = password; data.passwordGenerated = true; data.passwordVisible = true;
      data.fields = data.fields.filter(field => !["password", "confirmPassword"].includes(field)); data.error = "";
    } catch { data.error = "failed"; }
    draw();
  }
  function queueEmployeeSearch(value) {
    const data = current();
    if (data.mode !== "account" || data.accountStep !== 1 || data.discard || value === data.q) return;
    data.q = value;
    generation++;
    cancelEmployeeSearch();
    searchTimer = setTimeout(() => void loadEmployees(1), 300);
  }
  async function loadEmployees(page = 1, q = current().q) {
    cancelEmployeeSearch();
    if (!allowed("users.manage") || current().mode !== "account" || current().accountStep !== 1 || current().busy) return;
    const data = current(), epoch = state.authEpoch, serial = ++generation;
    data.loading = true; data.page = page; data.q = String(q).slice(0, 100); data.error = "";
    if (!data.discard) draw();
    try {
      const result = await request(`/api/admin/users/employees?${new URLSearchParams({ q: data.q.trim(), page: String(page) })}`);
      if (generation !== serial || state.authEpoch !== epoch || current() !== data || !allowed("users.manage")) return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw Error("unavailable");
      data.employees = result.body.employees; data.total = result.body.total;
    } catch { if (generation === serial && current() === data) data.error = "failed"; }
    finally { if (generation === serial && current() === data) { data.loading = false; if (!data.discard) draw(); } }
  }
  async function openAccount() {
    if (!allowed("users.manage")) return;
    reset(); Object.assign(current(), { mode: "account", draft: { username: "", role: "employee" } });
    current().baseline = JSON.stringify(current().draft); await loadEmployees();
  }
  async function openTemplate(typeId, shared = false) {
    if (!allowed("catalog.manage")) return;
    reset(); const data = current(), epoch = state.authEpoch, serial = generation;
    Object.assign(data, { mode: shared ? "letterhead" : "template", typeId, loading: true }); draw();
    try {
      const result = await request(shared ? "/api/admin/document-letterhead" : `/api/admin/document-types/${encodeURIComponent(typeId)}/template`);
      if (generation !== serial || current() !== data || state.authEpoch !== epoch || !allowed("catalog.manage")) return;
      const template = shared ? result.body?.letterhead : result.body?.template;
      if (!result.ok || !template || !Number.isSafeInteger(template.version)) throw Error("unavailable");
      data.draft = shared ? {} : { language: template.language, title: template.title, body: template.body };
      if (shared) { data.currentFileName = template.fileName || ""; data.currentFormat = template.format || "text"; }
      data.version = template.version; data.baseline = JSON.stringify(data.draft);
    } catch { if (generation === serial && current() === data) data.error = "failed"; }
    finally { if (generation === serial && current() === data) { data.loading = false; draw(); } }
  }
  function review(form) {
    const data = current();
    if (!data.mode || data.busy || data.loading || data.confirm || data.discard) return;
    capture(form); data.error = "";
    if (data.mode === "account") {
      if (data.accountStep !== 2 || !data.selected) return;
      data.draft.username = data.draft.username.trim().toLowerCase();
      data.fields = accountInputErrors({ ...data.draft, password, employeeId: data.selected?.id,
        expectedCivilVersion: data.selected?.civilVersion });
      if (password !== confirmationPassword) data.fields.push("confirmPassword");
    } else {
      if (data.mode === "letterhead") {
        data.fields = !letterheadFile || !/\.docx$/iu.test(letterheadFile.name || "") || !Number.isSafeInteger(letterheadFile.size) ||
          letterheadFile.size < 22 || letterheadFile.size > letterheadUploadMaxBytes ? ["letterheadFile"] : [];
      } else {
        data.draft.title = data.draft.title.trim();
        data.fields = templateInputErrors(data.draft);
      }
      data.reason = data.reason.trim();
      if (data.reason.length < 5 || data.reason.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(data.reason)) data.fields.push("reason");
    }
    if (data.fields.length) {
      data.error = "invalid";
      if (data.fields.includes("password")) { password = ""; data.passwordGenerated = false; }
      if (data.fields.includes("password") || data.fields.includes("confirmPassword")) confirmationPassword = "";
    } else { data.confirm = true; data.passwordVisible = false; }
    draw();
  }
  async function save() {
    const data = current(), epoch = state.authEpoch, serial = generation;
    if (!data.confirm || data.busy || !allowed(data.mode === "account" ? "users.manage" : "catalog.manage")) return;
    data.busy = true; data.error = ""; draw();
    try {
      const payload = data.mode === "account" ? { ...data.draft, password, employeeId: data.selected.id,
        expectedCivilVersion: data.selected.civilVersion } : { [data.mode === "letterhead" ? "content" : "template"]: data.draft, expectedVersion: data.version, reason: data.reason };
      const upload = data.mode === "letterhead";
      const result = await request(data.mode === "account" ? "/api/admin/users" : data.mode === "letterhead" ? "/api/admin/document-letterhead" : `/api/admin/document-types/${encodeURIComponent(data.typeId)}/template`,
        { method: data.mode === "account" ? "POST" : "PUT", headers: { "Content-Type": upload ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/json", "X-CSRF-Token": state.csrfToken,
          ...(upload ? { "X-Letterhead-Name": encodeURIComponent(letterheadFile.name), "X-Letterhead-Version": String(data.version), "X-Letterhead-Reason": encodeURIComponent(data.reason) } : {}) }, body: upload ? letterheadFile : JSON.stringify(payload) });
      if (generation !== serial || state.authEpoch !== epoch || current() !== data) return;
      if (!result.ok) { data.error = result.status === 409 ? result.body?.error === "ACCOUNT_EXISTS" ? "duplicate" : "conflict" : upload && [400, 413, 415].includes(result.status) ? "uploadInvalid" : "failed"; return; }
      const account = data.mode === "account";
      reset(); if (account) await reloadUsers(); else await reloadCatalog();
    } catch { if (generation === serial && current() === data) data.error = "failed"; }
    finally { if (generation === serial && current() === data) data.busy = false; draw(); }
  }
  function close() {
    if (current().busy) return;
    if (current().discard) current().discard = false;
    else if (dirty()) current().discard = true;
    else reset();
    draw();
  }
  function insertToken(key, form) {
    if (!documentTemplateFields.includes(key)) return;
    const input = form?.elements?.templateBody;
    if (!input) return;
    input.setRangeText(`{{${key}}}`, input.selectionStart, input.selectionEnd, "end");
    input.dispatchEvent(new Event("input", { bubbles: true })); input.focus({ preventScroll: true });
  }
  return { reset, capture, review, save, close, dirty, loadEmployees, queueEmployeeSearch, openAccount, openTemplate, insertToken,
    selectEmployee, restoreCredentials, generatePassword,
    handle(action, target, form) {
      if (!action.startsWith("management-") && !["edit-document-template", "create-user-account", "edit-shared-letterhead"].includes(action)) return false;
      if (action === "create-user-account") void openAccount();
      else if (action === "edit-document-template") void openTemplate(target.dataset.id);
      else if (action === "edit-shared-letterhead") void openTemplate("", true);
      else if (action === "management-reload-template" && !current().loading && !current().baseline &&
        ["template", "letterhead"].includes(current().mode)) void openTemplate(current().typeId, current().mode === "letterhead");
      else if (action === "management-close") { capture(form); close(); }
      else if (action === "management-discard" && current().discard && !current().busy) { reset(); draw(); }
      else if (action === "management-back" && !current().busy && !current().discard) { current().confirm = false; draw(); }
      else if (action === "management-save") void save();
      else if (action === "management-select-employee") selectEmployee(target.dataset.id);
      else if (action === "management-change-employee" && current().mode === "account" && !current().busy && !current().confirm && !current().discard) {
        capture(form); current().accountStep = 1; current().passwordVisible = false; void loadEmployees(current().page);
      }
      else if (action === "management-generate-password") { capture(form); generatePassword(); }
      else if (action === "management-toggle-password" && current().mode === "account" && !current().busy && !current().confirm && !current().discard) {
        capture(form); current().passwordVisible = !current().passwordVisible; draw();
      }
      else if (action === "management-clear-search") void loadEmployees(1, "");
      else if (action === "management-employees-page" && searchTimer === undefined) { capture(form); void loadEmployees(Number(target.dataset.page)); }
      return true;
    } };
}
