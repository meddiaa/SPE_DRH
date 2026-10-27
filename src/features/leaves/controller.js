import { apiRequest } from "../../api/request.js";
import { hasPermission } from "../../app/access.js";
import { leaveDurationPolicy, normalizeLeaveReason, leaveNameErrors, validLeaveReason } from "../../shared/leave-rules.js";

const emptyDraft = () => ({ nameFr: "", nameEn: "", nameAr: "", defaultDays: "", requiresBalance: true });
const errorFieldNames = new Set(["names.fr", "names.en", "names.ar", "maxDays", "defaultDays", "reason", "requiresBalance"]);

export function createLeaveController({ state, draw, flash }) {
  const canManage = () => state.signedIn && state.role === "admin" && hasPermission(state, "leave_types.manage");

  async function loadTypes() {
    if (!canManage() || state.leaveLoading) return;
    const epoch = state.authEpoch;
    state.leaveLoading = true;
    state.leaveError = "";
    state.leaveErrorFields = [];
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
    const prior = state.leaveDraft || emptyDraft();
    const editTypeId = prior.editTypeId || null;
    const type = editTypeId && state.leaveTypes.find(item => item.id === editTypeId && item.active);
    if (editTypeId && !type) return;
    const names = {
      fr: form.elements.nameFr.value.trim(),
      en: form.elements.nameEn.value.trim(),
      ar: form.elements.nameAr.value.trim()
    };
    const defaultDays = form.elements.defaultDays.value.trim();
    const requiresBalance = form.elements.requiresBalance?.checked ?? true;
    const policy = leaveDurationPolicy(type);
    const days = policy.fixedDays ?? Number(defaultDays);
    const reason = editTypeId ? normalizeLeaveReason(form.elements.reason?.value ?? prior.reason ?? "") : "";
    state.leaveDraft = { ...prior, nameFr: names.fr, nameEn: names.en, nameAr: names.ar, defaultDays,
      requiresBalance, reason };

    const fields = [];
    fields.push(...leaveNameErrors(names));
    if (!Number.isSafeInteger(days) || days < 1 || days > 3650) fields.push(editTypeId ? "maxDays" : "defaultDays");
    if (editTypeId && policy.fixedDays !== null && days !== policy.fixedDays) fields.push("maxDays");
    if (editTypeId && !validLeaveReason(reason, 5, 500)) fields.push("reason");
    if (editTypeId && (!Number.isSafeInteger(prior.expectedVersion) || prior.expectedVersion < 0)) fields.push("rulesVersion");

    state.leaveErrorFields = fields;
    if (fields.length) {
      state.leaveError = fields.includes("rulesVersion") ? "leaveVersionUnavailable" :
        fields.includes("reason") ? "leaveEditReasonInvalid" :
        fields.includes("maxDays") ? (policy.fixedDays !== null ? "leaveFixedDuration" : "leaveRequired") : "leaveRequired";
      draw();
      return;
    }
    state.leaveError = "";
    state.leaveConfirmAction = editTypeId ? "edit" : "create";
    state.leaveConfirmTypeId = editTypeId;
    draw();
  }

  function prepareEditing(id) {
    if (!canManage() || state.page !== "leaveTypes" || state.leaveBusy || state.leaveFormOpen || state.leaveConfirmAction) return;
    const type = state.leaveTypes.find(item => item.id === id && item.active);
    if (!type) return;
    const policy = leaveDurationPolicy(type);
    const defaultDays = policy.maxDays === null ? "" : String(policy.maxDays);
    state.leaveDraft = {
      ...emptyDraft(), nameFr: type.names?.fr || "", nameEn: type.names?.en || "", nameAr: type.names?.ar || "",
      defaultDays, requiresBalance: !!type.requiresBalance, reason: "", editTypeId: type.id,
      expectedVersion: Number.isSafeInteger(type.rulesVersion) ? type.rulesVersion : null,
      fixedDays: policy.fixedDays,
      baseline: { names: { fr: type.names?.fr || "", en: type.names?.en || "", ar: type.names?.ar || "" },
        defaultDays, requiresBalance: !!type.requiresBalance }
    };
    state.leaveFormOpen = true;
    state.leaveError = "";
    state.leaveErrorFields = [];
    draw();
  }

  function prepareRetirement(id) {
    if (!canManage() || state.page !== "leaveTypes" || state.leaveBusy || state.leaveFormOpen) return;
    if (!state.leaveTypes.some(type => type.id === id && type.active)) return;
    state.leaveError = "";
    state.leaveErrorFields = [];
    state.leaveConfirmAction = "retire";
    state.leaveConfirmTypeId = id;
    draw();
  }

  function cancelForm() {
    if (state.leaveBusy) return;
    state.leaveFormOpen = false;
    state.leaveDraft = emptyDraft();
    state.leaveError = "";
    state.leaveErrorFields = [];
    draw();
  }

  function cancelConfirmation() {
    if (state.leaveBusy) return;
    state.leaveConfirmAction = null;
    state.leaveConfirmTypeId = null;
    state.leaveError = "";
    state.leaveErrorFields = [];
    draw();
  }

  async function confirmAction() {
    if (!canManage() || state.leaveBusy || !["create", "edit", "retire"].includes(state.leaveConfirmAction)) return;
    const action = state.leaveConfirmAction;
    const draft = { ...state.leaveDraft };
    const targetId = state.leaveConfirmTypeId;
    const target = state.leaveTypes.find(type => type.id === targetId && type.active);
    if ((action === "retire" || action === "edit") && !target) return;
    const names = { fr: draft.nameFr, en: draft.nameEn, ar: draft.nameAr };
    const policy = leaveDurationPolicy(target);
    const maxDays = policy.fixedDays ?? Number(draft.defaultDays);
    const epoch = state.authEpoch;
    state.leaveBusy = true;
    state.leaveError = "";
    state.leaveErrorFields = [];
    draw();
    try {
      const path = action === "create" ? "/api/admin/leave-types" :
        `/api/admin/leave-types/${encodeURIComponent(targetId)}`;
      const options = action === "create" ? {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({ names, defaultDays: maxDays, requiresBalance: draft.requiresBalance })
      } : action === "edit" ? {
        method: "PUT", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({ names, maxDays, requiresBalance: draft.requiresBalance,
          expectedVersion: draft.expectedVersion, reason: normalizeLeaveReason(draft.reason) })
      } : { method: "DELETE", headers: { "X-CSRF-Token": state.csrfToken } };
      const result = await apiRequest(path, options);
      if (state.authEpoch !== epoch) return;
      if (!result.ok || !result.body?.type) {
        const code = result.body?.code || result.body?.error;
        state.leaveError = code === "LEAVE_VERSION_CONFLICT" ? "leaveVersionConflict" :
          code === "LEAVE_DUPLICATE_NAME" || (action === "create" && result.status === 409) ? "leaveDuplicate" :
          code === "LEAVE_FIXED_DURATION" ? "leaveFixedDuration" :
          code === "LEAVE_TYPE_UNAVAILABLE" ? "leaveTypeUnavailable" :
          result.status === 400 && (result.body?.fields || []).includes("reason") ? "leaveEditReasonInvalid" :
          action === "create" && result.status === 400 ? "leaveInvalid" :
          action === "edit" && result.status === 400 ? "leaveInvalid" : "leaveUnavailable";
        state.leaveErrorFields = Array.isArray(result.body?.fields) ? result.body.fields.filter(field => errorFieldNames.has(field)) : [];
        state.leaveConfirmAction = null;
        state.leaveConfirmTypeId = null;
        return;
      }
      if (action === "create") {
        state.leaveTypes.push(result.body.type);
        state.leaveDraft = emptyDraft();
        state.leaveFormOpen = false;
        state.leaveSearch = "";
        state.leaveStatusFilter = "active";
      } else {
        const index = state.leaveTypes.findIndex(type => type.id === targetId);
        if (index !== -1) state.leaveTypes[index] = result.body.type;
        if (action === "edit") {
          state.leaveDraft = emptyDraft();
          state.leaveFormOpen = false;
          state.leaveSearch = "";
          state.leaveStatusFilter = "all";
          state.leaveRevealTypeId = targetId;
        }
      }
      state.leaveConfirmAction = null;
      state.leaveConfirmTypeId = null;
      state.leaveErrorFields = [];
      flash(action === "create" ? "leaveCreated" : action === "edit" ? "leaveUpdated" : "leaveRetired");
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

  return { loadTypes, prepareType, prepareEditing, prepareRetirement, cancelForm, cancelConfirmation, confirmAction };
}
