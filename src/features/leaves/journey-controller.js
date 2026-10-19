import { apiRequest, requestListPath, requestPageMetadata, updateRequestPageSummary } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { validatePaperValues } from "../../shared/ministry-papers.js";

export function createLeaveJourneyController({ state, draw }) {
  let detailRefreshVersion = 0;
  let listVersion = 0;
  const canRead = () => state.signedIn && ["employee", "hr"].includes(state.role) &&
    hasPermission(state, state.role === "employee" ? "requests.view_own" : "requests.view");
  const current = epoch => state.authEpoch === epoch && canRead();

  async function loadRequests(page = 1) {
    if (!canRead()) return;
    const epoch = state.authEpoch;
    const version = ++listVersion, context = state.page;
    const listContext = context === "leave" || context === "myLeaves";
    const path = requestListPath("leave", { page, q: listContext ? state.leaveRequestSearch : "",
      status: listContext ? state.leaveRequestStatus : "", issued: context === "myDocuments" });
    state.leaveRequestsLoading = true;
    state.leaveRequestsError = "";
    draw();
    try {
      const result = await apiRequest(path);
      if (!current(epoch) || version !== listVersion || context !== state.page) return;
      if (!result.ok || !Array.isArray(result.body?.requests)) throw new Error("Leave requests unavailable");
      state.employeeLeaveRequests = result.body.requests;
      state.leaveRequestPage = requestPageMetadata(result.body);
      if (state.role === "employee") {
        const balances = await apiRequest("/api/leave-balances");
        if (!current(epoch)) return;
        if (balances.ok && Array.isArray(balances.body?.balances)) state.leaveBalances = balances.body.balances;
      }
    } catch {
      if (current(epoch) && version === listVersion) state.leaveRequestsError = "leaveRequestUnavailable";
    } finally {
      if (current(epoch) && version === listVersion) { state.leaveRequestsLoading = false; draw(); }
    }
  }

  async function refreshSelected() {
    const id = state.selectedLeaveId;
    if (!canRead() || state.page !== "leaveDetail" || !id) return;
    const epoch = state.authEpoch;
    const version = ++detailRefreshVersion;
    state.leaveDetailLoading = true;
    state.leaveRequestsError = "";
    draw();
    const selected = () => current(epoch) && state.selectedLeaveId === id && state.page === "leaveDetail" && version === detailRefreshVersion;
    try {
      const result = await apiRequest(`/api/leave-requests/${encodeURIComponent(id)}`);
      if (!selected()) return;
      const request = result.body?.request;
      if (!result.ok || !request || request.id !== id) throw new Error("Leave request unavailable");
      const detail = { ...request, paperDataLoaded: true };
      const index = state.employeeLeaveRequests.findIndex(item => item.id === id);
      if (index === -1) state.employeeLeaveRequests.unshift(detail);
      else state.employeeLeaveRequests[index] = detail;
    } catch { if (selected()) state.leaveRequestsError = "leaveRequestUnavailable"; }
    finally { if (selected()) { state.leaveDetailLoading = false; draw(); } }
  }

  function openDialog(action) {
    if (!canRead() || state.role !== "hr" || state.page !== "leaveDetail" || state.leaveDecisionBusy) return;
    const request = state.employeeLeaveRequests.find(item => item.id === state.selectedLeaveId);
    if (!request || (action !== "allocate" && action !== "issue" && request.status !== "submitted") ||
        (action === "issue" && (request.status !== "approved" || request.documentAvailable || !request.templateKey ||
          request.paperDataLoaded !== true || !hasPermission(state, "documents.issue")))) return;
    if (!["approve", "reject", "allocate", "override", "issue"].includes(action)) return;
    state.leaveDecision = action;
    state.leaveDecisionReason = "";
    state.leaveRequestsError = "";
    if (action === "issue") {
      state.paperIssueDraft = { ...(request.paperData || {}) };
      state.paperReviewConfirmed = false;
    }
    if (action === "allocate") {
      state.leaveAllocationYear = String(request.charges[0]?.year || "");
      state.leaveAllocationDays = "";
      state.leaveAllocationReason = "";
    }
    draw();
  }

  function closeDialog() {
    if (state.leaveDecisionBusy) return;
    state.leaveDecision = null;
    state.leaveDecisionReason = "";
    state.leaveRequestsError = "";
    state.paperIssueDraft = {};
    state.paperReviewConfirmed = false;
    draw();
  }

  async function decide() {
    if (!canRead() || state.role !== "hr" || state.page !== "leaveDetail" || state.leaveDecisionBusy ||
        !["approve", "reject", "override"].includes(state.leaveDecision)) return;
    const id = state.selectedLeaveId;
    const action = state.leaveDecision === "reject" ? "reject" : "approve";
    const reason = state.leaveDecisionReason.trim();
    if ((action === "reject" || state.leaveDecision === "override") && reason.length < 5) {
      state.leaveRequestsError = "reasonRequired";
      draw();
      return;
    }
    const epoch = state.authEpoch;
    const body = action === "reject" ? { reason } : state.leaveDecision === "override" ?
      { overrideBalance: true, reason } : {};
    state.leaveDecisionBusy = true;
    state.leaveRequestsError = "";
    draw();
    try {
      const result = await apiRequest(`/api/leave-requests/${id}/${action}`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken }, body: JSON.stringify(body) });
      if (!current(epoch)) return;
      if (result.status === 409 && Array.isArray(result.body?.shortages) && action === "approve") {
        state.leaveDecision = "override";
        state.leaveRequestsError = "leaveBalanceInsufficient";
        return;
      }
      if (!result.ok || !result.body?.request) throw new Error("Leave decision unavailable");
      const index = state.employeeLeaveRequests.findIndex(item => item.id === id);
      state.leaveRequestPage = updateRequestPageSummary(state.leaveRequestPage, state.employeeLeaveRequests[index], result.body.request, "leave");
      if (index !== -1) state.employeeLeaveRequests[index] = { ...result.body.request, paperDataLoaded: true };
      state.leaveDecision = null;
      state.leaveDecisionReason = "";
    } catch { if (current(epoch)) state.leaveRequestsError = "leaveRequestUnavailable"; }
    finally { if (current(epoch)) { state.leaveDecisionBusy = false; draw(); } }
  }

  async function allocate() {
    if (!canRead() || state.role !== "hr" || state.page !== "leaveDetail" ||
        state.leaveDecision !== "allocate" || state.leaveDecisionBusy || !hasPermission(state, "employees.manage")) return;
    const request = state.employeeLeaveRequests.find(item => item.id === state.selectedLeaveId);
    const year = Number(state.leaveAllocationYear);
    const allocatedDays = Number(state.leaveAllocationDays);
    if (!request || !request.charges.some(item => item.year === year) || !Number.isInteger(allocatedDays) ||
        allocatedDays < 0 || allocatedDays > 3650 || state.leaveAllocationReason.trim().length < 5) {
      state.leaveRequestsError = "leaveAllocationInvalid";
      draw(); return;
    }
    const epoch = state.authEpoch;
    state.leaveDecisionBusy = true;
    state.leaveRequestsError = "";
    draw();
    try {
      const result = await apiRequest("/api/hr/leave-balances", { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({ employeeNumber: request.employeeNumber, typeId: request.typeId,
          year, allocatedDays, reason: state.leaveAllocationReason.trim() }) });
      if (!current(epoch)) return;
      if (!result.ok) { state.leaveRequestsError = result.status === 409 ? "leaveAllocationBelowUsed" : "leaveRequestUnavailable"; return; }
      state.leaveDecision = null;
      await refreshSelected();
    } catch { if (current(epoch)) state.leaveRequestsError = "leaveRequestUnavailable"; }
    finally { if (current(epoch)) { state.leaveDecisionBusy = false; draw(); } }
  }

  async function issue() {
    if (!canRead() || state.role !== "hr" || state.page !== "leaveDetail" || state.leaveDecision !== "issue" ||
        state.leaveDecisionBusy) return;
    const request = state.employeeLeaveRequests.find(item => item.id === state.selectedLeaveId && item.status === "approved" &&
      !item.documentAvailable && item.templateKey && item.paperDataLoaded === true);
    if (!request || !hasPermission(state, "documents.issue")) return;
    if (request.templateKey) {
      if (request.templateReviewRequired && !state.paperReviewConfirmed) {
        state.leaveRequestsError = "paperReviewConfirmationRequired";
        draw(); return;
      }
      if (!validatePaperValues(state.paperIssueDraft || {}, request.issueFields || [])) {
        state.leaveRequestsError = "paperFieldInvalid";
        draw(); return;
      }
    }
    const epoch = state.authEpoch;
    state.leaveDecisionBusy = true;
    state.leaveRequestsError = "";
    draw();
    try {
      const result = await apiRequest(`/api/leave-requests/${request.id}/issue`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify(request.templateKey ? { paperData: state.paperIssueDraft || {},
          ...(request.templateReviewRequired ? { templateReviewConfirmed: true } : {}) } : {}) });
      if (!current(epoch)) return;
      if (!result.ok || !result.body?.request) throw new Error("Leave issuance unavailable");
      const index = state.employeeLeaveRequests.findIndex(item => item.id === request.id);
      state.leaveRequestPage = updateRequestPageSummary(state.leaveRequestPage, state.employeeLeaveRequests[index], result.body.request, "leave");
      if (index !== -1) state.employeeLeaveRequests[index] = result.body.request;
      state.leaveDecision = null;
      state.paperIssueDraft = {};
      state.paperReviewConfirmed = false;
    } catch { if (current(epoch)) state.leaveRequestsError = "leaveRequestUnavailable"; }
    finally { if (current(epoch)) { state.leaveDecisionBusy = false; draw(); } }
  }

  async function downloadLeavePaper(id) {
    const request = state.employeeLeaveRequests.find(item => item.id === id);
    const permitted = state.role === "employee" ? hasPermission(state, "documents.view_own") :
      state.role === "hr" && hasPermission(state, "documents.issue");
    if (!state.signedIn || !request || request.status !== "approved" || request.documentAvailable !== true || !permitted) return;
    const epoch = state.authEpoch;
    let response;
    try { response = await fetch(`/api/leave-requests/${encodeURIComponent(id)}/download`, { credentials: "same-origin", cache: "no-store" }); }
    catch { if (state.authEpoch === epoch) { state.leaveRequestsError = "leaveRequestUnavailable"; draw(); } return; }
    if (state.authEpoch !== epoch) return;
    if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
      state.leaveRequestsError = "leaveRequestUnavailable";
      draw();
      return;
    }
    let blob;
    try { blob = await response.blob(); }
    catch { if (state.authEpoch === epoch) { state.leaveRequestsError = "leaveRequestUnavailable"; draw(); } return; }
    const url = URL.createObjectURL(blob);
    if (state.authEpoch !== epoch) { URL.revokeObjectURL(url); return; }
    const link = document.createElement("a");
    link.href = url;
    link.download = `CONGE-${request.id}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return { loadRequests, refreshSelected, openDialog, closeDialog, decide, allocate, issue, downloadLeavePaper };
}
