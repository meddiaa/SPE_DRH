import { t, dateText } from "../shared/i18n.js";
import { people, requestRef } from "../demo/data.js";
import { hasPermission } from "../app/access.js";
import { icon } from "./icons.js";

export const h = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
export const documentTypeLabel = (state, id) => state.documentCatalog.find(type => type.id === id)?.names[state.lang] || t(state.lang, id);
export const personFor = (s, key) => {
  if (key && typeof key === "object" && key.person) return {
    ...key.person,
    initials: key.person.name.split(/\s+/u).map(part => part[0]).slice(0, 2).join("").toUpperCase()
  };
  if (key !== "self" || s.role !== "employee") return people[key];
  if (s.presentationMode) return people.self;
  const profile = s.employeeProfile || {};
  const name = profile.name || s.user?.displayName || "?";
  return { name, number: profile.number || s.user?.employeeNumber || "?", direction: profile.direction || "?",
    initials: name.split(/\s+/u).map(part => part[0]).slice(0, 2).join("").toUpperCase() };
};
export const button = (label, action, modifier = "primary", extra = "") =>
  `<button type="button" class="button button--${modifier}" data-action="${action}" ${extra}>${label}</button>`;
export const dialogCloseButton = (s, action, disabled = false) =>
  `<button type="button" class="dialog-close" data-action="${action}" aria-label="${t(s.lang, "close")}" title="${t(s.lang, "close")}" ${disabled ? "disabled" : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19"/></svg></button>`;
export const pageHeading = (title, intro = "", action = "") =>
  `<div class="page-heading"><div><h1>${title}</h1>${intro ? `<p>${intro}</p>` : ""}</div>${action}</div>`;
export const card = (content, className = "") => `<section class="card ${className}">${content}</section>`;
export const listCard = (title, action, content) =>
  card(`<div class="card-heading"><h2>${title}</h2>${action}</div>${content}`);
export const stat = (value, label, color = "blue", action = "") =>
  `<${action ? "button type=\"button\"" : "div"} class="stat-card stat-card--${color}" ${action ? `data-action="${action}"` : ""}><span class="stat-card__value">${value}</span><span class="stat-card__label">${label}</span></${action ? "button" : "div"}>`;
export const pill = (s, lang) => `<span class="status-pill status--${h(s)}">${h(t(lang, s))}</span>`;
export const format = (s, value) => dateText(s.lang, value);

// Titles and metadata are plain text. Actions are trusted HTML from button().
export const recordCard = (s, { title, kind = "", status, metadata = [], actions = "", guidanceKind }) => `<li class="record-card"><div class="record-card__body"><div class="record-card__heading"><div>${kind ? `<span class="record-card__kind">${h(kind)}</span>` : ""}<h3><bdi>${h(title)}</bdi></h3></div></div>${metadata.length ? `<dl class="record-card__metadata">${metadata.map(([label, value]) => `<div><dt>${h(label)}</dt><dd><bdi>${h(value)}</bdi></dd></div>`).join("")}</dl>` : ""}${guidanceKind ? statusGuidance(s, status, guidanceKind) : ""}</div>${status || actions ? `<div class="record-card__controls">${status ? pill(status, s.lang) : ""}${actions ? `<div class="record-card__actions">${actions}</div>` : ""}</div>` : ""}</li>`;
export const recordList = items => `<ul class="record-list" role="list">${items.join("")}</ul>`;

export function documentRequestList(s, requests, employeeView) {
  const visible = employeeView ? requests.filter(r => r.employee === "self") : requests;
  if (!visible.length) return `<div class="empty-state"><strong>${t(s.lang, "noRequests")}</strong>${employeeView && hasPermission(s, "requests.create") ? button(t(s.lang, "requestDocument"), "new-request") : ""}</div>`;
  return recordList(visible.map(r => recordCard(s, {
    title: documentTypeLabel(s, r.type), kind: t(s.lang, "documentRequestKind"), status: r.status,
    metadata: [
      [t(s.lang, "reference"), requestRef(r.id)],
      ...(!employeeView ? [[t(s.lang, "employee"), personFor(s, r).name]] : []),
      [t(s.lang, "submittedOn"), format(s, r.created)],
      ...(!employeeView ? [[t(s.lang, "handler"), r.handler || t(s.lang, "unassigned")]] : [])
    ],
    guidanceKind: employeeView ? "document" : undefined,
    actions: button(t(s.lang, employeeView ? "viewRequest" : "open"), "open-request", "secondary", `data-id="${h(r.id)}"`)
  })));
}
export const detailGrid = items => `<dl class="detail-grid">${items.map(([label, value]) => `<div class="detail-item"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
export const personCard = (s, person) => card(`<div class="identity-card"><span class="avatar" aria-hidden="true">${h(person.initials)}</span><div><h2>${h(person.name)}</h2><p>${h(person.number)} · ${h(person.direction)}</p></div></div>`);

export const taskCard = (s, title, description, pictogram, action) => `<button type="button" class="task-card" data-action="${action}"><span class="task-card__icon">${icon(pictogram)}</span><span class="task-card__copy"><span class="task-card__title">${t(s.lang, title)}</span><span class="task-card__description">${t(s.lang, description)}</span></span>${icon("arrow")}</button>`;

export function documentRequestFeedback(s) {
  if (s.documentRequestsLoading) return `<p role="status">${t(s.lang, "loadingRequests")}</p>`;
  if (s.documentRequestsError) return `<div class="request-feedback"><p class="form-error" role="alert">${t(s.lang, s.documentRequestsError)}</p>${button(t(s.lang, "reload"), "reload-document-requests", "secondary")}</div>`;
  return "";
}

export const pageReturnButton = (s, page, disabled = false) => button(`${icon("back")}<span>${t(s.lang, page === "dashboard" ? "backToDashboard" : page === "careers" ? "careerBackToSections" : "backToList")}</span>`, "page-return", "return", `data-page="${page}" ${disabled ? "disabled" : ""}`);

export function formStepper(s, step, labels, { className = "", label = t(s.lang, "requestSteps"), summary } = {}) {
  const progress = summary ?? t(s.lang, "stepProgress").replace("{step}", step).replace("{total}", labels.length);
  return `<div class="request-progress"><p class="request-progress__summary" role="status">${h(progress)}</p><ol class="stepper ${h(className)}" role="list" aria-label="${h(label)}">${labels.map((text, index) => {
    const complete = step > index + 1;
    const current = step === index + 1;
    return `<li ${current ? 'aria-current="step"' : ""} class="${complete ? "is-complete" : ""}"><span class="stepper__number" aria-hidden="true">${complete ? icon("check") : index + 1}</span><span class="stepper__copy"><span class="stepper__label">${h(text)}</span><span class="stepper__state">${t(s.lang, complete ? "stepComplete" : current ? "stepCurrent" : "stepUpcoming")}</span></span></li>`;
  }).join("")}</ol></div>`;
}

export const requestStepper = (s, step, firstLabel) =>
  formStepper(s, step, [firstLabel, "review", "confirmation"].map(key => t(s.lang, key)));

export const requestLayout = (s, step, firstLabel, content) => `<div class="request-layout">${requestStepper(s, step, firstLabel)}${card(content, "request-card")}</div>`;

export function statusGuidance(s, status, kind = "document") {
  const key = {
    submitted: kind === "leave" ? "leavePendingHelp" : "documentPendingHelp",
    in_progress: "documentProcessingHelp",
    approved: kind === "leave" ? "leaveApprovedHelp" : "documentApprovedHelp",
    rejected: "requestRejectedHelp",
    issued: "documentIssuedHelp"
  }[status];
  return key ? `<p class="status-guidance">${t(s.lang, key)}</p>` : "";
}

export function requestPagination(s, kind) {
  const meta = kind === "user" ? s.accessUserPage : kind === "document" ? s.documentRequestPage : s.leaveRequestPage;
  if (!meta || meta.pageCount <= 1) return "";
  const busy = kind === "user" ? s.accessLoading : kind === "document" ? s.documentRequestsLoading : s.leaveRequestsLoading;
  const label = kind === "user" ? "users" : kind === "document" ? "documentRequests" : "leaveRequests";
  const extra = page => `data-kind="${kind}" data-page="${page}"`;
  return `<div class="pagination" aria-label="${h(t(s.lang, label))}">
    ${button(t(s.lang, "previous"), "request-page", "secondary", `${extra(meta.page - 1)} ${busy || meta.page <= 1 ? "disabled" : ""}`)}
    <span>${h(t(s.lang, label))} · <bdi dir="ltr">${meta.page} / ${meta.pageCount}</bdi></span>
    ${button(t(s.lang, "next"), "request-page", "primary", `${extra(meta.page + 1)} ${busy || meta.page >= meta.pageCount ? "disabled" : ""}`)}</div>`;
}
