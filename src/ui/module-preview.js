import { t } from "../shared/i18n.js";
import { people, requestRef } from "../demo/data.js";
import { h, pageHeading, card, format } from "./components.js";

export function modulePreview(s) {
  const title = t(s.lang, s.page);
  let content = `<div class="notice">${t(s.lang, "sampleModuleText")}</div>`;
  if (s.page === "users" && s.role === "admin") {
    const users = [
      { name: "Administrator", username: "admin", role: "admin" },
      { name: "Agent RH", username: "rh@example.com", role: "hr" },
      { name: people.self.name, username: "employee@example.com", role: "employee" },
      ...s.registrationRequests.filter(r => r.status === "approved").map(r => ({
        name: `${r.firstName} ${r.lastName}`, username: r.email, role: "employee"
      }))
    ];
    content += `<div class="table-wrap module-content"><table><thead><tr><th>${t(s.lang, "name")}</th><th>${t(s.lang, "username")}</th><th>${t(s.lang, "role")}</th><th>${t(s.lang, "status")}</th></tr></thead><tbody>${users.map(user => `<tr><td data-label="${t(s.lang, "name")}">${h(user.name)}</td><td data-label="${t(s.lang, "username")}">${h(user.username)}</td><td data-label="${t(s.lang, "role")}">${t(s.lang, user.role)}</td><td data-label="${t(s.lang, "status")}">${t(s.lang, "active")}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (s.page === "employees") {
    content += `<div class="table-wrap module-content"><table><thead><tr><th>${t(s.lang, "name")}</th><th>${t(s.lang, "reference")}</th><th>${t(s.lang, "direction")}</th><th>${t(s.lang, "status")}</th></tr></thead><tbody>${Object.values(people).map(p => `<tr><td data-label="${t(s.lang, "name")}">${h(p.name)}</td><td data-label="${t(s.lang, "reference")}">${h(p.number)}</td><td data-label="${t(s.lang, "direction")}">${h(p.direction)}</td><td data-label="${t(s.lang, "status")}">${t(s.lang, "active")}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (s.page === "history") {
    const events = s.requests.flatMap(r => r.history.map(item => ({ ...item, id: r.id }))).sort((a, b) => new Date(b.date) - new Date(a.date));
    content += `<ol class="timeline module-content">${events.slice(0, 8).map(e => `<li><strong>${t(s.lang, e.action)} · ${requestRef(e.id)}</strong><time>${format(s, e.date)} · ${h(e.actor)}</time></li>`).join("")}</ol>`;
  } else if (s.page === "documents") {
    const docs = s.requests.filter(r => r.status === "issued");
    content += `<ul class="module-list">${docs.map(r => `<li><span>${t(s.lang, r.type)} · ${h(people[r.employee].name)}</span><span>${requestRef(r.id)}</span></li>`).join("")}</ul>`;
  } else if (s.page === "permissions") {
    content += `<div class="permission-list module-content">${["employee", "hr", "admin"].map(k => `<div class="permission-row"><strong>${t(s.lang, k)}</strong><span>${k === "employee" ? t(s.lang, "myRequests") : k === "hr" ? t(s.lang, "requests") : t(s.lang, "users")}</span></div>`).join("")}</div>`;
  }
  return pageHeading(title, t(s.lang, "sampleModule")) + card(content);
}
