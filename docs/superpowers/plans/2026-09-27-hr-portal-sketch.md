# HR Portal Sketch Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development for implementation and review. This workspace is not a Git repository; work in place and do not create commits.

**Goal:** Build a static, usable sketch of the employee, RH, and administration interfaces in French, English, and Arabic.

**Architecture:** Plain HTML, CSS, and browser JavaScript with local demonstration data. One entry page presents a role and language switch, screen navigation, request actions, and responsive layouts. No backend, real authentication, or confidential records.

**Tech Stack:** HTML5, CSS3, vanilla JavaScript; no framework or build dependency.

**Spec:** `instructions/ui.md` and the user's supplied ministry and MarkabatiDZ screenshots.

## Global constraints

- Use the Algerian flag and the ministry name in an institutional header inspired by the supplied sites. Do not fabricate an official seal.
- Translate all visible navigation, actions, statuses, form labels, errors, and sample content into French, English, and Arabic. Arabic must set RTL direction.
- Show clearly that role switching and request processing use demonstration data, not real authorization.
- Make the employee document journey and RH queue genuinely interactive in memory. Keep other schema-supported modules as readable sample views.
- Keep the layout simple, responsive, keyboard accessible, and consistent with `instructions/ui.md`.

## Review focus

- A language switch on any screen keeps the current view readable and changes document direction for Arabic.
- A newly submitted request appears in both the employee list and RH queue during the demo session.
- RH approval, rejection, and issuance update the request status; issuance reveals a demonstration document action.
- An employee view does not display another employee's sample payroll or document content.
- Mobile layout keeps navigation, the main action, tables/cards, and forms usable without horizontal scrolling.

---

### Task 1: Static shell and institutional visual design

**Files:** Create `index.html`, `styles.css`, and `assets/algeria-flag.svg`.

- [ ] Build a semantic header with flag, republic/ministry/portal wording, language switch, and demo role switch.
- [ ] Add responsive navigation, main region, and compact footer following `instructions/ui.md` color and spacing guidance.
- [ ] Add screen containers and shared card, button, form, table, status, empty-state, and focus styles.
- [ ] Check HTML structure and narrow-screen CSS; keep all assets local.

### Task 2: Functional demonstration views

**Files:** Create `app.js`; modify `index.html` only where hooks are needed.

- [ ] Provide sample employees, document requests, issued documents, RH queue, employee record, leave, career, payroll, and audit summaries.
- [ ] Implement employee dashboard, new request, request list/detail, documents, and profile.
- [ ] Implement RH dashboard, request queue/detail with review/approve/reject/issue actions, and concise sample management views.
- [ ] Implement a small administration view for users/roles/permissions and a visible demo reset control.
- [ ] Keep all state in memory or local demo storage, label it clearly, and perform no network requests.

### Task 3: Languages, instructions, and verification

**Files:** Modify `app.js` and `index.html`; create `README.md`.

- [ ] Translate every visible label and sample state into French, English, and Arabic; set `lang` and `dir` correctly.
- [ ] Cover form errors, empty states, request statuses, success messages, and confirmation prompts in all languages.
- [ ] Document how to open or serve the static sketch, role/language switches, sample-data limitations, and where a future Node.js API would connect.
- [ ] Run JavaScript syntax validation and a local browser smoke check of language, role, request, and responsive flows. Report any missing browser tooling honestly.
