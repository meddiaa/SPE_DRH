import { t } from "../../shared/i18n.js";
import { h, button, pageHeading, card, format, recordCard, recordList } from "../../ui/components.js";

export function activityView(s) {
  const heading = pageHeading(t(s.lang, "history"));
  if (s.activityLoading && !s.activity.length) return heading + card(`<p role="status">${t(s.lang, "checkingSession")}</p>`);
  if (s.activityError) return heading + card(`<p class="form-error" role="alert">${t(s.lang, s.activityError)}</p>${button(t(s.lang, "reload"), "reload-activity", "secondary")}`);
  if (!s.activity.length) return heading + card(`<div class="empty-state" role="status">${t(s.lang, "activityNoResults")}</div>`);

  const entries = recordList(s.activity.map(item => recordCard(s, {
    title: `${t(s.lang, "activityAction")}: ${item.action} · ${item.entityType}`,
    metadata: [
      ...(item.entityId === null ? [] : [[t(s.lang, "reference"), item.entityId]]),
      [t(s.lang, "activityActor"), item.actor],
      [t(s.lang, "receivedOn"), format(s, item.timestamp)]
    ]
  })));
  const pageCount = Math.max(1, s.activityPageCount || 1);
  const pager = `<nav class="button-row button-row--end" aria-label="${h(t(s.lang, "activityPagination"))}">
    ${button(t(s.lang, "previousPage"), "activity-page", "secondary", `data-page="${Math.max(1, s.activityPage - 1)}" ${s.activityPage <= 1 || s.activityLoading ? "disabled" : ""}`)}
    <span>${h(t(s.lang, "activityPageNumber").replace("{page}", s.activityPage).replace("{pages}", pageCount))}</span>
    ${button(t(s.lang, "nextPage"), "activity-page", "secondary", `data-page="${Math.min(pageCount, s.activityPage + 1)}" ${s.activityPage >= pageCount || s.activityLoading ? "disabled" : ""}`)}
  </nav>`;
  return heading + card(`${entries}${pager}`);
}
