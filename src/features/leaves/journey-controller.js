import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";

export function createLeaveJourneyController({ state, draw }) {
  const canRead = () => state.signedIn && ["employee", "hr"].includes(state.role) &&
    hasPermission(state, state.role === "employee" ? "requests.view_own" : "requests.view");
  const current = epoch => state.authEpoch === epoch && canRead();

  async function loadRequests() {
    if (!canRead() || state.leaveRequestsLoading) return;
    const epoch = state.authEpoch;
    state.leaveRequestsLoading = true;
    state.leaveRequestsError = "";
    draw();
    try {
      const result = await apiRequest("/api/leave-requests");
      if (!current(epoch)) return;
      if (!result.ok || !Array.isArray(result.body?.requests)) throw new Error("Leave requests unavailable");
      state.employeeLeaveRequests = result.body.requests;
      if (state.role === "employee") {
        const balances = await apiRequest("/api/leave-balances");
        if (!current(epoch)) return;
        if (balances.ok && Array.isArray(balances.body?.balances)) state.leaveBalances = balances.body.balances;
      }
    } catch {
      if (current(epoch)) state.leaveRequestsError = "leaveRequestUnavailable";
    } finally {
      if (current(epoch)) { state.leaveRequestsLoading = false; draw(); }
    }
  }

  async function refreshSelected() {
    if (!canRead() || !state.selectedLeaveId) return;
    const epoch = state.authEpoch;
    try {
      const result = await apiRequest(`/api/leave-requests/${state.selectedLeaveId}`);
      if (!current(epoch)) return;
      if (!result.ok || !result.body?.request) throw new Error("Leave request unavailable");
      const index = state.employeeLeaveRequests.findIndex(item => item.id === state.selectedLeaveId);
      if (index === -1) state.employeeLeaveRequests.unshift(result.body.request);
      else state.employeeLeaveRequests[index] = result.body.request;
      draw();
    } catch { if (current(epoch)) { state.leaveRequestsError = "leaveRequestUnavailable"; draw(); } }
  }

  function openDialog(action) {
    if (!canRead() || state.role !== "hr" || state.page !== "leaveDetail" || state.leaveDecisionBusy) return;
    const request = state.employeeLeaveRequests.find(item => item.id === state.selectedLeaveId);
    if (!request || (action !== "allocate" && request.status !== "submitted")) return;
    if (!["approve", "reject", "allocate", "override"].includes(action)) return;
    state.leaveDecision = action;
    state.leaveDecisionReason = "";
    state.leaveRequestsError = "";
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
      if (index !== -1) state.employeeLeaveRequests[index] = result.body.request;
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

  return { loadRequests, refreshSelected, openDialog, closeDialog, decide, allocate };
}
