import { t } from "../../shared/i18n.js";
import { people, requestRef } from "../../demo/data.js";
import { h, documentTypeLabel, personFor, button, pageHeading, card, stat, pill, format, requestTable, detailGrid, personCard } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";

export function employeeDashboard(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  return pageHeading(`${t(s.lang, "welcome")}, ${h(s.user?.displayName || people.self.name)}`, t(s.lang, "employeeIntro")) +
    (hasPermission(s, "requests.create") ? `<section class="hero-card"><div><h2>${t(s.lang, "requestDocument")}</h2><p>${t(s.lang, "howItWorks")}</p></div>${button(t(s.lang, "newRequest"), "new-request")}</section>` : "") +
    (hasPermission(s, "requests.view_own") ? `<div class="stat-grid stat-grid--after-hero">${stat(own.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).length, t(s.lang, "pending"), "blue", "my-requests")}${stat(own.filter(r => r.status === "rejected").length, t(s.lang, "attention"), "institutional", "my-requests")}${stat(own.filter(r => r.status === "issued").length, t(s.lang, "issuedCount"), "green", "my-documents")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "recentRequests")}</h2><button class="card-link" data-action="my-requests">${t(s.lang, "viewAll")}</button></div>${requestTable(s, own.slice(0, 3), true)}`) : "");
}

export function requestForm(s) {
  const person = personFor(s, "self");
  const step = s.step;
  const availableTypes = s.documentCatalog.filter(type =>
    type.active !== false && ["attestation", "certificat", "autre"].includes(type.kind));
  const availableKinds = [...new Set(availableTypes.map(type => type.kind))];
  const steps = ["chooseDocument", "review", "confirmation"];
  const heading = pageHeading(t(s.lang, "newRequest"), step === 1 ? t(s.lang, "selectType") : "");
  const stepper = `<ol class="stepper">${steps.map((key, i) => `<li ${step === i + 1 ? 'aria-current="step"' : ""} class="${step > i + 1 ? "is-complete" : ""}"><span class="stepper__number">${i + 1}</span>${t(s.lang, key)}</li>`).join("")}</ol>`;
  let content;
  if (step === 1) {
    const choices = s.catalogLoading ? `<p role="status">${t(s.lang, "checkingSession")}</p>` :
      s.catalogError ? `<p class="form-error" role="alert">${t(s.lang, s.catalogError)}</p>${button(t(s.lang, "reload"), "reload-catalog", "secondary")}` :
      availableTypes.length ? `<div class="field"><label for="request-category">${t(s.lang, "catalogKind")}</label><select id="request-category" name="formKind"><option value="">${t(s.lang, "catalogKind")}</option>${availableKinds.map(kind => `<option value="${h(kind)}" ${s.formKind === kind ? "selected" : ""}>${t(s.lang, kind)}</option>`).join("")}</select></div>
        <div class="field"><label for="request-document-type">${t(s.lang, "documentType")}</label><select id="request-document-type" name="documentType" ${s.formKind ? "" : "disabled"}><option value="">${t(s.lang, "documentType")}</option>${availableTypes.filter(type => type.kind === s.formKind).map(type => `<option value="${h(type.id)}" ${s.formType === type.id ? "selected" : ""}>${h(documentTypeLabel(s, type.id))}</option>`).join("")}</select></div>` : `<div class="empty-state">${t(s.lang, "noCatalogTypes")}</div>`;
    content = `<h2 class="section-title">${t(s.lang, "chooseDocument")}</h2>${choices}${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "missingType")}</p>` : ""}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${!s.catalogLoading && !s.catalogError && availableTypes.length ? button(t(s.lang, "next"), "request-next") : ""}</div>`;
  } else if (step === 2) {
    const selectedType = s.documentCatalog.find(type => type.id === s.formType && type.kind === s.formKind && type.active !== false);
    content = `<h2 class="section-title">${t(s.lang, "review")}</h2>${detailGrid([
      [t(s.lang, "identity"), h(person.name)],
      [t(s.lang, "employeeNumber"), h(person.number)],
      [t(s.lang, "direction"), h(person.direction)],
      [t(s.lang, "catalogKind"), h(t(s.lang, s.formKind))],
      [t(s.lang, "documentType"), h(documentTypeLabel(s, selectedType?.id || s.formType))]
    ])}<div class="button-row">${button(t(s.lang, "back"), "request-back", "secondary")}${button(t(s.lang, "submit"), "request-submit")}</div>`;
  } else {
    const createdRequest = s.requests.find(request => request.id === s.createdId);
    content = `<h2 class="section-title">${t(s.lang, "requestSent")}</h2><p>${t(s.lang, "requestSentText")}</p>${detailGrid([
      [t(s.lang, "reference"), requestRef(s.createdId)],
      [t(s.lang, "submittedOn"), format(s, createdRequest?.created)]
    ])}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${button(t(s.lang, "myRequests"), "my-requests")}</div>`;
  }
  return heading + `<div class="form-column">${stepper}${card(content)}</div>`;
}

export function myRequests(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "myRequests"), "", hasPermission(s, "requests.create") ? button(t(s.lang, "newRequest"), "new-request") : "") + card(requestTable(s, own, true));
}

export function myDocuments(s) {
  const docs = s.requests.filter(r => r.employee === "self" && r.status === "issued");
  return pageHeading(t(s.lang, "myDocuments")) + card(docs.length ? `<div class="table-wrap"><table><thead><tr>${["reference", "documentType", "submittedOn", "action"].map(k => `<th>${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${docs.map(r => `<tr><td data-label="${t(s.lang, "reference")}">${requestRef(r.id)}</td><td data-label="${t(s.lang, "documentType")}">${h(documentTypeLabel(s, r.type))}</td><td data-label="${t(s.lang, "submittedOn")}">${format(s, r.issuedAt || r.created)}</td><td data-label="${t(s.lang, "action")}">${button(t(s.lang, "download"), "download", "secondary", `data-id="${r.id}"`)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">${t(s.lang, "noDocuments")}</div>`);
}

export function profile(s) {
  const person = personFor(s, "self");
  return pageHeading(t(s.lang, "profile")) + `<div class="layout-stack">${personCard(s, person)}${card(detailGrid([
    [t(s.lang, "name"), h(person.name)], [t(s.lang, "reference"), h(person.number)],
    [t(s.lang, "direction"), h(person.direction)]
  ]))}</div>`;
}

export function employeeLeaveRequest(s) {
  const person = personFor(s, "self");
  const steps = ["chooseLeave", "review", "confirmation"];
  const stepper = `<ol class="stepper">${steps.map((key, i) => `<li ${s.employeeLeaveStep === i + 1 ? 'aria-current="step"' : ""} class="${s.employeeLeaveStep > i + 1 ? "is-complete" : ""}"><span class="stepper__number">${i + 1}</span>${t(s.lang, key)}</li>`).join("")}</ol>`;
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
      const durationHint = selectedType && Number.isInteger(selectedType.defaultDays) && selectedType.defaultDays > 0 ?
        `${t(s.lang, "leaveDefaultDays")}: ${selectedType.defaultDays} ${t(s.lang, "days")} · ${t(s.lang, "indicativeOnly")}.` :
        t(s.lang, "leaveDefaultDaysContext");
      choices = `<div class="field"><label for="leave-type">${t(s.lang, "leaveType")}</label><select id="leave-type" name="typeId" required><option value="">${t(s.lang, "chooseLeaveType")}</option>${availableTypes.map(type => `<option value="${h(type.id)}" ${s.employeeLeaveDraft.typeId === type.id ? "selected" : ""}>${typeName(type)}</option>`).join("")}</select></div>
        <p class="section-note">${durationHint}</p>
        <div class="field"><label for="leave-start-date">${t(s.lang, "leaveStartDate")}</label><input id="leave-start-date" name="startDate" type="date" value="${h(s.employeeLeaveDraft.startDate)}" required></div>
        <div class="field"><label for="leave-end-date">${t(s.lang, "leaveEndDate")}</label><input id="leave-end-date" name="endDate" type="date" value="${h(s.employeeLeaveDraft.endDate)}" required></div>
        <div class="field"><label for="leave-reason">${t(s.lang, "leaveReasonOptional")}</label><textarea id="leave-reason" name="reason" maxlength="1000">${h(s.employeeLeaveDraft.reason)}</textarea></div>`;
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
    content = `<h2 class="section-title">${t(s.lang, "review")}</h2>${error}${detailGrid(details)}<div class="button-row">${button(t(s.lang, "back"), "leave-back", "secondary", s.employeeLeaveSubmitBusy ? "disabled" : "")}${button(t(s.lang, "submitLeaveDemo"), "leave-submit", "primary", s.employeeLeaveSubmitBusy ? "disabled" : "")}</div>`;
  } else {
    const request = s.employeeLeaveRequests.find(item => item.reference === s.employeeLeaveCreatedId);
    if (!request) {
      content = `<h2 class="section-title">${t(s.lang, "review")}</h2><p class="form-error" role="alert">${t(s.lang, "leaveRequestUnavailable")}</p>${button(t(s.lang, "dashboard"), "dashboard", "secondary")}`;
    } else {
      const type = s.employeeLeaveCatalog.find(item => item.id === request.typeId);
      content = `<h2 class="section-title">${t(s.lang, "leaveDemoConfirmation")}</h2><p class="notice" role="note">${t(s.lang, "leaveDemoNotice")}</p>${detailGrid([
        [t(s.lang, "leaveRequestReference"), h(request.reference)],
        [t(s.lang, "identity"), h(person.name)],
        [t(s.lang, "employeeNumber"), h(person.number)],
        [t(s.lang, "leaveType"), typeName(type)],
        [t(s.lang, "leaveStartDate"), dateValue(request.startDate)],
        [t(s.lang, "leaveEndDate"), dateValue(request.endDate)],
        [t(s.lang, "leaveDays"), `${h(request.days)} ${t(s.lang, "days")}`],
        [t(s.lang, "leaveReason"), h(request.reason || t(s.lang, "noReasonProvided"))]
      ])}<div class="button-row">${button(t(s.lang, "dashboard"), "dashboard", "secondary")}${button(t(s.lang, "myLeaves"), "my-leaves")}${button(t(s.lang, "newLeaveRequest"), "new-leave-request")}</div>`;
    }
  }

  return heading + `<div class="form-column">${stepper}${card(content)}</div>`;
}
