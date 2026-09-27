import { t, dateText } from "./i18n.js";
import { people, documentTypes, requestRef } from "./data.js";

const nav = {
  employee: ["dashboard", "newRequest", "myRequests", "myDocuments", "profile", "help"],
  hr: ["dashboard", "requests", "employees", "documents", "leave", "careers", "payroll", "history"],
  admin: ["dashboard", "accountRequests", "users", "permissions", "history", "help"]
};
const h = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const personFor = (s, key) => {
  if (key !== "self" || s.role !== "employee" || s.user?.username === "employee@example.com") return people[key];
  const name = s.user?.displayName || s.user?.username || "—";
  return {
    name,
    number: s.user?.employeeNumber || "—",
    direction: "—",
    initials: name.split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase()
  };
};
const button = (label, action, modifier = "primary", extra = "") =>
  `<button type="button" class="button button--${modifier}" data-action="${action}" ${extra}>${label}</button>`;
const pageHeading = (title, intro = "", action = "") =>
  `<div class="page-heading"><div><h1>${title}</h1>${intro ? `<p>${intro}</p>` : ""}</div>${action}</div>`;
const card = (content, className = "") => `<section class="card ${className}">${content}</section>`;
const stat = (value, label, color = "blue", action = "") =>
  `<${action ? "button type=\"button\"" : "div"} class="stat-card stat-card--${color}" ${action ? `data-action="${action}"` : ""}><span class="stat-card__value">${value}</span><span class="stat-card__label">${label}</span></${action ? "button" : "div"}>`;
const pill = (s, lang) => `<span class="status-pill status--${s}">${t(lang, s)}</span>`;
const format = (s, value) => dateText(s.lang, value);
const requestRows = (s, requests, employeeView) => requests.map(r => {
  const cells = [
    [t(s.lang, "reference"), `<span class="table-reference">${requestRef(r.id)}</span>`],
    ...(!employeeView ? [[t(s.lang, "employee"), h(personFor(s, r.employee).name)]] : []),
    [t(s.lang, "documentType"), t(s.lang, r.type)],
    [t(s.lang, "submittedOn"), format(s, r.created)],
    [t(s.lang, "status"), pill(r.status, s.lang)],
    ...(!employeeView ? [[t(s.lang, "handler"), h(r.handler || t(s.lang, "unassigned"))]] : []),
    [t(s.lang, "action"), `<button type="button" class="text-button" data-action="open-request" data-id="${r.id}">${t(s.lang, employeeView ? "view" : "open")}</button>`]
  ];
  return `<tr>${cells.map(([label, value]) => `<td data-label="${h(label)}">${value}</td>`).join("")}</tr>`;
}).join("");
const requestTable = (s, requests, employeeView) => {
  if (!requests.length) return `<div class="empty-state"><strong>${t(s.lang, "noRequests")}</strong>${employeeView ? button(t(s.lang, "requestDocument"), "new-request") : ""}</div>`;
  const columns = ["reference", ...(!employeeView ? ["employee"] : []), "documentType", "submittedOn", "status", ...(!employeeView ? ["handler"] : []), "action"];
  return `<div class="table-wrap"><table><thead><tr>${columns.map(k => `<th scope="col">${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${requestRows(s, requests, employeeView)}</tbody></table></div>`;
};
const detailGrid = items => `<dl class="detail-grid">${items.map(([label, value]) => `<div class="detail-item"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
const personCard = (s, person) => card(`<div class="identity-card"><span class="avatar" aria-hidden="true">${h(person.initials)}</span><div><h2>${h(person.name)}</h2><p>${h(person.number)} · ${h(person.direction)}</p></div></div>`);

function employeeDashboard(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  return pageHeading(`${t(s.lang, "welcome")}, ${h(s.user?.displayName || people.self.name)}`, t(s.lang, "employeeIntro")) +
    `<section class="hero-card"><div><h2>${t(s.lang, "requestDocument")}</h2><p>${t(s.lang, "howItWorks")}</p></div>${button(t(s.lang, "newRequest"), "new-request")}</section>` +
    `<div class="stat-grid stat-grid--after-hero">${stat(own.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).length, t(s.lang, "pending"), "blue", "my-requests")}${stat(own.filter(r => r.status === "rejected").length, t(s.lang, "attention"), "red", "my-requests")}${stat(own.filter(r => r.status === "issued").length, t(s.lang, "issuedCount"), "green", "my-documents")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "recentRequests")}</h2><button class="card-link" data-action="my-requests">${t(s.lang, "viewAll")}</button></div>${requestTable(s, own.slice(0, 3), true)}`);
}

function requestForm(s) {
  const person = personFor(s, "self");
  const step = s.step;
  const steps = ["chooseDocument", "review", "confirmation"];
  const heading = pageHeading(t(s.lang, "newRequest"), step === 1 ? t(s.lang, "selectType") : "");
  const stepper = `<ol class="stepper">${steps.map((key, i) => `<li ${step === i + 1 ? 'aria-current="step"' : ""} class="${step > i + 1 ? "is-complete" : ""}"><span class="stepper__number">${i + 1}</span>${t(s.lang, key)}</li>`).join("")}</ol>`;
  let content;
  if (step === 1) {
    content = `<h2 class="section-title">${t(s.lang, "chooseDocument")}</h2><div class="choice-list">${documentTypes.map(type => `<label class="choice-option"><input type="radio" name="documentType" value="${type}" ${s.formType === type ? "checked" : ""}><span><strong>${t(s.lang, type)}</strong></span></label>`).join("")}</div>${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "missingType")}</p>` : ""}<div class="button-row button-row--end">${button(t(s.lang, "next"), "request-next")}</div>`;
  } else if (step === 2) {
    content = `<h2 class="section-title">${t(s.lang, "review")}</h2>${detailGrid([
      [t(s.lang, "identity"), h(person.name)],
      [t(s.lang, "direction"), h(person.direction)],
      [t(s.lang, "documentType"), t(s.lang, s.formType)]
    ])}<div class="button-row">${button(t(s.lang, "back"), "request-back", "secondary")}${button(t(s.lang, "submit"), "request-submit")}</div>`;
  } else {
    content = `<h2 class="section-title">${t(s.lang, "requestSent")}</h2><p>${t(s.lang, "requestSentText")}</p>${detailGrid([
      [t(s.lang, "reference"), requestRef(s.createdId)],
      [t(s.lang, "submittedOn"), format(s, new Date())]
    ])}<div class="button-row">${button(t(s.lang, "myRequests"), "my-requests")}</div>`;
  }
  return heading + `<div class="form-column">${stepper}${card(content)}</div>`;
}

function myRequests(s) {
  const own = s.requests.filter(r => r.employee === "self").sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "myRequests"), "", button(t(s.lang, "newRequest"), "new-request")) + card(requestTable(s, own, true));
}

function myDocuments(s) {
  const docs = s.requests.filter(r => r.employee === "self" && r.status === "issued");
  return pageHeading(t(s.lang, "myDocuments")) + card(docs.length ? `<div class="table-wrap"><table><thead><tr>${["reference", "documentType", "submittedOn", "action"].map(k => `<th>${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${docs.map(r => `<tr><td data-label="${t(s.lang, "reference")}">${requestRef(r.id)}</td><td data-label="${t(s.lang, "documentType")}">${t(s.lang, r.type)}</td><td data-label="${t(s.lang, "submittedOn")}">${format(s, r.issuedAt || r.created)}</td><td data-label="${t(s.lang, "action")}">${button(t(s.lang, "download"), "download", "secondary", `data-id="${r.id}"`)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">${t(s.lang, "noDocuments")}</div>`);
}

function hrDashboard(s) {
  const count = status => s.requests.filter(r => r.status === status).length;
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "requestQueueIntro")) +
    `<div class="stat-grid">${stat(count("submitted"), t(s.lang, "newCount"), "red", "queue-submitted")}${stat(count("in_progress"), t(s.lang, "inProgressCount"), "blue", "queue-in_progress")}${stat(count("approved"), t(s.lang, "toIssue"), "green", "queue-approved")}${stat(count("issued") + count("rejected"), t(s.lang, "completed"), "neutral", "requests")}</div>` +
    card(`<div class="card-heading"><h2>${t(s.lang, "queue")}</h2><button class="card-link" data-action="requests">${t(s.lang, "viewAll")}</button></div>${requestTable(s, s.requests.filter(r => ["submitted", "in_progress", "approved"].includes(r.status)).sort((a, b) => b.id - a.id), false)}`);
}

function queue(s) {
  const term = s.search.trim().toLocaleLowerCase();
  const matches = s.requests.filter(r => (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${personFor(s, r.employee).name}`.toLocaleLowerCase().includes(term)))
    .sort((a, b) => b.id - a.id);
  return pageHeading(t(s.lang, "requests"), t(s.lang, "requestQueueIntro")) +
    card(`<div class="filters"><div class="field field--search"><label for="queue-search">${t(s.lang, "search")}</label><input class="filter-input" id="queue-search" type="search" value="${h(s.search)}" placeholder="${t(s.lang, "searchHint")}"></div><div class="field"><label for="queue-status">${t(s.lang, "status")}</label><select id="queue-status" class="filter-input">${["all", "submitted", "in_progress", "approved", "rejected", "issued"].map(k => `<option value="${k}" ${s.filter === k ? "selected" : ""}>${t(s.lang, k === "all" ? "allStatuses" : k)}</option>`).join("")}</select></div></div><div id="queue-results">${requestTable(s, matches, false)}</div>`);
}

function requestDetail(s) {
  const r = s.requests.find(item => item.id === s.selectedId);
  if (!r || (s.role === "employee" && r.employee !== "self")) return myRequests(s);
  const person = personFor(s, r.employee);
  const labels = [
    [t(s.lang, "reference"), requestRef(r.id)],
    [t(s.lang, "documentType"), t(s.lang, r.type)],
    [t(s.lang, "identity"), h(person.name)],
    [t(s.lang, "direction"), h(person.direction)],
    [t(s.lang, "submittedOn"), format(s, r.created)],
    [t(s.lang, "handler"), h(r.handler || t(s.lang, "unassigned"))]
  ];
  const backAction = s.role === "employee" ? "my-requests" : "requests";
  const timeline = `<ol class="timeline">${r.history.map(entry => `<li><strong>${t(s.lang, entry.action)}</strong><time>${format(s, entry.date)} · ${h(entry.actor)}</time>${entry.reason ? `<small>${h(entry.reason)}</small>` : ""}</li>`).join("")}</ol>`;
  const actions = s.role === "hr" ? processingPanel(s, r) :
    r.status === "issued" ? `<div class="button-row">${button(t(s.lang, "download"), "download", "primary", `data-id="${r.id}"`)}</div>` : "";
  return `<div class="breadcrumbs"><button type="button" data-action="${backAction}">${t(s.lang, backAction === "requests" ? "requests" : "myRequests")}</button><span>›</span>${requestRef(r.id)}</div>` +
    pageHeading(t(s.lang, "requestDetail"), pill(r.status, s.lang)) +
    `<div class="layout-two">${card(`<h2 class="section-title">${t(s.lang, "requestInfo")}</h2>${detailGrid(labels)}${actions}`)}${card(`<h2 class="section-title">${t(s.lang, "progress")}</h2>${timeline}`)}</div>`;
}

function processingPanel(s, r) {
  const controls = {
    submitted: button(t(s.lang, "take"), "take") + button(t(s.lang, "reject"), "show-reject", "danger"),
    in_progress: button(t(s.lang, "approve"), "approve", "success") + button(t(s.lang, "reject"), "show-reject", "danger"),
    approved: button(t(s.lang, "issue"), "show-issue", "success")
  }[r.status] || "";
  const confirm = s.confirmAction === "reject" ? `<div class="processing-panel"><h3>${t(s.lang, "confirmReject")}</h3><div class="field"><label for="reject-reason">${t(s.lang, "reason")} <span class="required-mark">*</span></label><textarea id="reject-reason" maxlength="500">${h(s.rejectReason)}</textarea></div>${s.formError ? `<p class="form-error" role="alert">${t(s.lang, "reasonRequired")}</p>` : ""}<div class="button-row">${button(t(s.lang, "confirmReject"), "confirm-reject", "danger")}${button(t(s.lang, "cancel"), "cancel-confirm", "secondary")}</div></div>` :
    s.confirmAction === "issue" ? `<div class="processing-panel"><h3>${t(s.lang, "confirmIssue")}</h3><p>${t(s.lang, r.type)} · ${h(personFor(s, r.employee).name)} · ${requestRef(r.id)}</p><div class="button-row">${button(t(s.lang, "confirmIssue"), "confirm-issue", "success")}${button(t(s.lang, "cancel"), "cancel-confirm", "secondary")}</div></div>` : "";
  return controls ? `<div class="button-row">${controls}</div>${confirm}` : r.status === "issued" ? `<div class="message-box message-box--success">${t(s.lang, "issuedNote")}</div>` : "";
}

function profile(s) {
  const person = personFor(s, "self");
  return pageHeading(t(s.lang, "profile")) + `<div class="layout-stack">${personCard(s, person)}${card(detailGrid([
    [t(s.lang, "name"), h(person.name)], [t(s.lang, "reference"), h(person.number)],
    [t(s.lang, "direction"), h(person.direction)]
  ]))}</div>`;
}

function modulePreview(s) {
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

function adminDashboard(s) {
  const pendingCount = s.registrationLoading ? "…" : s.registrationRequests.filter(r => r.status === "pending").length;
  const accountCount = s.registrationLoading ? "…" : 3 + s.registrationRequests.filter(r => r.status === "approved").length;
  return pageHeading(t(s.lang, "dashboard"), t(s.lang, "sampleModuleText")) +
    `<div class="stat-grid">${stat(pendingCount, t(s.lang, "accountRequests"), "red", "account-requests")}${stat(accountCount, t(s.lang, "users"), "blue", "users")}${stat(3, t(s.lang, "permissions"), "neutral", "permissions")}${stat(s.requests.reduce((n, r) => n + r.history.length, 0), t(s.lang, "history"), "neutral", "history")}</div>` +
    card(`<h2 class="section-title">${t(s.lang, "permissions")}</h2><div class="permission-list">${["employee", "hr", "admin"].map(k => `<div class="permission-row"><strong>${t(s.lang, k)}</strong><span>${k === "employee" ? t(s.lang, "myRequests") : k === "hr" ? t(s.lang, "requests") : t(s.lang, "users")}</span></div>`).join("")}</div>`);
}

function accountRequests(s) {
  let content;
  if (s.registrationLoading) {
    content = `<p role="status">${t(s.lang, "checkingSession")}</p>`;
  } else if (s.registrationError) {
    content = `<p class="form-error" role="alert">${t(s.lang, s.registrationError)}</p>${button(t(s.lang, "reload"), "reload-account-requests", "secondary")}`;
  } else if (!s.registrationRequests.length) {
    content = `<div class="empty-state">${t(s.lang, "noAccountRequests")}</div>`;
  } else {
    const items = [...s.registrationRequests].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    content = `<div class="table-wrap"><table><thead><tr>${["applicant", "employeeNumber", "email", "receivedOn", "status", "action"].map(k => `<th scope="col">${t(s.lang, k)}</th>`).join("")}</tr></thead><tbody>${items.map(r => `<tr>
      <td data-label="${t(s.lang, "applicant")}">${h(r.firstName)} ${h(r.lastName)}</td>
      <td data-label="${t(s.lang, "employeeNumber")}">${h(r.employeeNumber)}</td>
      <td data-label="${t(s.lang, "email")}">${h(r.email)}</td>
      <td data-label="${t(s.lang, "receivedOn")}">${format(s, r.submittedAt)}</td>
      <td data-label="${t(s.lang, "status")}">${pill(r.status, s.lang)}</td>
      <td data-label="${t(s.lang, "action")}"><button type="button" class="text-button" data-action="open-account-request" data-id="${h(r.requestId)}">${t(s.lang, "reviewApplication")}</button></td>
    </tr>`).join("")}</tbody></table></div>`;
  }
  return pageHeading(t(s.lang, "accountRequests"), t(s.lang, "accountRequestsIntro"), button(t(s.lang, "reload"), "reload-account-requests", "secondary")) + card(content);
}

function accountRequestDetail(s) {
  const r = s.registrationRequests.find(item => item.requestId === s.selectedRegistrationId);
  if (!r) return accountRequests(s);
  const fields = [
    [t(s.lang, "requestReference"), h(r.requestId)],
    [t(s.lang, "status"), pill(r.status, s.lang)],
    [t(s.lang, "employeeNumber"), h(r.employeeNumber)],
    [t(s.lang, "receivedOn"), format(s, r.submittedAt)],
    [t(s.lang, "firstName"), h(r.firstName)],
    [t(s.lang, "lastName"), h(r.lastName)],
    [t(s.lang, "dateOfBirth"), h(r.dateOfBirth)],
    [t(s.lang, "email"), h(r.email)],
    [t(s.lang, "phone"), h(r.phone || "—")]
  ];
  const confirmation = s.registrationConfirmAction === "approve" ? `<div class="processing-panel">
    <h3>${t(s.lang, "confirmApproveAccount")}</h3>
    <label class="choice-option"><input type="checkbox" id="identity-verified"><span><strong>${t(s.lang, "verifiedIdentity")}</strong></span></label>
    ${s.registrationVerificationError ? `<p class="form-error" role="alert">${t(s.lang, "verificationRequired")}</p>` : ""}
    <div class="button-row">${button(t(s.lang, "confirmApproveAccount"), "confirm-approve-account", "success")}${button(t(s.lang, "cancel"), "cancel-account-review", "secondary")}</div>
  </div>` : s.registrationConfirmAction === "reject" ? `<div class="processing-panel"><h3>${t(s.lang, "confirmRejectAccount")}</h3><div class="button-row">${button(t(s.lang, "confirmRejectAccount"), "confirm-reject-account", "danger")}${button(t(s.lang, "cancel"), "cancel-account-review", "secondary")}</div></div>` : "";
  return `<div class="breadcrumbs"><button type="button" data-action="account-requests">${t(s.lang, "accountRequests")}</button><span>›</span>${h(r.requestId)}</div>` +
    pageHeading(t(s.lang, "accountRequestDetails")) +
    card(`<p class="section-note">${t(s.lang, "accountRequestsIntro")}</p>${detailGrid(fields)}
      ${r.status === "pending" ? `<div class="button-row">${button(t(s.lang, "approveAccount"), "show-approve-account", "success")}${button(t(s.lang, "rejectAccount"), "show-reject-account", "danger")}</div>` : ""}
      ${confirmation}
      ${s.registrationError ? `<p class="form-error module-content" role="alert">${t(s.lang, s.registrationError)}</p>` : ""}`);
}

function login(s) {
  return `<div class="login-layout">${card(`
    <div class="login-heading"><h1>${t(s.lang, "signIn")}</h1><p>${t(s.lang, "loginIntro")}</p></div>
    <form id="login-form"><div class="notice">${t(s.lang, "demoLogin")}</div>
    <div class="field module-content"><label for="username">${t(s.lang, "username")}</label><input id="username" name="username" autocomplete="username" required></div>
    <div class="field"><label for="password">${t(s.lang, "password")}</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
    ${s.formError || s.authError ? `<p class="form-error" role="alert">${t(s.lang, s.authError || "loginError")}</p>` : ""}
    <div class="button-row"><button class="button button--primary" type="submit">${t(s.lang, "signIn")}</button><button class="button button--secondary" type="button" data-action="help">${t(s.lang, "help")}</button></div>
    <div class="login-register"><span>${t(s.lang, "noAccount")}</span><button type="button" class="text-button" data-action="create-account">${t(s.lang, "createAccount")}</button></div>
    </form>`, "login-card")}</div>`;
}

function registrationForm(s) {
  const draft = s.registrationDraft || {};
  const field = (key, type, autocomplete, maxLength, optional = false) =>
    `<div class="field"><label for="reg-${key}">${t(s.lang, key)}${optional ? "" : ' <span class="required-mark">*</span>'}</label><input id="reg-${key}" name="${key}" type="${type}" autocomplete="${autocomplete}" maxlength="${maxLength}" value="${h(draft[key] || "")}" ${optional ? "" : "required"}></div>`;
  return `<div class="registration-layout">${card(`
    <div class="login-heading"><h1>${t(s.lang, "createAccount")}</h1><p>${t(s.lang, "accountRequestIntro")}</p></div>
    <div class="notice">${t(s.lang, "registrationDemoNotice")}</div>
    <form id="registration-form" class="module-content">
      <div class="form-grid">
        ${field("employeeNumber", "text", "off", 50)}
        ${field("dateOfBirth", "date", "bday", 10)}
        ${field("firstName", "text", "given-name", 100)}
        ${field("lastName", "text", "family-name", 100)}
        ${field("email", "email", "email", 100)}
        ${field("phone", "tel", "tel", 50, true)}
      </div>
      <p class="help-text">${t(s.lang, "emailAsUsername")}</p>
      <div class="form-grid module-content">
        <div class="field"><label for="reg-password">${t(s.lang, "password")} <span class="required-mark">*</span></label><input id="reg-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required><p class="help-text">${t(s.lang, "passwordHelp")}</p></div>
        <div class="field"><label for="reg-confirmPassword">${t(s.lang, "confirmPassword")} <span class="required-mark">*</span></label><input id="reg-confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div>
      </div>
      ${s.registrationError ? `<p class="form-error" role="alert">${t(s.lang, s.registrationError)}</p>` : ""}
      <div class="button-row">${button(t(s.lang, "backToLogin"), "login", "secondary")}<button type="submit" class="button button--primary">${t(s.lang, "sendAccountRequest")}</button></div>
    </form>`, "registration-card")}</div>`;
}

function registrationSubmitted(s) {
  return `<div class="login-layout">${card(`<div class="login-heading"><h1>${t(s.lang, "accountRequestSent")}</h1><p>${t(s.lang, "accountRequestSentText")}</p></div><div class="button-row">${button(t(s.lang, "backToLogin"), "login", "primary")}</div>`, "login-card")}</div>`;
}

function content(s) {
  if (s.loading) return `<div class="login-layout">${card(`<p role="status">${t(s.lang, "checkingSession")}</p>`, "login-card")}</div>`;
  if (!s.signedIn) {
    if (s.page === "register") return registrationForm(s);
    if (s.page === "registrationSubmitted") return registrationSubmitted(s);
    if (s.page === "help") return pageHeading(t(s.lang, "help")) + card(`<p>${t(s.lang, "assistanceText")}</p>${button(t(s.lang, "signIn"), "login", "secondary")}`);
    return login(s);
  }
  if (s.page === "detail") return requestDetail(s);
  if (s.role === "employee") {
    if (s.page === "dashboard") return employeeDashboard(s);
    if (s.page === "newRequest") return requestForm(s);
    if (s.page === "myRequests") return myRequests(s);
    if (s.page === "myDocuments") return myDocuments(s);
    if (s.page === "profile") return profile(s);
  }
  if (s.role === "hr") {
    if (s.page === "dashboard") return hrDashboard(s);
    if (s.page === "requests") return queue(s);
  }
  if (s.role === "admin" && s.page === "dashboard") return adminDashboard(s);
  if (s.role === "admin" && s.page === "accountRequests") return accountRequests(s);
  if (s.role === "admin" && s.page === "accountRequestDetail") return accountRequestDetail(s);
  if (s.page === "help") return pageHeading(t(s.lang, "help")) + card(`<p>${t(s.lang, "assistanceText")}</p>`);
  return modulePreview(s);
}

export function render(s) {
  const links = s.signedIn ? nav[s.role].map(key => `<button type="button" class="nav-link" data-action="navigate" data-page="${key}" ${s.page === key ? 'aria-current="page"' : ""}>${t(s.lang, key)}</button>`).join("") : "";
  return `<div class="app-frame">
    <header>
      <div class="identity-band">
        <div class="brand"><img class="brand__flag" src="assets/flagpng.png" alt="${t(s.lang, "flagAlt")}"><div class="brand__copy"><div class="brand__kicker">${t(s.lang, "republic")}</div><div class="brand__title">${t(s.lang, "ministry")}</div><span class="brand__portal">${t(s.lang, "portal")}</span></div></div>
        <div class="header-controls"><div class="control-group" aria-label="${t(s.lang, "language")}">${["fr", "en", "ar"].map(k => `<button type="button" class="language-button" data-action="language" data-lang="${k}" aria-pressed="${s.lang === k}">${k.toUpperCase()}</button>`).join("")}</div>${s.signedIn ? `<span class="account-label">${h(s.user?.displayName || s.user?.username)} · ${t(s.lang, s.role)}</span><button type="button" class="text-button" data-action="sign-out">${t(s.lang, "signOut")}</button>` : !s.loading ? `<button type="button" class="text-button" data-action="help">${t(s.lang, "help")}</button>` : ""}</div>
      </div>
      ${s.signedIn ? `<nav class="nav-band" aria-label="${t(s.lang, "menu")}"><button class="nav-toggle" type="button" data-action="menu" aria-expanded="${s.menuOpen}">${t(s.lang, "menu")}</button><div class="nav-inner ${s.menuOpen ? "is-open" : ""}">${links}</div></nav>` : ""}
    </header>
    <main class="main-shell ${s.loading || (!s.signedIn && ["login", "registrationSubmitted"].includes(s.page)) ? "main-shell--login" : ""}" id="main">${content(s)}</main>
    <footer class="footer"><div class="footer-inner"><span>© 2026 ${t(s.lang, "ministry")} · ${t(s.lang, "footerDemo")}</span><div class="footer-links"><button type="button" class="text-button" data-action="help">${t(s.lang, "help")}</button><span>${t(s.lang, "privacy")}</span><span>${t(s.lang, "accessibility")}</span><a href="https://www.oilmines.gov.dz/" target="_blank" rel="noopener noreferrer">${t(s.lang, "publicSite")}</a></div></div></footer>
    ${s.toast ? `<div class="toast" role="status">${t(s.lang, s.toast)}</div>` : ""}
  </div>`;
}

export function queueResults(s) {
  const term = s.search.trim().toLocaleLowerCase();
  return requestTable(s, s.requests.filter(r => (s.filter === "all" || r.status === s.filter) &&
    (!term || `${requestRef(r.id)} ${people[r.employee].name}`.toLocaleLowerCase().includes(term))).sort((a, b) => b.id - a.id), false);
}
