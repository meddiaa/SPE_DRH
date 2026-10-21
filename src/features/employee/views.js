import { t } from "../../shared/i18n.js";
import { people, requestRef } from "../../demo/data.js";
import { h, documentTypeLabel, personFor, button, pageHeading, card, format, documentRequestList, detailGrid, personCard, taskCard, requestLayout, statusGuidance, documentRequestFeedback, recordCard, recordList } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";
import { renderPaperFields, renderPaperDetails } from "../documents/paper-fields.js";
import { requiredLeaveDuration } from "../../shared/ministry-papers.js";
import { requestPagination } from "../../ui/components.js";

export function employeeDashboard(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  const actions = hasPermission(s, "requests.create") ? `<section aria-labelledby="employee-tasks-title"><h2 class="section-title" id="employee-tasks-title">${t(s.lang, "whatWouldYouLike")}</h2><div class="task-grid">${taskCard(s, "requestDocument", "documentTaskHelp", "document", "new-request")}${taskCard(s, "leaveRequest", "leaveTaskHelp", "calendar", "leave-request")}</div></section>` : "";
  const overview = hasPermission(s, "requests.view_own") ? recentActivity(s, own) : "";
  const greeting = s.presentationMode ? people.self.name : personFor(s, "self").name;
  return pageHeading(`${t(s.lang, "welcome")}, ${h(greeting)}`, t(s.lang, "employeeHomeIntro")) + `<div class="layout-stack">${actions}${overview}</div>`;
}

function recentActivity(s, own) {
  const documents = s.documentRequestsLoading || s.documentRequestsError ? [] : own.map(r => ({
    id: r.id, reference: requestRef(r.id), title: documentTypeLabel(s, r.type), status: r.status,
    date: r.created, kind: "document", action: "open-request"
  }));
  const leaves = s.leaveRequestsLoading || s.leaveRequestsError ? [] : s.employeeLeaveRequests.map(r => ({
    id: r.id, reference: r.reference, title: r.typeNames?.[s.lang] || r.typeNames?.fr || "—",
    status: r.status, date: r.submittedAt, kind: "leave", action: "open-leave-request"
  }));
  const recent = [...documents, ...leaves].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 3);
  const leaveFeedback = s.leaveRequestsError ? `<div class="request-feedback"><p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>${button(t(s.lang, "reload"), "reload-leave-requests", "secondary")}</div>` : s.leaveRequestsLoading ? `<p role="status">${t(s.lang, "loadingLeaveRequests")}</p>` : "";
  const entries = recent.length ? recordList(recent.map(r => recordCard(s, {
    title: r.title, kind: t(s.lang, r.kind === "leave" ? "leaveRequestKind" : "documentRequestKind"), status: r.status,
    metadata: [[t(s.lang, "reference"), r.reference], [t(s.lang, "submittedOn"), format(s, r.date)]],
    guidanceKind: r.kind, actions: button(t(s.lang, "viewRequest"), r.action, "secondary", `data-id="${h(r.id)}"`)
  }))) :
    !s.documentRequestsLoading && !s.documentRequestsError && !s.leaveRequestsLoading && !s.leaveRequestsError ? `<div class="empty-state"><strong>${t(s.lang, "noRequests")}</strong><p>${t(s.lang, "firstRequestHelp")}</p></div>` : "";
  return `<section aria-labelledby="recent-requests-title"><h2 class="section-title" id="recent-requests-title">${t(s.lang, "recentActivity")}</h2>${documentRequestFeedback(s)}${leaveFeedback}${entries}</section>`;
}

export function requestForm(s) {
  const person = personFor(s, "self");
  const step = s.step;
  const availableTypes = s.documentCatalog.filter(type =>
    type.active !== false && ["attestation", "certificat", "autre"].includes(type.kind));
  const availableKinds = [...new Set(availableTypes.map(type => type.kind))];
  const heading = pageHeading(t(s.lang, "requestDocument"), t(s.lang, "documentRequestIntro"));
  let content;
  if (step === 1) {
    const choices = s.catalogLoading ? `<p role="status">${t(s.lang, "checkingSession")}</p>` :
      s.catalogError ? `<p class="form-error" role="alert">${t(s.lang, s.catalogError)}</p>${button(t(s.lang, "reload"), "reload-catalog", "secondary")}` :
      availableTypes.length ? `<div class="field"><label for="request-category">${t(s.lang, "catalogKind")}</label><select id="request-category" name="formKind" aria-describedby="document-category-help"><option value="">${t(s.lang, "chooseCategory")}</option>${availableKinds.map(kind => `<option value="${h(kind)}" ${s.formKind === kind ? "selected" : ""}>${t(s.lang, kind)}</option>`).join("")}</select><p class="help-text" id="document-category-help">${t(s.lang, "documentCategoryHelp")}</p></div>
        <div class="field"><label for="request-document-type">${t(s.lang, "documentType")}</label><select id="request-document-type" name="documentType" aria-describedby="document-choice-help" ${s.formKind ? "" : "disabled"}><option value="">${t(s.lang, "chooseSpecificDocument")}</option>${availableTypes.filter(type => type.kind === s.formKind).map(type => `<option value="${h(type.id)}" ${s.formType === type.id ? "selected" : ""}>${h(documentTypeLabel(s, type.id))}</option>`).join("")}</select><p class="help-text" id="document-choice-help">${t(s.lang, s.formKind ? "documentChoiceHelp" : "chooseCategoryFirst")}</p></div>` : `<div class="empty-state">${t(s.lang, "noCatalogTypes")}</div>`;
    const selectedType = s.documentCatalog.find(type => type.id === s.formType && type.kind === s.formKind && type.active !== false);
    content = `<div class="card-heading"><h2 class="section-title">${t(s.lang, "chooseDocument")}</h2>${!s.catalogError ? button(t(s.lang, "reloadDocumentChoices"), "reload-catalog", "secondary", s.catalogLoading ? "disabled" : "") : ""}</div><div class="form-grid request-fields">${choices}${selectedType?.templateKey ? renderPaperFields(selectedType.requestFields, s.documentRequestDetails, s.lang, "document-paper") : ""}</div>${s.documentSubmitError ? `<p class="form-error" role="alert">${t(s.lang, s.documentSubmitError)}</p>` : ""}${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "missingType")}</p>` : ""}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${!s.catalogLoading && !s.catalogError && availableTypes.length ? button(t(s.lang, "next"), "request-next") : ""}</div>`;
  } else if (step === 2) {
    const selectedType = s.documentCatalog.find(type => type.id === s.formType && type.kind === s.formKind && type.active !== false);
    content = `<h2 class="section-title">${t(s.lang, "review")}</h2><p class="section-note">${t(s.lang, "reviewBeforeSending")}</p>${s.documentSubmitError ? `<p class="form-error" role="alert">${t(s.lang, s.documentSubmitError)}</p>` : ""}${detailGrid([
      [t(s.lang, "identity"), h(person.name)],
      [t(s.lang, "employeeNumber"), h(person.number)],
      [t(s.lang, "direction"), h(person.direction)],
      [t(s.lang, "catalogKind"), h(t(s.lang, s.formKind))],
      [t(s.lang, "documentType"), h(documentTypeLabel(s, selectedType?.id || s.formType))]
    ])}${renderPaperDetails(selectedType?.requestFields, s.documentRequestDetails, s.lang)}<div class="button-row">${button(t(s.lang, "back"), "request-back", "secondary", s.documentSubmitBusy ? "disabled" : "")}${button(t(s.lang, s.documentSubmitBusy ? "sendingRequest" : "submit"), "request-submit", "success", s.documentSubmitBusy ? "disabled" : "")}</div>`;
  } else {
    const createdRequest = s.requests.find(request => request.id === s.createdId);
    content = `<h2 class="section-title confirmation-title">${t(s.lang, "requestSent")}</h2><p>${t(s.lang, "requestSentText")}</p>${statusGuidance(s, "submitted")}${detailGrid([
      [t(s.lang, "reference"), requestRef(s.createdId)],
      [t(s.lang, "submittedOn"), format(s, createdRequest?.created)]
    ])}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${button(t(s.lang, "documentRequests"), "my-requests")}</div>`;
  }
  return heading + requestLayout(s, step, "chooseDocument", content);
}

export function myRequests(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "documentRequests"), t(s.lang, "documentTrackingIntro"), hasPermission(s, "requests.create") ? button(t(s.lang, "requestDocument"), "new-request") : "") + (documentRequestFeedback(s) || documentRequestList(s, own, true)) + requestPagination(s, "document");
}

export function myDocuments(s) {
  const docs = s.requests.filter(r => r.employee === "self" && r.status === "issued");
  const leavePapers = (s.employeeLeaveRequests || []).filter(request => request.status === "approved" && request.documentAvailable === true);
  const records = [
    ...docs.map(r => recordCard(s, {
      title: documentTypeLabel(s, r.type), status: r.status,
      metadata: [[t(s.lang, "reference"), requestRef(r.id)], [t(s.lang, "issuedOn"), r.issuedAt ? format(s, r.issuedAt) : "?"]],
      actions: button(t(s.lang, "download"), "download", "primary", `data-id="${h(r.id)}"`)
    })),
    ...leavePapers.map(request => recordCard(s, {
      title: request.typeNames?.[s.lang] || request.typeNames?.fr || t(s.lang, "leaveRequest"), status: "issued",
      metadata: [[t(s.lang, "reference"), request.reference], [t(s.lang, "issuedOn"), request.issuedAt ? format(s, request.issuedAt) : "?"]],
      actions: button(t(s.lang, "downloadLeavePaper"), "download-leave-paper", "primary", `data-id="${h(request.id)}"`)
    }))
  ];
  return pageHeading(t(s.lang, "issuedDocuments"), t(s.lang, "issuedDocumentsIntro")) +
    `<p class="notice">${t(s.lang, "manualSignatureGuidance")}</p>` +
    (s.leaveRequestsError ? `<div class="request-feedback"><p class="form-error" role="alert">${t(s.lang, s.leaveRequestsError)}</p>${button(t(s.lang, "reload"), "reload-leave-requests", "secondary")}</div>` : "") +
    (documentRequestFeedback(s) || (records.length ? recordList(records) : `<div class="empty-state"><strong>${t(s.lang, "noDocuments")}</strong><p>${t(s.lang, "noIssuedDocumentsHelp")}</p>${button(t(s.lang, "documentRequests"), "my-requests", "secondary")}</div>`)) + requestPagination(s, "document") + requestPagination(s, "leave");
}

export function profile(s) {
  if (!s.presentationMode && s.employeeProfileLoading) {
    return pageHeading(t(s.lang, "profile")) + `<p role="status">${t(s.lang, "checkingSession")}</p>`;
  }
  if (!s.presentationMode && s.employeeProfileError) {
    return pageHeading(t(s.lang, "profile")) + `<div class="request-feedback"><p class="form-error" role="alert">${t(s.lang, s.employeeProfileError)}</p>${button(t(s.lang, "reload"), "reload-employee-profile", "secondary")}</div>`;
  }
  const person = personFor(s, "self");
  return pageHeading(t(s.lang, "profile")) + `<div class="layout-stack">${personCard(s, person)}${card(detailGrid([
    [t(s.lang, "name"), h(person.name)], [t(s.lang, "reference"), h(person.number)],
    [t(s.lang, "direction"), h(person.direction)]
  ]))}</div>`;
}

export function employeeLeaveRequest(s) {
  const person = personFor(s, "self");
  const heading = pageHeading(t(s.lang, "leaveRequest"), t(s.lang, "leaveRequestIntro"));
  const availableTypes = s.employeeLeaveCatalog.filter(type => type.active === true);
  const selectedType = availableTypes.find(type => type.id === s.employeeLeaveDraft.typeId);
  const typeName = type => h(type?.names?.[s.lang] || type?.names?.fr || "");
  const dateValue = value => `<time datetime="${h(value)}">${h(format(s, `${value}T12:00:00.000Z`))}</time>`;
  let content;

  if (s.employeeLeaveStep === 1) {
    const error = s.employeeLeaveError ? `<p class="form-error" role="alert">${t(s.lang, s.employeeLeaveError)}</p>` : "";
    let choices;
    if (s.employeeLeaveCatalogLoading) {
      choices = `<p role="status">${t(s.lang, "leaveTypesLoading")}</p>`;
    } else if (s.employeeLeaveCatalogError) {
      choices = `<p class="form-error" role="alert">${t(s.lang, s.employeeLeaveCatalogError)}</p>${button(t(s.lang, "reload"), "reload-employee-leave-types", "secondary")}`;
    } else if (!availableTypes.length) {
      choices = `<div class="empty-state"><strong>${t(s.lang, "noActiveLeaveTypes")}</strong><p>${t(s.lang, "noActiveLeaveTypesHelp")}</p></div>`;
    } else {
      const fixedDays = requiredLeaveDuration(selectedType?.templateKey);
      const durationHint = fixedDays !== null ? `${fixedDays} ${t(s.lang, "days")}.` : selectedType && Number.isInteger(selectedType.defaultDays) && selectedType.defaultDays > 0 ?
        `${t(s.lang, "leaveDefaultDays")}: ${selectedType.defaultDays} ${t(s.lang, "days")} · ${t(s.lang, "indicativeOnly")}.` :
        "";
      choices = `<div class="form-grid request-fields"><div class="field field--full"><label for="leave-type">${t(s.lang, "leaveType")}</label><select id="leave-type" name="typeId" aria-describedby="leave-duration-help" required><option value="">${t(s.lang, "chooseLeaveType")}</option>${availableTypes.map(type => `<option value="${h(type.id)}" ${s.employeeLeaveDraft.typeId === type.id ? "selected" : ""}>${typeName(type)}</option>`).join("")}</select><p class="help-text" id="leave-duration-help">${durationHint}</p></div>
        <div class="field"><label for="leave-start-date">${t(s.lang, "leaveStartDate")}</label><input id="leave-start-date" name="startDate" type="date" value="${h(s.employeeLeaveDraft.startDate)}" required></div>
        <div class="field"><label for="leave-end-date">${t(s.lang, "leaveEndDate")}</label><input id="leave-end-date" name="endDate" type="date" value="${h(s.employeeLeaveDraft.endDate)}" ${fixedDays !== null ? 'readonly aria-readonly="true"' : ""} required></div>
        <div class="field field--full"><label for="leave-reason">${t(s.lang, "leaveReasonOptional")}</label><textarea id="leave-reason" name="reason" maxlength="1000">${h(s.employeeLeaveDraft.reason)}</textarea></div>${selectedType?.templateKey ? renderPaperFields(selectedType.requestFields, s.employeeLeaveDraft.details, s.lang, "leave-paper") : ""}</div>`;
    }
    content = `<h2 class="section-title">${t(s.lang, "chooseLeave")}</h2>${error}<form id="employee-leave-form" novalidate>${choices}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${!s.employeeLeaveCatalogLoading && !s.employeeLeaveCatalogError && availableTypes.length ? button(t(s.lang, "next"), "leave-next", "primary", s.employeeLeaveSubmitBusy ? "disabled" : "") : ""}</div></form>`;
  } else if (s.employeeLeaveStep === 2) {
    const draft = s.employeeLeaveDraft;
    const selected = selectedType || s.employeeLeaveCatalog.find(type => type.id === draft.typeId);
    const error = s.employeeLeaveError ? `<p class="form-error" role="alert">${t(s.lang, s.employeeLeaveError)}</p>` : "";
    const details = [
      [t(s.lang, "identity"), h(person.name)],
      [t(s.lang, "employeeNumber"), h(person.number)],
      [t(s.lang, "leaveType"), typeName(selected)],
      [t(s.lang, "leaveStartDate"), dateValue(draft.startDate)],
      [t(s.lang, "leaveEndDate"), dateValue(draft.endDate)],
      [t(s.lang, "leaveDays"), `${Math.round((Date.parse(draft.endDate) - Date.parse(draft.startDate)) / 86400000) + 1} ${t(s.lang, "days")}`],
      [t(s.lang, "leaveReason"), h(draft.reason || t(s.lang, "noReasonProvided"))]
    ];
    if (Number.isInteger(selected?.defaultDays) && selected.defaultDays > 0) {
      details.push([t(s.lang, "leaveDefaultDays"), `${selected.defaultDays} ${t(s.lang, "days")} · ${t(s.lang, "indicativeOnly")}`]);
    }
    content = `<h2 class="section-title">${t(s.lang, "review")}</h2><p class="section-note">${t(s.lang, "reviewBeforeSending")}</p>${error}${detailGrid(details)}${renderPaperDetails(selected?.requestFields, draft.details, s.lang)}<div class="button-row">${button(t(s.lang, "back"), "leave-back", "secondary", s.employeeLeaveSubmitBusy ? "disabled" : "")}${button(t(s.lang, s.employeeLeaveSubmitBusy ? "sendingRequest" : "submitLeaveDemo"), "leave-submit", "success", s.employeeLeaveSubmitBusy ? "disabled" : "")}</div>`;
  } else {
    const request = s.employeeLeaveRequests.find(item => item.reference === s.employeeLeaveCreatedId);
    if (!request) {
      content = `<h2 class="section-title">${t(s.lang, "review")}</h2><p class="form-error" role="alert">${t(s.lang, "leaveRequestUnavailable")}</p>${button(t(s.lang, "dashboard"), "dashboard", "secondary")}`;
    } else {
      const type = s.employeeLeaveCatalog.find(item => item.id === request.typeId);
      content = `<h2 class="section-title confirmation-title">${t(s.lang, "leaveDemoConfirmation")}</h2><p class="notice" role="note">${t(s.lang, "leaveDemoNotice")}</p>${statusGuidance(s, "submitted", "leave")}${detailGrid([
        [t(s.lang, "leaveRequestReference"), h(request.reference)],
        [t(s.lang, "identity"), h(person.name)],
        [t(s.lang, "employeeNumber"), h(person.number)],
        [t(s.lang, "leaveType"), typeName(type)],
        [t(s.lang, "leaveStartDate"), dateValue(request.startDate)],
        [t(s.lang, "leaveEndDate"), dateValue(request.endDate)],
        [t(s.lang, "leaveDays"), `${h(request.days)} ${t(s.lang, "days")}`],
        [t(s.lang, "leaveReason"), h(request.reason || t(s.lang, "noReasonProvided"))]
      ])}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${button(t(s.lang, "leaveRequests"), "my-leaves")}${button(t(s.lang, "newLeaveRequest"), "new-leave-request")}</div>`;
    }
  }

  return heading + requestLayout(s, s.employeeLeaveStep, "chooseLeave", content);
}
