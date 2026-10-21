import { createSubmissionKey } from "../../api/submission-key.js";
import { requestRef, allowedTransitions } from "../../demo/data.js";
import { hasPermission } from "../../app/access.js";
import { templateInputErrors } from "../../shared/admin-management.js";
import { apiRequest, requestListPath, requestPageMetadata, updateRequestPageSummary } from "../../api/request.js";
import { paperFieldValues, updatePaperDetail, validatePaperDetails } from "./paper-fields.js";
import { validatePaperValues } from "../../shared/ministry-papers.js";
import { isPaperJobActive, paperJobKey, pollPaperJob, safePaperJob } from "./paper-jobs.js";

export function createDocumentController({ state, flash, draw, pollDelay }) {
  let detailRefreshVersion = 0;
  let listVersion = 0;
  const catalogLoads = new Map();
  const paperJobPolls = new Map();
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

  function savePaperJob(job, epoch, redraw = true) {
    if (state.authEpoch !== epoch) return null;
    const safeJob = safePaperJob(job, "document", job?.requestId);
    if (!safeJob) return null;
    const key = paperJobKey("document", safeJob.requestId);
    const previous = state.paperJobs?.[key];
    state.paperJobs = { ...(state.paperJobs || {}), [key]: { ...safeJob,
      ...(job.pollError ? { pollError: true } : {}), ...(job.pollingTimedOut ? { pollingTimedOut: true } : {}),
      ...(job.detailUnavailable ? { detailUnavailable: true } : {}) } };
    const updated = state.paperJobs[key];
    if (redraw && state.page === "detail" && state.selectedId === safeJob.requestId &&
        (previous?.status !== updated.status || previous?.pollError !== updated.pollError ||
          previous?.pollingTimedOut !== updated.pollingTimedOut)) draw();
    return updated;
  }

  function syncPaperJob(request, epoch) {
    const safeJob = safePaperJob(request?.generationJob, "document", request?.id);
    const previous = state.paperJobs?.[paperJobKey("document", request?.id)];
    return safeJob ? savePaperJob({ ...safeJob, ...(previous?.id === safeJob.id && previous.detailUnavailable ? { detailUnavailable: true } : {}) }, epoch, false) : previous || null;
  }

  function cancelPaperJobPolling(exceptRequestId = null) {
    for (const [key, tracker] of paperJobPolls) {
      if (exceptRequestId !== null && tracker.requestId === exceptRequestId) continue;
      tracker.controller.abort();
      paperJobPolls.delete(key);
    }
  }

  function paperJobIsCurrent(job, epoch) {
    return state.authEpoch === epoch && state.signedIn && state.role === "hr" &&
      hasPermission(state, "documents.issue") && state.page === "detail" && state.selectedId === job.requestId;
  }

  async function startPaperJobPolling(job, epoch) {
    const key = paperJobKey("document", job.requestId);
    const existing = paperJobPolls.get(key);
    if (existing) return existing.promise;
    const controller = new AbortController();
    const tracker = { controller, requestId: job.requestId, promise: null };
    tracker.promise = pollPaperJob(job, { signal: controller.signal,
      isCurrent: () => paperJobIsCurrent(job, epoch), delay: pollDelay,
      onUpdate: updated => savePaperJob(updated, epoch),
      request: (path, options) => apiRequest(path, options) }).then(async finalJob => {
      if (!finalJob || state.authEpoch !== epoch) return;
      savePaperJob(finalJob, epoch);
      if (finalJob.pollingTimedOut) return;
      if (finalJob.status === "failed") {
        if (paperJobIsCurrent(finalJob, epoch) && state.confirmAction === "issue") {
          state.documentSubmitError = "";
          draw();
        }
        return;
      }
      if (finalJob.status !== "succeeded" || !paperJobIsCurrent(finalJob, epoch)) return;
      await refreshSelected();
      if (state.authEpoch !== epoch || state.selectedId !== finalJob.requestId || state.page !== "detail") return;
      const request = state.requests.find(item => item.id === finalJob.requestId);
      if (request?.status === "issued") {
        if (state.confirmAction === "issue") {
          state.confirmAction = null;
          state.paperIssueDraft = {};
          state.paperIssueDraftKey = null;
          state.paperReviewConfirmed = false;
          state.documentSubmitError = "";
        }
        draw();
      } else {
        const currentJob = state.paperJobs?.[paperJobKey("document", finalJob.requestId)];
        if (currentJob) savePaperJob({ ...currentJob, detailUnavailable: true }, epoch, false);
        draw();
      }
    }).finally(() => {
      if (paperJobPolls.get(key) === tracker) paperJobPolls.delete(key);
    });
    paperJobPolls.set(key, tracker);
    return tracker.promise;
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
      for (const request of state.requests) syncPaperJob(request, epoch);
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
    cancelPaperJobPolling(id);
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
      state.documentRequestPage = updateRequestPageSummary(state.documentRequestPage, state.requests[index], detail);
      if (index === -1) state.requests.unshift(detail);
      else state.requests[index] = detail;
      let job = syncPaperJob(detail, epoch);
      if (detail.status === "issued" && job && job.status !== "succeeded") {
        job = savePaperJob({ ...job, status: "succeeded" }, epoch, false);
      } else if (detail.status === "issued" && job?.detailUnavailable) {
        job = savePaperJob({ ...job, detailUnavailable: false }, epoch, false);
      }
      if (isPaperJobActive(job) || (job?.status === "succeeded" && detail.status !== "issued")) void startPaperJobPolling(job, epoch);
      if (detail.status === "issued" && state.paperIssueDraftKey === paperJobKey("document", id)) {
        if (state.confirmAction === "issue") state.confirmAction = null;
        state.paperIssueDraft = {};
        state.paperIssueDraftKey = null;
        state.paperReviewConfirmed = false;
        state.documentSubmitError = "";
      }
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
    if (!state.signedIn) return;
    const epoch = state.authEpoch;
    const pending = catalogLoads.get(epoch);
    if (pending) {
      pending.refreshRequested = true;
      return pending.promise;
    }
    const load = { refreshRequested: false, promise: null };
    catalogLoads.set(epoch, load);
    state.catalogLoading = true;
    state.catalogError = "";
    draw();
    load.promise = (async () => {
      try {
        do {
          load.refreshRequested = false;
          let result;
          try { result = await apiRequest("/api/document-types"); }
          catch { result = null; }
          if (state.authEpoch !== epoch) return;
          if (load.refreshRequested) continue;
          if (!result?.ok || !Array.isArray(result.body?.types)) {
            state.catalogError = "catalogUnavailable";
            return;
          }
          state.documentCatalog = result.body.types;
        } while (load.refreshRequested && state.authEpoch === epoch);
      } finally {
        if (state.authEpoch === epoch) { state.catalogLoading = false; draw(); }
        if (catalogLoads.get(epoch) === load) catalogLoads.delete(epoch);
      }
    })();
    return load.promise;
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
    state.catalogDuplicateTypeId = null;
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

  function revealCatalogType(type, statusFilter = "active") {
    state.documentCatalog = [type, ...state.documentCatalog.filter(item => item.id !== type.id)];
    state.catalogSearch = "";
    state.catalogKindFilter = "all";
    state.catalogStatusFilter = statusFilter;
    state.catalogSelectedTypeId = type.id;
    state.catalogRevealTypeId = type.id;
  }

  function showExistingCatalogType() {
    if (!state.signedIn || state.role !== "admin" || state.page !== "documentCatalog" ||
        !hasPermission(state, "catalog.manage") || state.catalogBusy || state.catalogConfirmAction ||
        !state.catalogFormOpen || state.catalogError !== "catalogDuplicate") return;
    const type = state.documentCatalog.find(item => item.id === state.catalogDuplicateTypeId);
    if (!type) return;
    revealCatalogType(type, "all");
    state.catalogFormOpen = false;
    state.catalogError = "";
    state.catalogDuplicateTypeId = null;
    // Keep the unsaved draft in memory; viewing the existing entry never edits its template.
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
        const existing = result.status === 409 && result.body?.existingType;
        if (action === "create" && existing?.id && existing.names && ["attestation", "certificat", "autre"].includes(existing.kind)) {
          const pendingCatalogLoad = catalogLoads.get(epoch);
          if (pendingCatalogLoad) pendingCatalogLoad.refreshRequested = true;
          const index = state.documentCatalog.findIndex(type => type.id === existing.id);
          if (index === -1) state.documentCatalog.unshift(existing);
          else state.documentCatalog[index] = existing;
          state.catalogDuplicateTypeId = existing.id;
        }
        state.catalogConfirmAction = null;
        state.catalogConfirmTypeId = null;
        return;
      }
      const pendingCatalogLoad = catalogLoads.get(epoch);
      if (pendingCatalogLoad) pendingCatalogLoad.refreshRequested = true;
      if (action === "create") {
        revealCatalogType(result.body.type);
        state.catalogDuplicateTypeId = null;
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
    if (status === "issued" && isPaperJobActive(state.paperJobs?.[paperJobKey("document", request.id)])) return;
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
    if (status === "issued") state.paperIssueDraftKey = paperJobKey("document", id);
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
    if (status === "issued" && result?.status === 202) {
      const job = safePaperJob(result.body?.job, "document", id);
      if (result.ok && job) {
        savePaperJob(job, epoch);
        state.documentSubmitBusy = false;
        state.documentSubmitError = "";
        draw();
        await startPaperJobPolling(job, epoch);
        return;
      }
    }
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
        state.paperIssueDraftKey = null;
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
    cancelCatalogConfirmation, confirmCatalogAction, showExistingCatalogType, cancelPaperJobPolling };
}
