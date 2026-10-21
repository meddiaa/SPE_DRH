import { t } from "../../shared/i18n.js";
import { requestRef } from "../../demo/data.js";
import { h, documentTypeLabel, personFor, button, pageHeading, card, pill, format, detailGrid, statusGuidance, dialogCloseButton } from "../../ui/components.js";
import { myRequests } from "../employee/views.js";
import { hasPermission } from "../../app/access.js";
import { renderPaperDetails, renderPaperFields } from "./paper-fields.js";
import { isPaperJobActive, paperJobKey, paperJobMessage } from "./paper-jobs.js";
import { managementLabel } from "../admin/management-labels.js";

function completedTemplate(s, request) {
  const preview = request.templatePreview;
  if (!preview || s.role !== "hr") return "";
  return `<section><h3>${h(managementLabel(s.lang, "preview"))}</h3>${preview.missing ? `<p class="notice" role="alert">${h(managementLabel(s.lang, "missingData"))}</p>` : `<h4>${h(preview.title)}</h4><div class="document-text-preview" dir="${preview.language === "ar" ? "rtl" : "ltr"}">${h(preview.body)}</div>`}</section>`;
}

export function requestDetail(s) {
  const r = s.requests.find(item => item.id === s.selectedId);
  if (!r || (s.role === "employee" && r.employee !== "self")) return myRequests(s);
  const person = personFor(s, r);
  const type = s.documentCatalog.find(item => item.id === r.type);
  const requestFields = type?.requestFields || r.requestFields || [];
  const labels = [
    [t(s.lang, "reference"), requestRef(r.id)],
    [t(s.lang, "documentType"), h(documentTypeLabel(s, r.type))],
    [t(s.lang, "identity"), h(person.name)],
    [t(s.lang, "direction"), h(person.direction)],
    [t(s.lang, "submittedOn"), format(s, r.created)],
    [t(s.lang, "handler"), h(r.handler || t(s.lang, "unassigned"))]
  ];
  const backAction = s.role === "employee" ? "my-requests" : "requests";
  if (r.status === "issued") labels.push([t(s.lang, "status"), t(s.lang, r.manualSignedAt ? "manualSignatureRecorded" : "awaitingManualSignature")]);
  if (r.manualSignedAt) labels.push([t(s.lang, "manualSignatureRecorded"), format(s, r.manualSignedAt)]);
  const timeline = `<ol class="timeline">${r.history.map(entry => `<li><strong>${t(s.lang, entry.action)}</strong><time>${format(s, entry.date)} · ${h(entry.actor)}</time>${entry.reason ? `<small>${h(entry.reason)}</small>` : ""}</li>`).join("")}</ol>`;
  const actions = s.role === "hr" ? processingPanel(s, r) :
    r.status === "issued" && hasPermission(s, "documents.view_own") ? `<div class="button-row">${button(t(s.lang, "download"), "download", "primary", `data-id="${r.id}"`)}</div>` : "";
  return `<div class="breadcrumbs"><button type="button" data-action="${backAction}">${t(s.lang, backAction === "requests" ? "requests" : "myRequests")}</button><span>›</span>${requestRef(r.id)}</div>` +
    pageHeading(t(s.lang, "requestDetail"), pill(r.status, s.lang)) +
    `<div class="layout-two">${card(`<h2 class="section-title">${t(s.lang, "requestInfo")}</h2>${s.role === "employee" ? statusGuidance(s, r.status) : ""}${detailGrid(labels)}${renderPaperDetails(requestFields, r.details, s.lang)}${actions}`)}${card(`<h2 class="section-title">${t(s.lang, "progress")}</h2>${timeline}`)}</div>`;
}

function processingPanel(s, r) {
  const job = s.paperJobs?.[paperJobKey("document", r.id)] || r.generationJob;
  const jobActive = isPaperJobActive(job);
  const jobMessage = paperJobMessage(s, "document", r, r.status === "issued");
  const sourceWarning = r.templateKey === "maternity-leave" ? t(s.lang, "paperMaternityWarning") :
    r.templateKey === "exceptional-leave" ? t(s.lang, "paperGenericWarning") : "";
  const controls = {
    submitted: hasPermission(s, "requests.process") ? button(t(s.lang, "take"), "take") + button(t(s.lang, "reject"), "show-reject", "danger") : "",
    in_progress: hasPermission(s, "requests.process") ? button(t(s.lang, "approve"), "approve", "success") + button(t(s.lang, "reject"), "show-reject", "danger") : "",
    approved: hasPermission(s, "documents.issue") ? button(t(s.lang, "issue"), "show-issue", "success",
      s.documentDetailLoading || s.documentDetailError || ((r.templateKey || r.customTemplate) && !r.paperDataLoaded) || s.documentSubmitBusy || jobActive ? "disabled" : "") : ""
  }[r.status] || "";
  const busy = !!s.documentSubmitBusy;
  const confirm = s.confirmAction === "reject" ? `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--danger" role="dialog" aria-modal="true" aria-labelledby="document-confirm-title">${dialogCloseButton(s, "cancel-confirm", busy)}<h2 id="document-confirm-title">${t(s.lang, "confirmReject")}</h2><div class="field"><label for="reject-reason">${t(s.lang, "reason")} <span class="required-mark">*</span></label><textarea id="reject-reason" maxlength="500">${h(s.rejectReason)}</textarea></div>${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "reasonRequired")}</p>` : ""}<div class="button-row">${button(t(s.lang, "confirmReject"), "confirm-reject", "danger", busy ? "disabled" : "")}${button(t(s.lang, "cancel"), "cancel-confirm", "danger", busy ? "disabled" : "")}</div></section></div>` :
    s.confirmAction === "issue" ? `<div class="modal-backdrop"><section class="confirm-dialog confirm-dialog--form" role="dialog" aria-modal="true" aria-labelledby="document-confirm-title">${dialogCloseButton(s, "cancel-confirm", busy)}<h2 id="document-confirm-title">${t(s.lang, "confirmIssue")}</h2><p>${h(documentTypeLabel(s, r.type))} · ${h(personFor(s, r).name)} · ${requestRef(r.id)}</p>${jobMessage}${s.documentSubmitError ? `<p class="form-error" role="alert">${t(s.lang, s.documentSubmitError)}</p>` : ""}${completedTemplate(s, r)}${(r.templateKey || r.customTemplate) ? `<div class="form-grid request-fields">${renderPaperFields(r.issueFields, s.paperIssueDraft, s.lang, "document-issue", { disabled: jobActive })}</div>` : ""}${sourceWarning ? `<p class="notice" role="alert">${sourceWarning}</p>` : ""}${r.templateReviewRequired ? `<label class="field field--checkbox"><input id="paper-review-confirmed" type="checkbox" ${s.paperReviewConfirmed ? "checked" : ""} ${busy || jobActive ? "disabled" : ""}><span>${t(s.lang, "paperReviewConfirmed")}</span></label>` : ""}<div class="button-row">${button(t(s.lang, job?.status === "failed" ? "retryIssue" : "confirmIssue"), "confirm-issue", "success", busy || jobActive ? "disabled" : "")}${button(t(s.lang, "cancel"), "cancel-confirm", "danger", busy ? "disabled" : "")}</div></section></div>` : "";
  return (s.documentDetailLoading ? `<p role="status">${t(s.lang, "loadingRequests")}</p>` : s.documentDetailError ? `<p class="form-error" role="alert">${t(s.lang, s.documentDetailError)}</p>` : "") +
    (confirm ? confirm : jobMessage) + (controls ? `<div class="button-row">${controls}</div>` : r.status === "issued" ? `<div class="message-box message-box--success">${t(s.lang, "issuedNote")}</div><p class="notice">${t(s.lang, "manualSignatureGuidance")}</p>${hasPermission(s, "documents.issue") ? `<div class="button-row">${button(t(s.lang, "download"), "download", "primary", `data-id="${r.id}"`)}${!r.manualSignedAt && !s.presentationMode ? button(t(s.lang, "manualSignatureConfirm"), "manual-signature-open", "success", `data-kind="document" data-id="${r.id}"`) : ""}</div>` : ""}` : "");
}
