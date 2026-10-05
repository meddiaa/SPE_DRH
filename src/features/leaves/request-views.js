import { t, matchesSearch } from "../../shared/i18n.js";
import { h, button, card, pageHeading, pill, detailGrid, dialogCloseButton, statusGuidance } from "../../ui/components.js";

const leaveName = (s, request) => request.typeNames?.[s.lang] || request.typeNames?.fr || "—";
const period = (s, request) => `${h(request.startDate)} → ${h(request.endDate)}`;
const count = (s, days) => `${h(days)} ${t(s.lang, "days")}`;

function table(s, employeeView) {
  const requests = s.employeeLeaveRequests.filter(request =>
    (s.leaveRequestStatus === "all" || request.status === s.leaveRequestStatus) &&
    matchesSearch(s.leaveRequestSearch, request.reference, request.employeeName, request.employeeNumber,
      leaveName(s, request)));
  if (!requests.length) return `<div class="empty-state">${t(s.lang, "noLeaveRequests")}</div>`;
  const columns = ["reference", ...(!employeeView ? ["employee"] : []), "leaveType", "leavePeriod", "leaveDays", "status", "action"];
  return `<div class="table-wrap"><table><thead><tr>${columns.map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${requests.map(request => `<tr>
    <td data-label="${t(s.lang, "reference")}">${h(request.reference)}</td>
    ${!employeeView ? `<td data-label="${t(s.lang, "employee")}">${h(request.employeeName)}</td>` : ""}
    <td data-label="${t(s.lang, "leaveType")}">${h(leaveName(s, request))}</td>
    <td data-label="${t(s.lang, "leavePeriod")}">${period(s, request)}</td>
    <td data-label="${t(s.lang, "leaveDays")}">${count(s, request.days)}</td>
    <td data-label="${t(s.lang, "status")}">${pill(request.status, s.lang)}</td>
    <td data-label="${t(s.lang, "action")}">${button(t(s.lang, "view"), "open-leave-request", "secondary", `data-id="${request.id}"`)}</td>
  </tr>`).join("")}</tbody></table></div>`;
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
      s.leaveRequestsLoading ? `<p role="status">${t(s.lang, "loadingLeaveRequests")}</p>` : table(s, employeeView)}`);
}

function balancePanel(s, request) {
  if (!request.requiresBalance) return `<p class="section-note">${t(s.lang, "leaveNoBalanceRequired")}</p>`;
  const rows = request.charges.map(charge => `<tr><td>${charge.year}</td><td>${count(s, charge.days)}</td>
    <td>${charge.allocatedDays === null ? "—" : count(s, charge.allocatedDays)}</td>
    <td>${charge.usedDays === null ? "—" : count(s, charge.usedDays)}</td>
    <td>${charge.availableDays === null ? "—" : count(s, charge.availableDays)}</td></tr>`).join("");
  return `<div class="table-wrap"><table><thead><tr>${["leaveYear", "leaveDays", "leaveAllocated", "leaveUsed", "leaveAvailable"].map(key => `<th scope="col">${t(s.lang, key)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function decisionDialog(s, request) {
  const action = s.leaveDecision;
  if (!action) return "";
  const allocation = action === "allocate";
  const reason = action === "reject" || action === "override";
  const title = t(s.lang, allocation ? "leaveAllocate" : action === "reject" ? "confirmReject" :
    action === "override" ? "leaveOverride" : "leaveApprove");
  return `<div class="modal-backdrop"><section class="confirm-dialog ${action === "reject" ? "confirm-dialog--danger" : ""}" role="dialog" aria-modal="true" aria-labelledby="leave-decision-title">
    ${dialogCloseButton(s, "cancel-leave-dialog", s.leaveDecisionBusy)}<h2 id="leave-decision-title">${title}</h2>
    <p>${h(request.employeeName)} · ${h(leaveName(s, request))} · ${count(s, request.days)}</p>
    ${allocation ? `<div class="field"><label for="leave-allocation-year">${t(s.lang, "leaveYear")}</label><select id="leave-allocation-year">${request.charges.map(charge => `<option value="${charge.year}" ${String(charge.year) === s.leaveAllocationYear ? "selected" : ""}>${charge.year}</option>`).join("")}</select></div>
      <div class="field"><label for="leave-allocation-days">${t(s.lang, "leaveAllocated")}</label><input id="leave-allocation-days" type="number" min="0" max="3650" step="1" value="${h(s.leaveAllocationDays)}"></div>
      <div class="field"><label for="leave-allocation-reason">${t(s.lang, "leaveAllocationReason")}</label><textarea id="leave-allocation-reason" maxlength="500">${h(s.leaveAllocationReason)}</textarea></div>` : ""}
    ${reason ? `<p>${t(s.lang, action === "override" ? "leaveOverrideExplain" : "reasonRequired")}</p><div class="field"><label for="leave-decision-reason">${t(s.lang, "reason")}</label><textarea id="leave-decision-reason" maxlength="1000">${h(s.leaveDecisionReason)}</textarea></div>` : ""}
    ${s.leaveRequestsError ? `<p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>` : ""}
    <div class="button-row">${button(t(s.lang, "cancel"), "cancel-leave-dialog", "secondary", s.leaveDecisionBusy ? "disabled" : "")}
      ${button(title, allocation ? "confirm-leave-allocation" : "confirm-leave-decision", action === "reject" ? "danger" : "primary", s.leaveDecisionBusy ? "disabled" : "")}</div>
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
    ...(request.decisionReason ? [[t(s.lang, "reason"), h(request.decisionReason)]] : [])
  ];
  const history = `<ol class="timeline">${request.history.map(item => `<li><strong>${t(s.lang,
    { SUBMITTED: "createdAction", APPROVED: "approvedAction", REJECTED: "rejectedAction" }[item.action])}</strong>
    <time>${h(item.date)} · ${h(item.actor)}</time>${item.reason ? `<small>${h(item.reason)}</small>` : ""}</li>`).join("")}</ol>`;
  const canDecide = s.role === "hr" && request.status === "submitted";
  return `<div class="breadcrumbs"><button type="button" data-action="${back}">${t(s.lang, s.role === "employee" ? "myLeaves" : "leave")}</button><span>›</span>${h(request.reference)}</div>` +
    pageHeading(t(s.lang, "leaveDetail"), pill(request.status, s.lang)) +
    `<div class="layout-two">${card(`<h2 class="section-title">${t(s.lang, "requestInfo")}</h2>${s.role === "employee" ? statusGuidance(s, request.status, "leave") : ""}${detailGrid(fields)}
      ${canDecide ? `<div class="button-row">${button(t(s.lang, "leaveApprove"), "show-leave-approve", "primary")}${button(t(s.lang, "reject"), "show-leave-reject", "danger")}</div>` : ""}`)}
      ${card(`<h2 class="section-title">${t(s.lang, "leaveBalance")}</h2>${balancePanel(s, request)}
        ${s.role === "hr" && request.requiresBalance ? `<div class="button-row">${button(t(s.lang, "leaveAllocate"), "show-leave-allocate", "secondary")}</div>` : ""}
        <h2 class="section-title">${t(s.lang, "progress")}</h2>${history}`)}</div>
      ${!s.leaveDecision && s.leaveRequestsError ? `<p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>` : ""}
      ${decisionDialog(s, request)}`;
}
