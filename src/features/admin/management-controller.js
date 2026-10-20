import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { accountInputErrors, templateInputErrors, documentTemplateFields } from "../../shared/admin-management.js";

const empty = () => ({ mode: "", loading: false, busy: false, error: "", fields: [], confirm: false, discard: false,
  draft: {}, baseline: "", employees: [], selected: null, q: "", page: 1, total: 0, typeId: "", version: 0, reason: "" });
export function createAdminManagement({ state, draw, reloadUsers, reloadCatalog, request = apiRequest }) {
  let generation = 0, password = "", confirmationPassword = "";
  const current = () => state.adminManagement;
  const allowed = permission => state.signedIn && state.role === "admin" && !state.presentationMode && hasPermission(state, permission);
  function reset() { generation++; password = ""; confirmationPassword = ""; state.adminManagement = empty(); }
  reset();
  const dirty = () => !!current()?.mode && (!!password || !!current().reason || !!current().selected || JSON.stringify(current().draft) !== current().baseline);
  function capture(form) {
    if (!form || !current().mode || current().busy || current().confirm || current().discard) return;
    const data = current(), value = key => form.elements?.namedItem?.(key)?.value ?? form.elements?.[key]?.value;
    if (data.mode === "account") {
      if (value("username") !== undefined) data.draft.username = value("username");
      if (value("role") !== undefined) data.draft.role = value("role");
      if (value("employeeId") !== undefined) data.selected = data.employees.find(item => String(item.id) === value("employeeId")) ||
        (String(data.selected?.id) === value("employeeId") ? data.selected : null);
      if (value("password") !== undefined) password = value("password");
      if (value("confirmPassword") !== undefined) confirmationPassword = value("confirmPassword");
    } else {
      for (const [key, name] of [["language", "templateLanguage"], ["title", "templateTitle"], ["body", "templateBody"]]) {
        if (value(name) !== undefined) data.draft[key] = value(name);
      }
      if (value("reason") !== undefined) data.reason = value("reason");
    }
  }
  async function loadEmployees(page = 1, q = current().q) {
    if (!allowed("users.manage") || current().mode !== "account" || current().busy) return;
    const data = current(), epoch = state.authEpoch, serial = ++generation;
    data.loading = true; data.page = page; data.q = String(q).trim().slice(0, 100); data.error = ""; draw();
    try {
      const result = await request(`/api/admin/users/employees?${new URLSearchParams({ q: data.q, page: String(page) })}`);
      if (generation !== serial || state.authEpoch !== epoch || current() !== data || !allowed("users.manage")) return;
      if (!result.ok || !Array.isArray(result.body?.employees)) throw Error("unavailable");
      data.employees = result.body.employees; data.total = result.body.total;
    } catch { if (generation === serial && current() === data) data.error = "failed"; }
    finally { if (generation === serial && current() === data) { data.loading = false; draw(); } }
  }
  async function openAccount() {
    if (!allowed("users.manage")) return;
    reset(); Object.assign(current(), { mode: "account", draft: { username: "", role: "employee" } });
    current().baseline = JSON.stringify(current().draft); await loadEmployees();
  }
  async function openTemplate(typeId) {
    if (!allowed("catalog.manage")) return;
    reset(); const data = current(), epoch = state.authEpoch, serial = generation;
    Object.assign(data, { mode: "template", typeId, loading: true }); draw();
    try {
      const result = await request(`/api/admin/document-types/${encodeURIComponent(typeId)}/template`);
      if (generation !== serial || current() !== data || state.authEpoch !== epoch || !allowed("catalog.manage")) return;
      if (!result.ok || !result.body?.template) throw Error("unavailable");
      const template = result.body.template;
      data.draft = { language: template.language, title: template.title, body: template.body };
      data.version = template.version; data.baseline = JSON.stringify(data.draft);
    } catch { if (generation === serial && current() === data) data.error = "failed"; }
    finally { if (generation === serial && current() === data) { data.loading = false; draw(); } }
  }
  function review(form) {
    const data = current();
    if (!data.mode || data.busy || data.loading || data.confirm || data.discard) return;
    capture(form); data.error = "";
    if (data.mode === "account") {
      data.draft.username = data.draft.username.trim().toLowerCase();
      data.fields = accountInputErrors({ ...data.draft, password, employeeId: data.selected?.id,
        expectedCivilVersion: data.selected?.civilVersion });
      if (password !== confirmationPassword) data.fields.push("confirmPassword");
    } else {
      data.draft.title = data.draft.title.trim();
      data.fields = templateInputErrors(data.draft);
      data.reason = data.reason.trim();
      if (data.reason.length < 5 || data.reason.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(data.reason)) data.fields.push("reason");
    }
    if (data.fields.length) { data.error = "invalid"; password = ""; confirmationPassword = ""; }
    else data.confirm = true;
    draw();
  }
  async function save() {
    const data = current(), epoch = state.authEpoch, serial = generation;
    if (!data.confirm || data.busy || !allowed(data.mode === "account" ? "users.manage" : "catalog.manage")) return;
    data.busy = true; data.error = ""; draw();
    try {
      const payload = data.mode === "account" ? { ...data.draft, password, employeeId: data.selected.id,
        expectedCivilVersion: data.selected.civilVersion } : { template: data.draft, expectedVersion: data.version, reason: data.reason };
      const result = await request(data.mode === "account" ? "/api/admin/users" : `/api/admin/document-types/${encodeURIComponent(data.typeId)}/template`,
        { method: data.mode === "account" ? "POST" : "PUT", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken }, body: JSON.stringify(payload) });
      if (generation !== serial || state.authEpoch !== epoch || current() !== data) return;
      if (!result.ok) { data.error = result.status === 409 ? result.body?.error === "ACCOUNT_EXISTS" ? "duplicate" : "conflict" : "failed"; return; }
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
  return { reset, capture, review, save, close, dirty, loadEmployees, openAccount, openTemplate, insertToken,
    handle(action, target, form) {
      if (!action.startsWith("management-") && action !== "edit-document-template" && action !== "create-user-account") return false;
      if (action === "create-user-account") void openAccount();
      else if (action === "edit-document-template") void openTemplate(target.dataset.id);
      else if (action === "management-close") { capture(form); close(); }
      else if (action === "management-discard" && current().discard && !current().busy) { reset(); draw(); }
      else if (action === "management-back" && !current().busy) { current().confirm = false; password = ""; confirmationPassword = ""; draw(); }
      else if (action === "management-save") void save();
      else if (action === "management-employees-page") { capture(form); void loadEmployees(Number(target.dataset.page)); }
      return true;
    } };
}
