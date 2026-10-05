import { requestRef, allowedTransitions } from "../../demo/data.js";
import { hasPermission } from "../../app/access.js";
import { apiRequest } from "../../api/request.js";

export function createDocumentController({ state, flash, draw }) {
  async function loadRequests() {
    if (!state.signedIn || !["employee", "hr"].includes(state.role) || state.documentRequestsLoading ||
        !hasPermission(state, state.role === "employee" ? "requests.view_own" : "requests.view")) return;
    const epoch = state.authEpoch;
    state.documentRequestsLoading = true;
    state.documentRequestsError = "";
    draw();
    try {
      const result = await apiRequest("/api/document-requests");
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !Array.isArray(result.body?.requests)) throw new Error("Requests unavailable");
      state.requests = result.body.requests;
    } catch {
      if (state.authEpoch === epoch) state.documentRequestsError = "documentRequestsUnavailable";
    } finally {
      if (state.authEpoch === epoch) { state.documentRequestsLoading = false; draw(); }
    }
  }

  async function submitRequest(typeId) {
    if (!state.signedIn || state.role !== "employee" || !hasPermission(state, "requests.create") || state.documentSubmitBusy) return;
    const epoch = state.authEpoch;
    const flow = state.documentFlowVersion;
    state.documentSubmitBusy = true;
    state.documentSubmitError = "";
    draw();
    try {
      const result = await apiRequest("/api/document-requests", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken }, body: JSON.stringify({ typeId }) });
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !result.body?.request) throw new Error("submission failed");
      state.requests.unshift(result.body.request);
      if (state.documentFlowVersion === flow) {
        state.createdId = result.body.request.id;
        state.step = 3;
      } else if (["dashboard", "myRequests", "myDocuments"].includes(state.page)) {
        draw();
      }
    } catch {
      if (state.authEpoch === epoch && state.documentFlowVersion === flow) state.documentSubmitError = "documentSubmitUnavailable";
    } finally {
      if (state.authEpoch === epoch && state.documentFlowVersion === flow) { state.documentSubmitBusy = false; draw(state.step === 3); }
    }
  }
  async function loadCatalog() {
    if (!state.signedIn || state.catalogLoading) return;
    const epoch = state.authEpoch;
    state.catalogLoading = true;
    state.catalogError = "";
    draw();
    try {
      const result = await apiRequest("/api/document-types");
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !Array.isArray(result.body?.types)) throw new Error("catalog unavailable");
      state.documentCatalog = result.body.types;
    } catch {
      if (state.authEpoch === epoch) state.catalogError = "catalogUnavailable";
    } finally {
      if (state.authEpoch === epoch) { state.catalogLoading = false; draw(); }
    }
  }

  function prepareCatalogType(form) {
    if (!state.signedIn || state.role !== "admin" || state.page !== "documentCatalog" || !hasPermission(state, "catalog.manage") ||
        !state.catalogFormOpen || state.catalogBusy || state.catalogConfirmAction) return;
    const draft = {
      kind: form.elements.kind.value,
      nameFr: form.elements.nameFr.value.trim(),
      nameEn: form.elements.nameEn.value.trim(),
      nameAr: form.elements.nameAr.value.trim()
    };
    state.catalogDraft = draft;
    if (!["attestation", "certificat", "autre"].includes(draft.kind) ||
        !draft.nameFr || !draft.nameEn || !draft.nameAr) {
      state.catalogError = "catalogRequired";
      draw();
      return;
    }
    state.catalogError = "";
    state.catalogConfirmAction = "create";
    state.catalogConfirmTypeId = null;
    draw();
  }

  function prepareCatalogRetirement(id) {
    if (!state.signedIn || state.role !== "admin" || state.page !== "documentCatalog" || !hasPermission(state, "catalog.manage") ||
        state.catalogFormOpen || state.catalogBusy) return;
    if (!state.documentCatalog.some(type => type.id === id && type.active !== false)) return;
    state.catalogError = "";
    state.catalogConfirmAction = "retire";
    state.catalogConfirmTypeId = id;
    draw();
  }

  function cancelCatalogConfirmation() {
    if (state.catalogBusy) return;
    state.catalogConfirmAction = null;
    state.catalogConfirmTypeId = null;
    draw();
  }

  async function confirmCatalogAction() {
    if (!state.signedIn || state.role !== "admin" || !hasPermission(state, "catalog.manage") || state.catalogBusy) return;
    const action = state.catalogConfirmAction;
    if (!["create", "retire"].includes(action)) return;
    const draft = { ...state.catalogDraft };
    const retireId = state.catalogConfirmTypeId;
    if (action === "retire" && !state.documentCatalog.some(type => type.id === retireId && type.active !== false)) return;
    const epoch = state.authEpoch;
    state.catalogBusy = true;
    state.catalogError = "";
    draw();
    try {
      const result = await apiRequest(action === "create" ? "/api/admin/document-types" :
        `/api/admin/document-types/${encodeURIComponent(retireId)}`, action === "create" ? {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({ kind: draft.kind, names: { fr: draft.nameFr, en: draft.nameEn, ar: draft.nameAr } })
      } : { method: "DELETE", headers: { "X-CSRF-Token": state.csrfToken } });
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !result.body?.type) {
        state.catalogError = action === "create" && result.status === 409 ? "catalogDuplicate" :
          result.status === 400 ? "catalogInvalid" : "catalogUnavailable";
        state.catalogConfirmAction = null;
        state.catalogConfirmTypeId = null;
        return;
      }
      if (action === "create") {
        state.documentCatalog.push(result.body.type);
        state.catalogDraft = { kind: "attestation", nameFr: "", nameEn: "", nameAr: "" };
        state.catalogFormOpen = false;
      } else {
        const index = state.documentCatalog.findIndex(type => type.id === retireId);
        if (index !== -1) state.documentCatalog[index] = result.body.type;
        if (state.formType === retireId) state.formType = "";
      }
      state.catalogConfirmAction = null;
      state.catalogConfirmTypeId = null;
      flash(action === "create" ? "catalogCreated" : "catalogRetired");
    } catch {
      if (state.authEpoch === epoch) {
        state.catalogError = "catalogUnavailable";
        state.catalogConfirmAction = null;
        state.catalogConfirmTypeId = null;
      }
    } finally {
      if (state.authEpoch === epoch) { state.catalogBusy = false; draw(); }
    }
  }

  async function transition(status, reason = "") {
    const request = state.requests.find(r => r.id === state.selectedId);
    if (!state.signedIn || !request || state.role !== "hr" || !allowedTransitions[request.status].includes(status) ||
        !hasPermission(state, status === "issued" ? "documents.issue" : "requests.process")) return;
    const action = { in_progress: "take", approved: "approve", rejected: "reject", issued: "issue" }[status];
    const epoch = state.authEpoch;
    let result;
    try {
      result = await apiRequest(`/api/document-requests/${request.id}/${action}`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify(reason ? { reason } : {}) });
    } catch { if (state.authEpoch === epoch) flash("loginUnavailable"); return; }
    if (state.authEpoch !== epoch) return;
    if (!result.ok || !result.body?.request) { await loadRequests(); flash("loginUnavailable"); return; }
    const index = state.requests.findIndex(item => item.id === request.id);
    if (index !== -1) state.requests[index] = result.body.request;
    state.confirmAction = null;
    state.rejectReason = "";
    state.formError = false;
    flash(status);
  }

  async function downloadDemo(id) {
    const request = state.requests.find(r => r.id === id);
    if (!state.signedIn || !request || request.status !== "issued" ||
        (state.role === "employee" && (!hasPermission(state, "documents.view_own") || request.employee !== "self")) ||
        (state.role === "hr" && !hasPermission(state, "documents.issue")) ||
        !["employee", "hr"].includes(state.role)) return;
    let response;
    try { response = await fetch(`/api/document-requests/${id}/download`, { credentials: "same-origin", cache: "no-store" }); }
    catch { flash("loginUnavailable"); return; }
    if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) { flash("loginUnavailable"); return; }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `${requestRef(request.id)}-DEMO.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash("demoDownload");
  }

  return { transition, downloadDemo, submitRequest, loadRequests, loadCatalog, prepareCatalogType, prepareCatalogRetirement,
    cancelCatalogConfirmation, confirmCatalogAction };
}
