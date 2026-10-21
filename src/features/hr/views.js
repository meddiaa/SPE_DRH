import { t } from "../../shared/i18n.js";
import { requestRef } from "../../demo/data.js";
import { h, personFor, pageHeading, card, stat, documentRequestList, documentRequestFeedback } from "../../ui/components.js";
import { hasPermission } from "../../app/access.js";
import { requestPagination } from "../../ui/components.js";

export function hrDashboard(s) {
  const count = (...statuses) => s.documentRequestsLoading || s.documentRequestsError ? "—" : s.documentRequestPage ?
    statuses.reduce((sum, status) => sum + (s.documentRequestPage.summary[status] || 0), 0) : s.requests.filter(r => statuses.includes(r.status)).length;
  if (!hasPermission(s, "requests.view")) return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro"));
  return pageHeading(t(s.lang, "hrWorkspaceTitle"), t(s.lang, "requestQueueIntro")) +
    `<div class="stat-grid">${stat(count("submitted"), t(s.lang, "newCount"), "institutional", "queue-submitted")}${stat(count("in_progress"), t(s.lang, "inProgressCount"), "blue", "queue-in_progress")}${stat(count("approved"), t(s.lang, "toIssue"), "green", "queue-approved")}${stat(count("issued", "rejected"), t(s.lang, "completed"), "neutral", "requests")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "queue")}</h2><button class="card-link" data-action="requests">${t(s.lang, "viewAll")}</button></div>${documentRequestFeedback(s) || documentRequestList(s, s.requests.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).sort((a, b) => b.id - a.id), false)}`, "card--list");
}

export function queue(s) {
  const term = s.search.trim().toLocaleLowerCase();
  const matches = s.requests.filter(r => s.documentRequestPage || (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${personFor(s, r).name}`.toLocaleLowerCase().includes(term)))
    .sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "requests"), t(s.lang, "requestQueueIntro")) +
    card(`<div class="filters"><div class="field field--search"><label for="queue-search">${t(s.lang, "search")}</label><input class="filter-input" id="queue-search" type="search" value="${h(s.search)}" placeholder="${t(s.lang, "searchHint")}"></div><div class="field"><label for="queue-status">${t(s.lang, "status")}</label><select id="queue-status" class="filter-input">${["all", "submitted", "in_progress", "approved", "rejected", "issued"].map(k => `<option value="${k}" ${s.filter === k ? "selected" : ""}>${t(s.lang, k === "all" ? "allStatuses" : k)}</option>`).join("")}</select></div></div><div id="queue-results">${documentRequestFeedback(s) || documentRequestList(s, matches, false)}${requestPagination(s, "document")}</div>`, "card--list");
}
