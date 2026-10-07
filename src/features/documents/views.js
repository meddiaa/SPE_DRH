import { t } from "../../shared/i18n.js";
import { requestRef } from "../../demo/data.js";
import { h, documentTypeLabel, personFor, button, pageHeading, card, pill, format, detailGrid, statusGuidance } from "../../ui/components.js";
import { myRequests } from "../employee/views.js";
import { hasPermission } from "../../app/access.js";

export function requestDetail(s) {
  const r = s.requests.find(item => item.id === s.selectedId);
  if (!r || (s.role === "employee" && r.employee !== "self")) return myRequests(s);
  const person = personFor(s, r);
  const labels = [
    [t(s.lang, "reference"), requestRef(r.id)],
    [t(s.lang, "documentType"), h(documentTypeLabel(s, r.type))],
    [t(s.lang, "identity"), h(person.name)],
    [t(s.lang, "direction"), h(person.direction)],
    [t(s.lang, "submittedOn"), format(s, r.created)],
    [t(s.lang, "handler"), h(r.handler || t(s.lang, "unassigned"))]
  ];
  const backAction = s.role === "employee" ? "my-requests" : "requests";
  const timeline = `<ol class="timeline">${r.history.map(entry => `<li><strong>${t(s.lang, entry.action)}</strong><time>${format(s, entry.date)} · ${h(entry.actor)}</time>${entry.reason ? `<small>${h(entry.reason)}</small>` : ""}</li>`).join("")}</ol>`;
  const actions = s.role === "hr" ? processingPanel(s, r) :
    r.status === "issued" && hasPermission(s, "documents.view_own") ? `<div class="button-row">${button(t(s.lang, "download"), "download", "primary", `data-id="${r.id}"`)}</div>` : "";
  return `<div class="breadcrumbs"><button type="button" data-action="${backAction}">${t(s.lang, backAction === "requests" ? "requests" : "myRequests")}</button><span>›</span>${requestRef(r.id)}</div>` +
    pageHeading(t(s.lang, "requestDetail"), pill(r.status, s.lang)) +
    `<div class="layout-two">${card(`<h2 class="section-title">${t(s.lang, "requestInfo")}</h2>${s.role === "employee" ? statusGuidance(s, r.status) : ""}${detailGrid(labels)}${actions}`)}${card(`<h2 class="section-title">${t(s.lang, "progress")}</h2>${timeline}`)}</div>`;
}

function processingPanel(s, r) {
  const controls = {
    submitted: hasPermission(s, "requests.process") ? button(t(s.lang, "take"), "take") + button(t(s.lang, "reject"), "show-reject", "danger") : "",
    in_progress: hasPermission(s, "requests.process") ? button(t(s.lang, "approve"), "approve", "success") + button(t(s.lang, "reject"), "show-reject", "danger") : "",
    approved: hasPermission(s, "documents.issue") ? button(t(s.lang, "issue"), "show-issue", "success") : ""
  }[r.status] || "";
  const confirm = s.confirmAction === "reject" ? `<div class="processing-panel"><h3>${t(s.lang, "confirmReject")}</h3><div class="field"><label for="reject-reason">${t(s.lang, "reason")} <span class="required-mark">*</span></label><textarea id="reject-reason" maxlength="500">${h(s.rejectReason)}</textarea></div>${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "reasonRequired")}</p>` : ""}<div class="button-row">${button(t(s.lang, "confirmReject"), "confirm-reject", "danger")}${button(t(s.lang, "cancel"), "cancel-confirm", "secondary")}</div></div>` :
    s.confirmAction === "issue" ? `<div class="processing-panel"><h3>${t(s.lang, "confirmIssue")}</h3><p>${h(documentTypeLabel(s, r.type))} · ${h(personFor(s, r).name)} · ${requestRef(r.id)}</p><p>Document de démonstration sans valeur officielle.</p><div class="button-row">${button(t(s.lang, "confirmIssue"), "confirm-issue", "success")}${button(t(s.lang, "cancel"), "cancel-confirm", "secondary")}</div></div>` : "";
  return controls ? `<div class="button-row">${controls}</div>${confirm}` : r.status === "issued" ? `<div class="message-box message-box--success">${t(s.lang, "issuedNote")}</div>` : "";
}
