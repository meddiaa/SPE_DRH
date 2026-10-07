import { t } from "../shared/i18n.js";
import { people, requestRef } from "../demo/data.js";
import { h, documentTypeLabel, pageHeading, card, format, documentRequestFeedback, recordCard, recordList } from "./components.js";

export function modulePreview(s) {
  const title = t(s.lang, s.page);
  let content = `<div class="notice">${t(s.lang, "sampleModuleText")}</div>`;
  if (s.page === "employees") {
    content += `<div class="table-wrap module-content"><table><thead><tr><th>${t(s.lang, "name")}</th><th>${t(s.lang, "reference")}</th><th>${t(s.lang, "direction")}</th><th>${t(s.lang, "status")}</th></tr></thead><tbody>${Object.values(people).map(p => `<tr><td data-label="${t(s.lang, "name")}">${h(p.name)}</td><td data-label="${t(s.lang, "reference")}">${h(p.number)}</td><td data-label="${t(s.lang, "direction")}">${h(p.direction)}</td><td data-label="${t(s.lang, "status")}">${t(s.lang, "active")}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (s.page === "history") {
    const events = s.requests.flatMap(r => r.history.map(item => ({ ...item, id: r.id }))).sort((a, b) => new Date(b.date) - new Date(a.date));
    content += `<ol class="timeline module-content">${events.slice(0, 8).map(e => `<li><strong>${t(s.lang, e.action)} · ${requestRef(e.id)}</strong><time>${format(s, e.date)} · ${h(e.actor)}</time></li>`).join("")}</ol>`;
  } else if (s.page === "documents") {
    const feedback = documentRequestFeedback(s);
    if (feedback) return pageHeading(title, t(s.lang, "sampleModule")) + card(content + feedback);
    const docs = s.requests.filter(r => r.status === "issued");
    content += recordList(docs.map(r => recordCard(s, {
      title: documentTypeLabel(s, r.type), status: r.status,
      metadata: [[t(s.lang, "reference"), requestRef(r.id)], [t(s.lang, "employee"), r.person?.name || "—"], [t(s.lang, "issuedOn"), r.issuedAt ? format(s, r.issuedAt) : "—"]]
    })));
  }
  return pageHeading(title, t(s.lang, "sampleModule")) + card(content);
}
