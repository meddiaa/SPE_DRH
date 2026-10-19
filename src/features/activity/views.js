import { t } from "../../shared/i18n.js";
import { h, button, pageHeading, card, recordCard, recordList } from "../../ui/components.js";
import { activityActionLabel, activityEntityLabel, activityLabel as label } from "./labels.js";

function activityTimestamp(lang, value) {
  return new Intl.DateTimeFormat({ fr: "fr-DZ", en: "en-GB", ar: "ar-DZ" }[lang], {
    year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    timeZone: "Africa/Algiers"
  }).format(new Date(value));
}

export function activityView(s) {
  const heading = pageHeading(t(s.lang, "history"));
  const filters = s.role === "admin" && !s.presentationMode ? `<form id="activity-search-form" class="filters"><div class="field field--search"><label for="activity-search">${h(label(s.lang, "search"))}</label><input class="filter-input" id="activity-search" name="search" type="search" maxlength="100" value="${h(s.activityFilters?.q || "")}" autocomplete="off"></div>
    <div class="field"><label for="activity-action">${h(label(s.lang, "action"))}</label><select class="filter-input" id="activity-action" name="action"><option value="">${h(label(s.lang, "allActions"))}</option>${["LOGIN", "LOGOUT", "CREATE", "READ", "UPDATE", "DELETE", "APPROVE", "REJECT", "GENERATE_DOCUMENT", "OTHER"].map(a => `<option value="${a}" ${s.activityFilters?.action === a ? "selected" : ""}>${h(activityActionLabel(s.lang, a))}</option>`).join("")}</select></div>
    <div class="field"><label for="activity-from">${h(label(s.lang, "from"))}</label><input class="filter-input" id="activity-from" name="from" type="date" value="${h(s.activityFilters?.from || "")}"></div><div class="field"><label for="activity-to">${h(label(s.lang, "to"))}</label><input class="filter-input" id="activity-to" name="to" type="date" value="${h(s.activityFilters?.to || "")}"></div>
    <div class="field"><label for="activity-status">${h(label(s.lang, "outcome"))}</label><select class="filter-input" id="activity-status" name="status"><option value="">${h(label(s.lang, "allOutcomes"))}</option><option value="SUCCESS" ${s.activityFilters?.status === "SUCCESS" ? "selected" : ""}>${h(label(s.lang, "success"))}</option><option value="FAILED" ${s.activityFilters?.status === "FAILED" ? "selected" : ""}>${h(label(s.lang, "failed"))}</option></select></div>
    <button class="button button--secondary" type="submit">${h(label(s.lang, "activityFilter"))}</button></form>` : "";
  if (s.activityLoading && !s.activity.length) return heading + card(filters + `<p role="status">${t(s.lang, "checkingSession")}</p>`);
  if (s.activityError) return heading + card(filters + `<p class="form-error" role="alert">${t(s.lang, s.activityError)}</p>${button(t(s.lang, "reload"), "reload-activity", "secondary")}`);
  if (!s.activity.length) return heading + card(filters + `<div class="empty-state" role="status">${t(s.lang, "activityNoResults")}</div>`);

  const entries = recordList(s.activity.map(item => recordCard(s, {
    title: `${activityActionLabel(s.lang, item.action)} · ${activityEntityLabel(s.lang, item.entityType)}`,
    metadata: [
      ...(item.entityId === null ? [] : [[t(s.lang, "reference"), item.entityId]]),
      [t(s.lang, "activityActor"), item.actor],
      ...(item.actorId === null ? [] : [[label(s.lang, "actorId"), item.actorId]]),
      ...(item.actorUsername ? [[label(s.lang, "actorUsername"), item.actorUsername]] : []),
      [t(s.lang, "receivedOn"), activityTimestamp(s.lang, item.timestamp)],
      [label(s.lang, "activityResult"), label(s.lang, item.outcome === "FAILED" ? "failed" : "success")]
    ]
  })));
  const pageCount = Math.max(1, s.activityPageCount || 1);
  const pager = `<nav class="button-row button-row--end" aria-label="${h(t(s.lang, "activityPagination"))}">
    ${button(t(s.lang, "previousPage"), "activity-page", "secondary", `data-page="${Math.max(1, s.activityPage - 1)}" ${s.activityPage <= 1 || s.activityLoading ? "disabled" : ""}`)}
    <span>${h(t(s.lang, "activityPageNumber").replace("{page}", s.activityPage).replace("{pages}", pageCount))}</span>
    ${button(t(s.lang, "nextPage"), "activity-page", "secondary", `data-page="${Math.min(pageCount, s.activityPage + 1)}" ${s.activityPage >= pageCount || s.activityLoading ? "disabled" : ""}`)}
  </nav>`;
  return heading + card(`${filters}${entries}${pager}`);
}
