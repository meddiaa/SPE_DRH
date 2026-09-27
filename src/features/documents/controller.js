import { t } from "../../shared/i18n.js";
import { people, requestRef, allowedTransitions, actionForStatus } from "../../demo/data.js";

export function createDocumentController({ state, flash }) {
  function transition(status, reason = "") {
    const request = state.requests.find(r => r.id === state.selectedId);
    if (!state.signedIn || !request || state.role !== "hr" || !allowedTransitions[request.status].includes(status)) return;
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
    if (!state.signedIn || !request || request.status !== "issued" || (state.role === "employee" && request.employee !== "self")) return;
    const body = [
      "DOCUMENT DE DÉMONSTRATION — SANS VALEUR OFFICIELLE",
      "Ministère des Hydrocarbures et des Mines",
      "Portail des ressources humaines",
      "",
      `Référence : ${requestRef(request.id)}`,
      `Employé : ${request.employee === "self" ? state.user?.displayName || people.self.name : people[request.employee].name}`,
      `Type : ${t("fr", request.type)}`,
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

  return { transition, downloadDemo };
}
