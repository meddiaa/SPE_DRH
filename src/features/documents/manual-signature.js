import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { button, dialogCloseButton } from "../../ui/components.js";
import { t } from "../../shared/i18n.js";

export function manualSignatureDialog(s) {
  if (!s.signedIn || !s.manualSignatureTarget || s.role !== "hr" || !hasPermission(s, "documents.issue")) return "";
  return `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="manual-signature-title">
    ${dialogCloseButton(s, "manual-signature-cancel", s.manualSignatureBusy)}
    <h2 id="manual-signature-title">${t(s.lang, "manualSignatureConfirm")}</h2><p>${t(s.lang, "manualSignatureExplain")}</p>
    ${s.manualSignatureError ? `<p class="form-error" role="alert">${t(s.lang, "manualSignatureUnavailable")}</p>` : ""}
    <div class="button-row">${button(t(s.lang, "confirm"), "manual-signature-confirm", "success", s.manualSignatureBusy ? "disabled" : "")}
    ${button(t(s.lang, "cancel"), "manual-signature-cancel", "danger", s.manualSignatureBusy ? "disabled" : "")}</div></section></div>`;
}

export function createManualSignatureController({ state, draw, refreshDocument, refreshLeave }) {
  const allowed = () => state.signedIn && state.role === "hr" && !state.presentationMode && hasPermission(state, "documents.issue");
  function open(kind, id) {
    if (!allowed() || state.manualSignatureBusy || !["document", "leave"].includes(kind) ||
        state.page !== (kind === "document" ? "detail" : "leaveDetail")) return;
    const request = (kind === "document" ? state.requests : state.employeeLeaveRequests).find(item => String(item.id) === String(id));
    if (!request || request.manualSignedAt || (kind === "document" ? request.status !== "issued" : !request.documentAvailable)) return;
    state.manualSignatureTarget = { kind, id: request.id };
    state.manualSignatureError = false;
    draw();
  }
  function close() {
    if (state.manualSignatureBusy) return;
    state.manualSignatureTarget = null;
    state.manualSignatureError = false;
    draw();
  }
  async function confirm() {
    const target = state.manualSignatureTarget;
    if (!allowed() || !target || state.manualSignatureBusy) return;
    const epoch = state.authEpoch;
    state.manualSignatureBusy = true;
    state.manualSignatureError = false;
    draw();
    try {
      const result = await apiRequest(`/api/${target.kind === "document" ? "document" : "leave"}-requests/${target.id}/manual-signature`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken }, body: JSON.stringify({ confirmed: true }) });
      if (state.authEpoch !== epoch || !allowed()) return;
      if (!result.ok) { state.manualSignatureError = true; return; }
      state.manualSignatureTarget = null;
      if (target.kind === "document") await refreshDocument();
      else await refreshLeave();
    } catch { if (state.authEpoch === epoch) state.manualSignatureError = true; }
    finally { if (state.authEpoch === epoch) { state.manualSignatureBusy = false; draw(); } }
  }
  return { open, close, confirm };
}
