import { people, requestRef, allowedTransitions, actionForStatus } from "../../demo/data.js";
import { hasPermission } from "../../app/access.js";
import { apiRequest } from "../../api/request.js";
import { documentTypeLabel } from "../../ui/components.js";

export function createDocumentController({ state, flash, draw }) {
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

  function transition(status, reason = "") {
    const request = state.requests.find(r => r.id === state.selectedId);
    if (!state.signedIn || !request || state.role !== "hr" || !allowedTransitions[request.status].includes(status) ||
        !hasPermission(state, status === "issued" ? "documents.issue" : "requests.process")) return;
    request.status = status;
    if (status === "in_progress") request.handler = "Agent RH (démo)";
    if (status === "issued") request.issuedAt = new Date().toISOString();
    request.history.push({
      action: actionForStatus[status], date: new Date().toISOString(),
      actor: "Agent RH (démo)", ...(reason ? { reason } : {})
    });
    state.confirmAction = null;
    state.rejectReason = "";
    state.formError = false;
    flash(status);
  }

  function downloadDemo(id) {
    const request = state.requests.find(r => r.id === id);
    if (!state.signedIn || !request || request.status !== "issued" ||
        (state.role === "employee" && (!hasPermission(state, "documents.view_own") || request.employee !== "self")) ||
        (state.role === "hr" && !hasPermission(state, "documents.issue")) ||
        !["employee", "hr"].includes(state.role)) return;
    const body = [
      "DOCUMENT DE DÉMONSTRATION — SANS VALEUR OFFICIELLE",
      "Ministère des Hydrocarbures et des Mines",
      "Portail des ressources humaines",
      "",
      `Référence : ${requestRef(request.id)}`,
      `Employé : ${request.employee === "self" ? state.user?.displayName || people.self.name : people[request.employee].name}`,
      `Type : ${documentTypeLabel({ ...state, lang: "fr" }, request.type)}`,
      "",
      "Ce fichier illustre le parcours de téléchargement. Il ne constitue pas une attestation officielle."
    ].join("\n");
    const url = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${requestRef(request.id)}-DEMO.txt`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash("demoDownload");
  }

  return { transition, downloadDemo, loadCatalog, prepareCatalogType, prepareCatalogRetirement,
    cancelCatalogConfirmation, confirmCatalogAction };
}
