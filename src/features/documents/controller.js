import { createSubmissionKey } from "../../api/submission-key.js";
import { requestRef, allowedTransitions } from "../../demo/data.js";
import { hasPermission } from "../../app/access.js";
import { templateInputErrors } from "../../shared/admin-management.js";
import { apiRequest, requestListPath, requestPageMetadata, updateRequestPageSummary } from "../../api/request.js";
import { paperFieldValues, updatePaperDetail, validatePaperDetails } from "./paper-fields.js";
import { validatePaperValues } from "../../shared/ministry-papers.js";

export function createDocumentController({ state, flash, draw }) {
  let detailRefreshVersion = 0;
  let listVersion = 0;
  const submissionKey = createSubmissionKey();
  function updateRequestDetail(key, value) {
    const type = state.documentCatalog.find(item => item.id === state.formType);
    if (!type?.templateKey || state.role !== "employee" || state.page !== "newRequest" || state.step !== 1) return;
    state.documentRequestDetails = updatePaperDetail(type.requestFields, state.documentRequestDetails || {}, key, value);
    state.documentSubmitError = "";
  }

  function validateRequestDetails(typeId = state.formType) {
    const type = state.documentCatalog.find(item => item.id === typeId && item.active !== false);
    if (!type?.templateKey) return true;
    const error = validatePaperDetails(type.requestFields, state.documentRequestDetails || {});
    state.documentSubmitError = error;
    return !error;
  }

  async function loadRequests(page = 1) {
    if (!state.signedIn || !["employee", "hr"].includes(state.role) ||
        !hasPermission(state, state.role === "employee" ? "requests.view_own" : "requests.view")) return;
    const epoch = state.authEpoch;
    const version = ++listVersion, context = state.page;
    const path = requestListPath("document", { page, q: context === "requests" ? state.search : "",
      status: context === "myDocuments" ? "issued" : context === "requests" ? state.filter : "" });
    state.documentRequestsLoading = true;
    state.documentRequestsError = "";
    draw();
    try {
      const result = await apiRequest(path);
      if (state.authEpoch !== epoch || version !== listVersion || context !== state.page) return;
      if (!result.ok || !Array.isArray(result.body?.requests)) throw new Error("Requests unavailable");
      state.requests = result.body.requests;
      state.documentRequestPage = requestPageMetadata(result.body);
    } catch {
      if (state.authEpoch === epoch && version === listVersion) state.documentRequestsError = "documentRequestsUnavailable";
    } finally {
      if (state.authEpoch === epoch && version === listVersion) { state.documentRequestsLoading = false; draw(); }
    }
  }

  async function refreshSelected() {
    const id = state.selectedId;
    if (!state.signedIn || !["employee", "hr"].includes(state.role) || state.page !== "detail" || !id ||
        !hasPermission(state, state.role === "employee" ? "requests.view_own" : "requests.view")) return;
    const epoch = state.authEpoch;
    const version = ++detailRefreshVersion;
    state.documentDetailLoading = true;
    state.documentDetailError = "";
    draw();
    const current = () => state.authEpoch === epoch && state.selectedId === id && state.page === "detail" && version === detailRefreshVersion;
    try {
      const result = await apiRequest(`/api/document-requests/${encodeURIComponent(id)}`);
      if (!current()) return;
      const request = result.body?.request;
      if (!result.ok || !request || request.id !== id) throw new Error("Request detail unavailable");
      const detail = { ...request, paperDataLoaded: true };
      const index = state.requests.findIndex(item => item.id === id);
      if (index === -1) state.requests.unshift(detail);
      else state.requests[index] = detail;
    } catch {
      if (current()) state.documentDetailError = "documentRequestsUnavailable";
    } finally {
      if (current()) { state.documentDetailLoading = false; draw(); }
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
      const type = state.documentCatalog.find(item => item.id === typeId && item.active !== false);
      if (type?.templateKey && !validateRequestDetails(typeId)) return;
      const payload = type?.templateKey ? { typeId, details: paperFieldValues(type.requestFields, state.documentRequestDetails || {}) } : { typeId };
      const result = await apiRequest("/api/document-requests", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken,
          "Idempotency-Key": submissionKey([epoch, flow], payload) }, body: JSON.stringify(payload) });
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !result.body?.request) throw new Error("submission failed");
      state.documentRequestPage = updateRequestPageSummary(state.documentRequestPage,
        state.requests.find(item => item.id === result.body.request.id), result.body.request);
      state.requests = [result.body.request, ...state.requests.filter(item => item.id !== result.body.request.id)];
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
      nameAr: form.elements.nameAr.value.trim(),
      templateLanguage: form.elements.templateLanguage?.value || state.lang,
      templateTitle: form.elements.templateTitle?.value.trim() || "",
      templateBody: form.elements.templateBody?.value || ""
    };
    state.catalogDraft = draft;
    if (!["attestation", "certificat", "autre"].includes(draft.kind) ||
        !draft.nameFr || !draft.nameEn || !draft.nameAr || templateInputErrors({
          language: draft.templateLanguage, title: draft.templateTitle, body: draft.templateBody }).length) {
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
        body: JSON.stringify({ kind: draft.kind, names: { fr: draft.nameFr, en: draft.nameEn, ar: draft.nameAr },
          template: { language: draft.templateLanguage, title: draft.templateTitle, body: draft.templateBody } })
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
        state.documentSubmitBusy || !hasPermission(state, status === "issued" ? "documents.issue" : "requests.process")) return;
    if (status === "issued" && (request.templateKey || request.customTemplate) && request.paperDataLoaded !== true) {
      state.documentSubmitError = "documentRequestsUnavailable";
      draw(); return;
    }
    if (status === "issued" && (request.templateKey || request.customTemplate)) {
      if (request.templateReviewRequired && !state.paperReviewConfirmed) {
        state.documentSubmitError = "paperReviewConfirmationRequired";
        draw(); return;
      }
      if (!validatePaperValues(state.paperIssueDraft || {}, request.issueFields || [])) {
        state.documentSubmitError = "paperFieldInvalid";
        draw(); return;
      }
    }
    const action = { in_progress: "take", approved: "approve", rejected: "reject", issued: "issue" }[status];
    const epoch = state.authEpoch;
    const id = request.id;
    const confirmAction = state.confirmAction;
    state.documentSubmitBusy = true;
    state.documentSubmitError = "";
    draw();
    let result;
    try {
      result = await apiRequest(`/api/document-requests/${id}/${action}`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify(status === "issued" && (request.templateKey || request.customTemplate) ? {
          paperData: state.paperIssueDraft || {}, ...(request.templateReviewRequired ? { templateReviewConfirmed: true } : {})
        } : reason ? { reason } : {}) });
    } catch { /* handled by the shared failure branch below */ }
    if (state.authEpoch !== epoch) return;
    if (!result?.ok || !result.body?.request) {
      if (state.selectedId === id && state.page === "detail") state.documentSubmitError = "documentRequestsUnavailable";
      flash("loginUnavailable");
    } else {
      const index = state.requests.findIndex(item => item.id === id);
      state.documentRequestPage = updateRequestPageSummary(state.documentRequestPage, state.requests[index], result.body.request);
      if (index !== -1) state.requests[index] = { ...result.body.request, paperDataLoaded: true };
      if (state.selectedId === id && state.page === "detail" && state.confirmAction === confirmAction) {
        state.confirmAction = null;
        state.paperIssueDraft = {};
        state.paperReviewConfirmed = false;
        state.rejectReason = "";
        state.formError = false;
      }
      flash(status);
    }
    if (state.authEpoch === epoch) { state.documentSubmitBusy = false; draw(); }
  }

  async function downloadDemo(id) {
    const request = state.requests.find(r => r.id === id);
    if (!state.signedIn || !request || request.status !== "issued" ||
        (state.role === "employee" && (!hasPermission(state, "documents.view_own") || request.employee !== "self")) ||
        (state.role === "hr" && !hasPermission(state, "documents.issue")) ||
        !["employee", "hr"].includes(state.role)) return;
    const epoch = state.authEpoch;
    let response;
    try { response = await fetch(`/api/document-requests/${id}/download`, { credentials: "same-origin", cache: "no-store" }); }
    catch { if (state.authEpoch === epoch) flash("loginUnavailable"); return; }
    if (state.authEpoch !== epoch) return;
    if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) { flash("loginUnavailable"); return; }
    let blob;
    try { blob = await response.blob(); }
    catch { if (state.authEpoch === epoch) flash("loginUnavailable"); return; }
    if (state.authEpoch !== epoch) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${requestRef(request.id)}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash("demoDownload");
  }

  return { transition, downloadDemo, refreshSelected, submitRequest, updateRequestDetail, validateRequestDetails, loadRequests, loadCatalog, prepareCatalogType, prepareCatalogRetirement,
    cancelCatalogConfirmation, confirmCatalogAction };
}
