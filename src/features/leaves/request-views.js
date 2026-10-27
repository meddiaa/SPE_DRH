import { t, matchesSearch } from "../../shared/i18n.js";
import { h, button, card, pageHeading, pill, detailGrid, dialogCloseButton, statusGuidance, recordCard, recordList, format } from "../../ui/components.js";
import { renderPaperDetails, renderPaperFields } from "../documents/paper-fields.js";
import { isPaperJobActive, paperJobKey, paperJobMessage } from "../documents/paper-jobs.js";
import { requestPagination } from "../../ui/components.js";

const leaveName = (s, request) => request.typeNames?.[s.lang] || request.typeNames?.fr || "—";
const count = (s, days) => `${h(days)} ${t(s.lang, "days")}`;

function requestCards(s, employeeView) {
  const requests = s.employeeLeaveRequests.filter(request => s.leaveRequestPage ||
    (s.leaveRequestStatus === "all" || request.status === s.leaveRequestStatus) &&
    matchesSearch(s.leaveRequestSearch, request.reference, request.employeeName, request.employeeNumber,
      leaveName(s, request)));
  if (!requests.length) return `<div class="empty-state">${t(s.lang, "noLeaveRequests")}</div>`;
  return recordList(requests.map(request => recordCard(s, {
    title: leaveName(s, request), kind: t(s.lang, "leaveRequestKind"), status: request.status,
    metadata: [
      [t(s.lang, "reference"), request.reference],
      ...(!employeeView ? [[t(s.lang, "employee"), request.employeeName]] : []),
      [t(s.lang, "leavePeriod"), `${request.startDate} → ${request.endDate}`],
      [t(s.lang, "leaveDays"), `${request.days} ${t(s.lang, "days")}`],
      ...(request.issuedAt ? [[t(s.lang, "issuedOn"), format(s, request.issuedAt)]] : [])
    ], guidanceKind: employeeView ? "leave" : undefined,
    actions: button(t(s.lang, "viewRequest"), "open-leave-request", "secondary", `data-id="${h(request.id)}"`) +
      (request.documentAvailable && (employeeView ? s.user?.permissions?.includes("documents.view_own") : s.user?.permissions?.includes("documents.issue")) ?
        button(t(s.lang, "downloadLeavePaper"), "download-leave-paper", "primary", `data-id="${h(request.id)}"`) : "")
  })));
}

function filters(s) {
  return `<div class="filters"><div class="field"><label for="leave-request-search">${t(s.lang, "search")}</label><input id="leave-request-search" type="search" value="${h(s.leaveRequestSearch)}" placeholder="${t(s.lang, "searchHint")}"></div>
  <div class="field"><label for="leave-request-status">${t(s.lang, "status")}</label><select id="leave-request-status">${["all", "submitted", "approved", "rejected"].map(status => `<option value="${status}" ${s.leaveRequestStatus === status ? "selected" : ""}>${t(s.lang, status === "all" ? "allStatuses" : status)}</option>`).join("")}</select></div></div>`;
}

export function leaveList(s) {
  const employeeView = s.role === "employee";
  const title = t(s.lang, employeeView ? "leaveRequests" : "leave");
  const add = employeeView ? button(t(s.lang, "leaveRequest"), "leave-request") : "";
  return pageHeading(title, t(s.lang, employeeView ? "myLeavesIntro" : "leaveQueueIntro"), add) +
    card(`${filters(s)}${s.leaveRequestsError ? `<p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>${button(t(s.lang, "reload"), "reload-leave-requests", "secondary")}` :
      s.leaveRequestsLoading ? `<p role="status">${t(s.lang, "loadingLeaveRequests")}</p>` : requestCards(s, employeeView)}${requestPagination(s, "leave")}`, "card--list");
}

function balancePanel(s, request) {
  if (!request.requiresBalance) return `<p class="section-note">${t(s.lang, "leaveNoBalanceRequired")}</p>`;
  const rows = (Array.isArray(request.charges) ? request.charges : []).map(charge => `<tr><td>${h(charge.year)}</td><td>${count(s, charge.days)}</td>
    <td>${charge.allocatedDays === null ? "—" : count(s, charge.allocatedDays)}</td>
    <td>${charge.usedDays === null ? "—" : count(s, charge.usedDays)}</td>
    <td>${charge.reservedDays == null ? "0" : count(s, charge.reservedDays)}</td>
    <td>${charge.availableDays === null ? "—" : count(s, charge.availableDays)}</td></tr>`).join("");
  const sharedBalance = request.balanceGroup === "ministryAnnual" ? `<p class="section-note">${t(s.lang, "paperSharedBalance")}</p>` : "";
  return `${sharedBalance}<div class="table-wrap"><table><thead><tr>${["leaveYear", "leaveDays", "leaveAllocated", "leaveUsed", "leaveReserved", "leaveAvailable"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function decisionDialog(s, request) {
  const action = s.leaveDecision;
  if (!action) return "";
  const allocation = action === "allocate";
  const issue = action === "issue";
  const job = s.paperJobs?.[paperJobKey("leave", request.id)] || request.generationJob;
  const jobActive = isPaperJobActive(job);
  const jobMessage = issue ? paperJobMessage(s, "leave", request, request.documentAvailable === true) : "";
  const sourceWarning = request.templateKey === "maternity-leave" ? t(s.lang, "paperMaternityWarning") :
    request.templateKey === "exceptional-leave" ? t(s.lang, "paperGenericWarning") : "";
  const reason = action === "reject" || action === "override";
  const title = t(s.lang, allocation ? "leaveAllocate" : issue ? "leaveIssue" : action === "reject" ? "confirmReject" :
    action === "override" ? "leaveOverride" : "leaveApprove");
  return `<div class="modal-backdrop"><section class="confirm-dialog ${issue ? "confirm-dialog--form" : ""} ${action === "reject" ? "confirm-dialog--danger" : ""}" role="dialog" aria-modal="true" aria-labelledby="leave-decision-title">
    ${dialogCloseButton(s, "cancel-leave-dialog", s.leaveDecisionBusy)}<h2 id="leave-decision-title">${title}</h2>
    <p>${h(request.employeeName)} · ${h(leaveName(s, request))} · ${count(s, request.days)}</p>
    ${issue ? jobMessage : ""}
    ${issue && request.templateKey ? `<div class="form-grid request-fields">${renderPaperFields(request.issueFields, s.paperIssueDraft, s.lang, "leave-issue", { disabled: jobActive })}</div>` : ""}
    ${issue && sourceWarning ? `<p class="notice" role="alert">${sourceWarning}</p>` : ""}
    ${issue && request.templateReviewRequired ? `<label class="field field--checkbox"><input id="paper-review-confirmed" type="checkbox" ${s.paperReviewConfirmed ? "checked" : ""} ${s.leaveDecisionBusy || jobActive ? "disabled" : ""}><span>${t(s.lang, "paperReviewConfirmed")}</span></label>` : ""}
    ${allocation ? `<div class="field"><label for="leave-allocation-year">${t(s.lang, "leaveYear")}</label><select id="leave-allocation-year">${request.charges.map(charge => `<option value="${charge.year}" ${String(charge.year) === s.leaveAllocationYear ? "selected" : ""}>${charge.year}</option>`).join("")}</select></div>
      <div class="field"><label for="leave-allocation-days">${t(s.lang, "leaveAllocated")}</label><input id="leave-allocation-days" type="number" min="0" max="3650" step="1" value="${h(s.leaveAllocationDays)}"></div>
      <div class="field"><label for="leave-allocation-reason">${t(s.lang, "leaveAllocationReason")}</label><textarea id="leave-allocation-reason" maxlength="500">${h(s.leaveAllocationReason)}</textarea></div>` : ""}
    ${reason ? `<p>${t(s.lang, action === "override" ? "leaveOverrideExplain" : "reasonRequired")}</p><div class="field"><label for="leave-decision-reason">${t(s.lang, "reason")}</label><textarea id="leave-decision-reason" maxlength="1000">${h(s.leaveDecisionReason)}</textarea></div>` : ""}
    ${s.leaveRequestsError ? `<p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>` : ""}
    <div class="button-row">${button(t(s.lang, "cancel"), "cancel-leave-dialog", "danger", s.leaveDecisionBusy ? "disabled" : "")}
      ${button(issue && job?.status === "failed" ? t(s.lang, "retryIssue") : title, allocation ? "confirm-leave-allocation" : issue ? "confirm-leave-issue" : "confirm-leave-decision", action === "reject" ? "danger" : "success", s.leaveDecisionBusy || jobActive ? "disabled" : "")}</div>
  </section></div>`;
}

export function leaveDetail(s) {
  const request = s.employeeLeaveRequests.find(item => item.id === s.selectedLeaveId);
  if (!request) return leaveList(s);
  const back = s.role === "employee" ? "my-leaves" : "leave-queue";
  const fields = [
    [t(s.lang, "reference"), h(request.reference)], [t(s.lang, "employee"), h(request.employeeName)],
    [t(s.lang, "employeeNumber"), h(request.employeeNumber)], [t(s.lang, "leaveType"), h(leaveName(s, request))],
    [t(s.lang, "leaveStartDate"), h(request.startDate)], [t(s.lang, "leaveEndDate"), h(request.endDate)],
    [t(s.lang, "leaveDays"), count(s, request.days)],
    [t(s.lang, "leaveReason"), h(request.reason || t(s.lang, "noReasonProvided"))],
    [t(s.lang, "status"), pill(request.status, s.lang)],
    ...(request.issuedAt ? [[t(s.lang, "issuedOn"), format(s, request.issuedAt)]] : []),
    ...(request.decisionReason ? [[t(s.lang, "reason"), h(request.decisionReason)]] : [])
  ];
  const requestFields = request.requestFields || s.employeeLeaveCatalog.find(type => type.id === request.typeId)?.requestFields || [];
  const job = s.paperJobs?.[paperJobKey("leave", request.id)] || request.generationJob;
  const jobMessage = paperJobMessage(s, "leave", request, request.documentAvailable === true);
  if (request.documentAvailable) fields.push([t(s.lang, "status"), t(s.lang, request.manualSignedAt ? "manualSignatureRecorded" : "awaitingManualSignature")]);
  if (request.manualSignedAt) fields.push([t(s.lang, "manualSignatureRecorded"), format(s, request.manualSignedAt)]);
  const history = `<ol class="timeline">${request.history.map(item => `<li><strong>${t(s.lang,
    { SUBMITTED: "createdAction", APPROVED: "approvedAction", REJECTED: "rejectedAction", ISSUED: "issuedAction", MANUAL_SIGNED: "manualSignatureRecorded" }[item.action])}</strong>
    <time>${h(item.date)} · ${h(item.actor)}</time>${item.reason ? `<small>${h(item.reason)}</small>` : ""}</li>`).join("")}</ol>`;
  const canDecide = s.role === "hr" && request.status === "submitted";
  const canIssue = s.role === "hr" && request.status === "approved" && !request.documentAvailable && !!request.templateKey &&
    request.paperDataLoaded === true && !s.leaveDetailLoading && !s.leaveRequestsError && !s.leaveDecisionBusy &&
    !isPaperJobActive(job) && s.user?.permissions?.includes("documents.issue");
  const canDownload = request.status === "approved" && request.documentAvailable === true &&
    (s.role === "employee" ? s.user?.permissions?.includes("documents.view_own") : s.role === "hr" && s.user?.permissions?.includes("documents.issue"));
  return `${s.leaveDetailLoading ? `<p role="status">${t(s.lang, "loadingLeaveRequests")}</p>` : ""}<div class="breadcrumbs"><button type="button" data-action="${back}">${t(s.lang, s.role === "employee" ? "myLeaves" : "leave")}</button><span>›</span>${h(request.reference)}</div>` +
    pageHeading(t(s.lang, "leaveDetail"), pill(request.status, s.lang)) +
    `<div class="layout-two">${card(`<h2 class="section-title">${t(s.lang, "requestInfo")}</h2>${s.role === "employee" ? statusGuidance(s, request.status, "leave") : ""}${detailGrid(fields)}${renderPaperDetails(requestFields, request.details, s.lang)}${!s.leaveDecision ? jobMessage : ""}
      ${canDecide ? `<div class="button-row">${button(t(s.lang, "leaveApprove"), "show-leave-approve", "success")}${button(t(s.lang, "reject"), "show-leave-reject", "danger")}</div>` : ""}${canIssue ? `<div class="button-row">${button(t(s.lang, "leaveIssue"), "show-leave-issue", "success")}</div>` : ""}${request.documentAvailable ? `<p class="notice">${t(s.lang, "manualSignatureGuidance")}</p>${s.role === "hr" && !s.presentationMode && !request.manualSignedAt && s.user?.permissions?.includes("documents.issue") ? button(t(s.lang, "manualSignatureConfirm"), "manual-signature-open", "success", `data-kind="leave" data-id="${h(request.id)}"`) : ""}` : ""}${canDownload ? `<div class="button-row">${button(t(s.lang, "downloadLeavePaper"), "download-leave-paper", "primary", `data-id="${h(request.id)}"`)}</div>` : ""}`)}
      ${card(`<h2 class="section-title">${t(s.lang, "leaveBalance")}</h2>${balancePanel(s, request)}
        ${request.balanceGroup === "ministryAnnual" ? `<p class="section-note">${t(s.lang, "paperSharedBalance")}</p>` : ""}${s.role === "hr" && request.requiresBalance ? `<div class="button-row">${button(t(s.lang, "leaveAllocate"), "show-leave-allocate", "secondary")}</div>` : ""}
        <h2 class="section-title">${t(s.lang, "progress")}</h2>${history}`)}</div>
      ${!s.leaveDecision && s.leaveRequestsError ? `<p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>` : ""}
      ${decisionDialog(s, request)}`;
}
