import { t, dateText } from "../shared/i18n.js";
import { people, requestRef } from "../demo/data.js";
import { hasPermission } from "../app/access.js";

export const h = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
export const documentTypeLabel = (state, id) => state.documentCatalog.find(type => type.id === id)?.names[state.lang] || t(state.lang, id);
export const personFor = (s, key) => {
  if (key && typeof key === "object" && key.person) return {
    ...key.person,
    initials: key.person.name.split(/\s+/u).map(part => part[0]).slice(0, 2).join("").toUpperCase()
  };
  if (key !== "self" || s.role !== "employee" || s.user?.username === "employee@example.com") return people[key];
  const name = s.user?.displayName || s.user?.username || "—";
  return {
    name,
    number: s.user?.employeeNumber || "—",
    direction: "—",
    initials: name.split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase()
  };
};
export const button = (label, action, modifier = "primary", extra = "") =>
  `<button type="button" class="button button--${modifier}" data-action="${action}" ${extra}>${label}</button>`;
export const dialogCloseButton = (s, action, disabled = false) =>
  `<button type="button" class="dialog-close" data-action="${action}" aria-label="${t(s.lang, "close")}" title="${t(s.lang, "close")}" ${disabled ? "disabled" : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19"/></svg></button>`;
export const pageHeading = (title, intro = "", action = "") =>
  `<div class="page-heading"><div><h1>${title}</h1>${intro ? `<p>${intro}</p>` : ""}</div>${action}</div>`;
export const card = (content, className = "") => `<section class="card ${className}">${content}</section>`;
export const stat = (value, label, color = "blue", action = "") =>
  `<${action ? "button type=\"button\"" : "div"} class="stat-card stat-card--${color}" ${action ? `data-action="${action}"` : ""}><span class="stat-card__value">${value}</span><span class="stat-card__label">${label}</span></${action ? "button" : "div"}>`;
export const pill = (s, lang) => `<span class="status-pill status--${s}">${t(lang, s)}</span>`;
export const format = (s, value) => dateText(s.lang, value);
const requestRows = (s, requests, employeeView) => requests.map(r => {
  const cells = [
    [t(s.lang, "reference"), `<span class="table-reference">${requestRef(r.id)}</span>`],
    ...(!employeeView ? [[t(s.lang, "employee"), h(personFor(s, r).name)]] : []),
    [t(s.lang, "documentType"), h(documentTypeLabel(s, r.type))],
    [t(s.lang, "submittedOn"), format(s, r.created)],
    [t(s.lang, "status"), pill(r.status, s.lang)],
    ...(!employeeView ? [[t(s.lang, "handler"), h(r.handler || t(s.lang, "unassigned"))]] : []),
    [t(s.lang, "action"), `<button type="button" class="text-button" data-action="open-request" data-id="${r.id}">${t(s.lang, employeeView ? "view" : "open")}</button>`]
  ];
  return `<tr>${cells.map(([label, value]) => `<td data-label="${h(label)}">${value}</td>`).join("")}</tr>`;
}).join("");
export const requestTable = (s, requests, employeeView) => {
  if (!requests.length) return `<div class="empty-state"><strong>${t(s.lang, "noRequests")}</strong>${employeeView && hasPermission(s, "requests.create") ? button(t(s.lang, "requestDocument"), "new-request") : ""}</div>`;
  const columns = ["reference", ...(!employeeView ? ["employee"] : []), "documentType", "submittedOn", "status", ...(!employeeView ? ["handler"] : []), "action"];
  return `<div class="table-wrap"><table><thead><tr>${columns.map(k => `<th scope="col">${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${requestRows(s, requests, employeeView)}</tbody></table></div>`;
};
export const detailGrid = items => `<dl class="detail-grid">${items.map(([label, value]) => `<div class="detail-item"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
export const personCard = (s, person) => card(`<div class="identity-card"><span class="avatar" aria-hidden="true">${h(person.initials)}</span><div><h2>${h(person.name)}</h2><p>${h(person.number)} · ${h(person.direction)}</p></div></div>`);
