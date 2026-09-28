import { t } from "../../shared/i18n.js";
import { people, requestRef } from "../../demo/data.js";
import { h, documentTypeLabel, personFor, button, pageHeading, card, stat, pill, format, requestTable, detailGrid, personCard } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";

export function employeeDashboard(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  return pageHeading(`${t(s.lang, "welcome")}, ${h(s.user?.displayName || people.self.name)}`, t(s.lang, "employeeIntro")) +
    (hasPermission(s, "requests.create") ? `<section class="hero-card"><div><h2>${t(s.lang, "requestDocument")}</h2><p>${t(s.lang, "howItWorks")}</p></div>${button(t(s.lang, "newRequest"), "new-request")}</section>` : "") +
    (hasPermission(s, "requests.view_own") ? `<div class="stat-grid stat-grid--after-hero">${stat(own.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).length, t(s.lang, "pending"), "blue", "my-requests")}${stat(own.filter(r => r.status === "rejected").length, t(s.lang, "attention"), "red", "my-requests")}${stat(own.filter(r => r.status === "issued").length, t(s.lang, "issuedCount"), "green", "my-documents")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "recentRequests")}</h2><button class="card-link" data-action="my-requests">${t(s.lang, "viewAll")}</button></div>${requestTable(s, own.slice(0, 3), true)}`) : "");
}

export function requestForm(s) {
  const person = personFor(s, "self");
  const step = s.step;
  const steps = ["chooseDocument", "review", "confirmation"];
  const heading = pageHeading(t(s.lang, "newRequest"), step === 1 ? t(s.lang, "selectType") : "");
  const stepper = `<ol class="stepper">${steps.map((key, i) => `<li ${step === i + 1 ? 'aria-current="step"' : ""} class="${step > i + 1 ? "is-complete" : ""}"><span class="stepper__number">${i + 1}</span>${t(s.lang, key)}</li>`).join("")}</ol>`;
  let content;
  if (step === 1) {
    const choices = s.catalogLoading ? `<p role="status">${t(s.lang, "checkingSession")}</p>` :
      s.catalogError ? `<p class="form-error" role="alert">${t(s.lang, s.catalogError)}</p>${button(t(s.lang, "reload"), "reload-catalog", "secondary")}` :
      s.documentCatalog.some(type => type.active !== false) ? `<div class="choice-list">${s.documentCatalog.filter(type => type.active !== false).map(type => `<label class="choice-option"><input type="radio" name="documentType" value="${h(type.id)}" ${s.formType === type.id ? "checked" : ""}><span><strong>${h(documentTypeLabel(s, type.id))}</strong></span></label>`).join("")}</div>` : `<div class="empty-state">${t(s.lang, "noCatalogTypes")}</div>`;
    content = `<h2 class="section-title">${t(s.lang, "chooseDocument")}</h2>${choices}${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "missingType")}</p>` : ""}${!s.catalogLoading && !s.catalogError && s.documentCatalog.some(type => type.active !== false) ? `<div class="button-row button-row--end">${button(t(s.lang, "next"), "request-next")}</div>` : ""}`;
  } else if (step === 2) {
    content = `<h2 class="section-title">${t(s.lang, "review")}</h2>${detailGrid([
      [t(s.lang, "identity"), h(person.name)],
      [t(s.lang, "direction"), h(person.direction)],
      [t(s.lang, "documentType"), h(documentTypeLabel(s, s.formType))]
    ])}<div class="button-row">${button(t(s.lang, "back"), "request-back", "secondary")}${button(t(s.lang, "submit"), "request-submit")}</div>`;
  } else {
    content = `<h2 class="section-title">${t(s.lang, "requestSent")}</h2><p>${t(s.lang, "requestSentText")}</p>${detailGrid([
      [t(s.lang, "reference"), requestRef(s.createdId)],
      [t(s.lang, "submittedOn"), format(s, new Date())]
    ])}<div class="button-row">${button(t(s.lang, "myRequests"), "my-requests")}</div>`;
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
