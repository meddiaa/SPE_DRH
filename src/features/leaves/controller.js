import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";

export function createLeaveController({ state, draw, flash }) {
  const canManage = () => state.signedIn && state.role === "admin" && hasPermission(state, "leave_types.manage");

  async function loadTypes() {
    if (!canManage() || state.leaveLoading) return;
    const epoch = state.authEpoch;
    state.leaveLoading = true;
    state.leaveError = "";
    draw();
    try {
      const result = await apiRequest("/api/leave-types");
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !Array.isArray(result.body?.types)) throw new Error("leave types unavailable");
      state.leaveTypes = result.body.types;
    } catch {
      if (state.authEpoch === epoch) state.leaveError = "leaveUnavailable";
    } finally {
      if (state.authEpoch === epoch) { state.leaveLoading = false; draw(); }
    }
  }

  function prepareType(form) {
    if (!canManage() || state.page !== "leaveTypes" || !state.leaveFormOpen || state.leaveBusy || state.leaveConfirmAction) return;
    const draft = {
      nameFr: form.elements.nameFr.value.trim(),
      nameEn: form.elements.nameEn.value.trim(),
      nameAr: form.elements.nameAr.value.trim(),
      defaultDays: form.elements.defaultDays.value.trim(),
      requiresBalance: form.elements.requiresBalance?.checked ?? true
    };
    state.leaveDraft = draft;
    const days = Number(draft.defaultDays);
    if (!draft.nameFr || !draft.nameEn || !draft.nameAr ||
        !Number.isInteger(days) || days < 1 || days > 3650) {
      state.leaveError = "leaveRequired";
      draw();
      return;
    }
    state.leaveError = "";
    state.leaveConfirmAction = "create";
    state.leaveConfirmTypeId = null;
    draw();
  }

  function prepareRetirement(id) {
    if (!canManage() || state.page !== "leaveTypes" || state.leaveBusy || state.leaveFormOpen) return;
    if (!state.leaveTypes.some(type => type.id === id && type.active)) return;
    state.leaveError = "";
    state.leaveConfirmAction = "retire";
    state.leaveConfirmTypeId = id;
    draw();
  }

  function cancelConfirmation() {
    if (state.leaveBusy) return;
    state.leaveConfirmAction = null;
    state.leaveConfirmTypeId = null;
    draw();
  }

  async function confirmAction() {
    if (!canManage() || state.leaveBusy || !["create", "retire"].includes(state.leaveConfirmAction)) return;
    const action = state.leaveConfirmAction;
    const draft = { ...state.leaveDraft };
    const retireId = state.leaveConfirmTypeId;
    if (action === "retire" && !state.leaveTypes.some(type => type.id === retireId && type.active)) return;
    const epoch = state.authEpoch;
    state.leaveBusy = true;
    state.leaveError = "";
    draw();
    try {
      const result = await apiRequest(action === "create" ? "/api/admin/leave-types" :
        `/api/admin/leave-types/${encodeURIComponent(retireId)}`, action === "create" ? {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({ names: { fr: draft.nameFr, en: draft.nameEn, ar: draft.nameAr },
          defaultDays: Number(draft.defaultDays), requiresBalance: draft.requiresBalance })
      } : { method: "DELETE", headers: { "X-CSRF-Token": state.csrfToken } });
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !result.body?.type) {
        state.leaveError = action === "create" && result.status === 409 ? "leaveDuplicate" :
          result.status === 400 ? "leaveInvalid" : "leaveUnavailable";
        state.leaveConfirmAction = null;
        state.leaveConfirmTypeId = null;
        return;
      }
      if (action === "create") {
        state.leaveTypes.push(result.body.type);
        state.leaveDraft = { nameFr: "", nameEn: "", nameAr: "", defaultDays: "", requiresBalance: true };
        state.leaveFormOpen = false;
      } else {
        const index = state.leaveTypes.findIndex(type => type.id === retireId);
        if (index !== -1) state.leaveTypes[index] = result.body.type;
      }
      state.leaveConfirmAction = null;
      state.leaveConfirmTypeId = null;
      flash(action === "create" ? "leaveCreated" : "leaveRetired");
    } catch {
      if (state.authEpoch === epoch) {
        state.leaveError = "leaveUnavailable";
        state.leaveConfirmAction = null;
        state.leaveConfirmTypeId = null;
      }
    } finally {
      if (state.authEpoch === epoch) { state.leaveBusy = false; draw(); }
    }
  }

  return { loadTypes, prepareType, prepareRetirement, cancelConfirmation, confirmAction };
}
