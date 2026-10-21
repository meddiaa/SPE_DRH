# Workflow verification and manual confirmation report

**Date:** 21 October 2026
**Scope:** the current working tree on `main`, including the uncommitted document-catalog fixes from the previous task. Base commit: `4e24788`.
**Purpose:** verify existing workflows, identify reproducible problems, and give you manual checks before a separate fixing phase.

Application code, migrations, templates and normal personnel data were not changed during this audit. Existing local changes were preserved. Nothing was committed or pushed.

## Read this first

- The registered tests and exploratory checks answer different questions. A passing suite can coexist with the interaction defects listed below.
- **Confirmed** means a synthetic reproduction exercised the relevant implementation and observed the problem. The evidence column distinguishes real Chrome, actual controllers/handlers and simulated repository responses.
- Manual checkboxes are intentionally unchecked: they are for your confirmation. Some cases need a disposable fixture or controlled network failure; do not create large test dossiers or reset balances in a real personnel database.
- This is a functional audit, not proof that every possible combination works or that the application has no security vulnerabilities.
- Use synthetic employees with distinct identities and separate admin/RH/employee browser profiles. Never include real NIN/NSS, passwords, cookies, PDFs or database exports in screenshots or bug reports.

## 1. Verification results

### Environment and safety

- Node **v24.22.0**, Windows, installed Chrome and Microsoft Word.
- Disposable loopback MySQL on **127.0.0.1:64140**, with randomly named test schemas and synthetic employees. No tests connected to the normal personnel database or MySQL port 3306.
- The normal portal on port 3000 was left running. Test HTTP servers used separate automatically assigned ports and were disposed afterward.
- The audit did not load `.env` or print credentials, personnel records or session tokens.

### Commands and outcomes

| Check | Result |
| --- | --- |
| Fresh `npm.cmd test`, repeat run | **684 passed, 0 failed, 0 skipped, 0 cancelled**, plus six smoke result messages; exit 0 |
| First `npm.cmd test` attempt | 284 passed, 2 failed in migration setup with `DB_CONNECTION_CLOSED` / “Database operation timed out”; the chained command stopped before later groups. Those same checks and all later groups passed in the complete repeat run. The initial timeout cause was not established; it is not classified as a reproduced business-workflow defect. |
| `node tests/ui/career-print.browser.mjs` | Passed EN/FR/AR: each synthetic full dossier fit four pages; first page contained 280/266/646 text runs respectively |
| `node tests/ui/workspace-scroll.browser.mjs` | Passed all three roles, EN/FR/AR, language persistence, fixed identity band, dismissible toolbar, career-menu scrolling, short screens and mobile |
| Three older optional browser scripts | Failed for outdated expectations/fixtures; explained in section 4 |
| Temporary copy of `career-record.browser.mjs` with only its linked-button count corrected from 6 to 10 | Passed actual MySQL/Chrome civil/initial/current saves and corrections, initial-status roundtrip, confirmations, filter isolation, XLSX download, and FR/EN/AR dossier output. The repository test file was not edited. This diagnostic run distinguishes its stale count from an actual saved-form failure. |
| `node scripts/review-concurrency.mjs` | Passed bounded synthetic read/write/overload/authorization/audit assertions; details below |
| Independent exploratory reproductions | Root reran all three workers' temporary scripts: actual expiry/logout path, Chrome search focus, three career probes, seven document/leave probes. Their assertions intentionally assert the observed defects; exit 0 confirms reproduction, not that the behavior is correct. |

The full run enabled `WORD_PDF_INTEGRATION=1`, `REQUEST_PAGINATION_BROWSER=1`, `CAREER_HISTORY_BROWSER=1`, `CAREER_SUPPLEMENTS_BROWSER=1` and `ADMIN_MANAGEMENT_BROWSER=1`, together with explicit isolated `TEST_DB_*` and `CAREER_REFERENCE_TEST_DB_*` settings. This exercised real database persistence/restarts, authorization/ownership, audit rollback, browser workflows and Word conversion instead of skipping those gates. Do not run integration commands with implicit/default database settings.

The normal suite's six smoke messages include two presentation-fixture checks emitted by one smoke command; they do not restore the retired standalone presentation product.

### Bounded concurrency results

| Phase | Observed result |
| --- | --- |
| 400 authenticated reads, concurrency 10 | 400 HTTP 200; p95 22.1 ms |
| 400 authenticated reads, concurrency 50 | 400 HTTP 200; p95 58.2 ms |
| 400 authenticated reads, concurrency 100 | 400 HTTP 200; p95 93.0 ms |
| 100 concurrent document submissions | 100 HTTP 201 |
| Forced pool overload, 180 reads | 100 HTTP 200, 80 controlled HTTP 503; subsequent readiness 200 |
| Duplicate retry | HTTP 200/201 for the same idempotency key; exactly one resulting request |
| Cross-employee request read | HTTP 404 |
| Conversion paused in fixture | Unrelated request/read proceeded; issuance completed after release |
| Audit/export evidence | 1,440 committed audit rows and 1,440 matching outbox events |
| 24 concurrent logins | 24 HTTP 200; peak process RSS about 457.5 MiB |

These measurements are local fixture results, not a ministry capacity guarantee. Read/load actors used pre-created sessions; document conversion was deliberately stubbed in the load harness. Actual Word conversion ran separately in integration tests. Large exports, sustained day-long activity, every document layout and all combinations of concurrent RH corrections were not load-tested.

### Local evidence logs

The run logs are retained in this workstation's temporary folder, not committed with sensitive application data:

- `%TEMP%\drh-all-workflows-full.log` — initial full run including the migration timeouts.
- `%TEMP%\drh-all-workflows-full-repeat.log` — complete passing repeat run.
- `%TEMP%\drh-workflow-career-record-browser.log`, `drh-workflow-civil-status-browser.log`, `drh-workflow-sidebar-scroll.log` — the three original optional failures.
- `%TEMP%\drh-workflow-career-record-current-links.log` — diagnostic current-count career browser run.
- `%TEMP%\drh-workflow-career-print-browser.log`, `drh-workflow-workspace-scroll.log`, `drh-workflow-load.log` — additional browser/print/load results.

Temporary files can be cleared by Windows; the results and manual reproduction instructions needed for follow-up are retained in this report.

## 2. Findings to confirm manually

Priority describes the next fixing order, not an allegation of a remotely exploitable vulnerability. **P2** means a functional, data-entry or confidentiality concern; **P3** means a lower-impact discoverability problem. For failed writes below, no successful save is implied.

| ID | Workflow | Problem | Priority | Reproduction evidence |
| --- | --- | --- | --- | --- |
| F01 | Session / logout | Sign out after expiry leaves the old workspace visible | P2 | Real auth handler → API helper → controller, absent synthetic session |
| F02 | RH leave allocation | Empty allocation input is submitted as zero | P2 | Actual dialog/controller POST payload; setter inspected |
| F03 | Reasons / corrections | Multiline text passes UI checks but fails server validation | P2 | Actual controllers and route validators, no DB access |
| F04 | Career history draft | Reload guard misses unsaved history entries | P2 | Actual global dirty-state detector, synthetic state |
| F05 | Admin Users search | Search input loses keyboard focus after refresh | P2 | Real Chrome and actual application modules with synthetic API |
| F06 | Admin leave catalog | Old filters hide a newly created leave type | P3 | Actual controller and list renderer |
| F07 | Employee leave submission | Navigating during submission can leave tracking stale after success | P2 | Actual controller with deliberately delayed POST response |
| F08 | Employee My Documents | One failed list hides successfully loaded leave PDFs | P2 | Actual view with independent failure/success states |
| F09 | Long career histories | Save returns to the oldest page, hiding the new later entry | P3 | Actual history controller with paged synthetic repository |
| F10 | Notification inbox | An unread notice older than the latest 100 cannot be reached | P2 | Actual repository projection and bounded synthetic responses; SQL/UI inspected |

### F01 — Sign out after an expired session

- **Setup:** employee session on a page that already displays requests. Do not interact during the configured inactivity period; notification polling does not extend it.
- **Steps:** leave the tab idle for more than 15 minutes, then click **Sign out** and confirm before another protected request has already redirected you. For deterministic testing, a test administrator can expire that synthetic session instead.
- **Expected:** the browser clears private cached workspace state and shows login, even if the server session no longer exists.
- **Observed:** logout returns 403; the client displays the generic unavailable message and returns before clearing its state. The synthetic reproduction retained `signedIn: true`, its prior page and one cached request.
- **Boundary:** protected server reads still reject the expired session. This finding concerns stale information remaining visible and failure to complete local logout; it is not an authentication bypass.
- **Source:** [logout handler](../../server/features/auth.mjs), [signOut](../../src/features/auth/controller.js), [API expiry dispatch](../../src/api/request.js).
- **Temporary workaround:** reload to restore server-authoritative session state, or make a protected request so the expiry handler runs.
- [ ] Manually confirmed / notes: ____________________

### F02 — Blank leave allocation becomes zero

- **Setup:** disposable employee with a leave allocation of 30 days and zero used days; an RH account permitted to allocate balances.
- **Steps:** open the employee's leave request → **Define balance** → leave **Allocated days** empty → enter a valid correction reason → confirm.
- **Expected:** the empty required value is highlighted and no balance update is sent.
- **Observed:** `Number("")` becomes `0`; the actual controller submits `allocatedDays: 0`. The database setter accepts zero when it is not below used days, so this can replace the previous allocation. The audit reproduced the outgoing zero payload without writing any real balance.
- **Boundary:** an allocation below used days is still rejected. Entering an explicit zero may be legitimate; silently treating an empty field as zero is the problem.
- **Source:** [allocate](../../src/features/leaves/journey-controller.js), [allocation dialog](../../src/features/leaves/request-views.js), [balance setter](../../server/db/leave-requests.mjs).
- **Temporary workaround:** enter and verify the numerical allocation explicitly before confirming.
- [ ] Manually confirmed / notes: ____________________

### F03 — Multiline reasons are inconsistently validated

Use a two-line explanation, for example:

```text
Corrected record
Verified supporting archive
```

Check these paths separately:

1. **Employee → Request leave:** valid type/dates → two-line reason → Next → review → submit and confirm.
2. **RH → Document requests:** open a request in a rejectable state → Reject → two-line reason → confirm.
3. **RH → Leave requests:** open a request in a rejectable state → Reject → two-line reason → confirm.
4. **RH → Career progression:** open a saved grade/senior-position/senior-function event → Edit and confirm → enter a two-line correction reason → Review → confirm save.

- **Expected:** either supported multiline reasons save, or the UI identifies the reason field before submission and keeps valid data.
- **Observed:** browser checks accept the text, while server validators reject its newline with HTTP 400. Employee leave submission can misleadingly map this to an invalid-date error; history correction displays a generic save failure without a reason-field error.
- **Boundary:** the server correctly prevents disallowed inputs from being stored. The problem is the incompatible UI contract and unhelpful failure feedback.
- **Source:** [employee leave controller](../../src/features/leaves/employee-request-controller.js), [leave validator](../../server/features/leave-requests.mjs), [document validator](../../server/features/documents.mjs), [history controller](../../src/features/hr/career-history-controller.js), [history validator](../../server/features/career-history.mjs).
- **Temporary workaround:** enter the reason on a single line.
- [ ] Employee leave confirmed: __________
- [ ] RH document rejection confirmed: __________
- [ ] RH leave rejection confirmed: __________
- [ ] History correction confirmed: __________

### F04 — Unsaved career-history data can disappear on reload

- **Steps:** RH → any of the three **Career progression** histories → select a synthetic employee → Add → enter a grade/title/date → reload or close the tab before saving.
- **Expected:** the same unsaved-change protection provided for the other career forms warns before discarding a changed draft.
- **Observed:** the global `hasUnsavedEntry()` detector omits `careerHistory`. Executing that actual detector returned false for a changed history draft and true for an equivalent professional-record draft. Its `beforeunload` handler therefore does not request a warning for the history draft. The browser reload prompt itself still needs your manual confirmation.
- **Related narrow case:** changing only a professional-record correction reason, without changing its data, is also omitted from this detector.
- **Source:** [hasUnsavedEntry / beforeunload / pagehide](../../src/main.js), [history controller](../../src/features/hr/career-history-controller.js).
- **Temporary workaround:** save or explicitly cancel an entry before refreshing or closing the tab.
- [ ] Grade history confirmed: __________
- [ ] Senior-position history confirmed: __________
- [ ] Senior-function history confirmed: __________

### F05 — Users search loses focus

- **Steps:** admin → **Users** → click search → type part of a name → pause for approximately 250–600 ms → continue typing.
- **Expected:** the search field retains keyboard focus and cursor position throughout loading.
- **Observed in Chrome:** the refreshed page replaces the input and focus moves to `BODY`. The search string remains, but subsequent keystrokes no longer enter the field until you click it again.
- **Source:** [user-search debounce and draw](../../src/main.js), [loadUsers](../../src/features/access/controller.js).
- **Temporary workaround:** enter the full search in one uninterrupted action or click the field again after loading.
- [ ] Manually confirmed / notes: ____________________

### F06 — Creating a leave type under filters hides it

- **Steps:** admin → **Leave types** → choose **Retired**, or search for text that the new type will not match → Add a valid type → confirm.
- **Expected:** success reveals the new row, or clearly offers to view it.
- **Observed:** the new active type is added, but the old search/status filter remains and excludes it. Clearing filters reveals it. The preceding document-catalog fix already handles this case for document types.
- **Source:** [leave creation controller](../../src/features/leaves/controller.js), [filtered list](../../src/features/admin/leave-views.js).
- **Temporary workaround:** clear search and select Active/All after creation.
- [ ] Manually confirmed / notes: ____________________

### F07 — Leave submission completes after navigation but tracking stays stale

- **Setup:** controlled test networking where the leave POST completes slowly. Ordinary fast responses may conceal this race.
- **Steps:** submit and confirm a valid employee leave request → immediately open **My leave requests** → let that list finish loading before the POST response is delivered → then allow the successful POST response through.
- **Expected:** the new request appears in tracking, or navigation is held until the outcome is reconciled.
- **Observed:** the actual controller discards the successful response because the page is no longer `leaveRequest`; the already-loaded tracking list remains unchanged. The reproduction used a delayed 201 response and observed an empty list afterward.
- **Boundary:** this does not prove a database save failed. The persisted request can be present even though the screen has not reconciled it. Do not submit it a second time just because it is absent.
- **Source:** [submit and page guard](../../src/features/leaves/employee-request-controller.js), [navigation/confirmation guards](../../src/main.js).
- **Temporary workaround:** refresh the tracking list before retrying submission.
- [ ] Manually confirmed / notes: ____________________

### F08 — My Documents hides available leave PDFs when the other list fails

- **Setup:** synthetic employee with an approved leave that has an issued PDF. Use browser request blocking or a test fixture to fail only the document-request list; leave the leave-request list working.
- **Steps:** open **My Documents** while `/api/document-requests?status=issued` fails.
- **Expected:** a document-list error is shown alongside the independently available leave PDFs.
- **Observed:** `documentRequestFeedback(s) || ...` replaces the entire combined card area; the valid leave paper disappears. Removing the document-list error makes the same paper render again.
- **Boundary:** this is availability/presentation, not unauthorized access or lost PDF storage. The leave detail still offers its authorized download.
- **Source:** [myDocuments](../../src/features/employee/views.js).
- **Temporary workaround:** download from **My leave requests → request details**, or retry the failed document list.
- [ ] Manually confirmed / notes: ____________________

### F09 — New later history record is hidden after saving in a long dossier

- **Setup:** disposable employee with at least 50 older records of the same history type.
- **Steps:** add a later-dated event and confirm save.
- **Expected:** the newly saved row is visible or the application opens its page.
- **Observed:** save succeeds, then the controller reloads page 1, which contains the oldest 50 entries. The synthetic reproduction confirmed the saved 51st event was absent on page 1 and present on page 2. Professional-record saves use the same unconditional return-to-page-1 pattern; that counterpart was inspected rather than independently executed.
- **Boundary:** the new record is retained. This is a discoverability issue, not a missing database write.
- **Source:** [history save](../../src/features/hr/career-history-controller.js), [history order](../../server/db/career-history.mjs), [professional-record save](../../src/features/hr/career-supplement-controller.js), [professional-record order](../../server/db/career-supplements.mjs).
- **Temporary workaround:** open the later page before concluding that the save failed.
- [ ] History manually confirmed / notes: ____________________
- [ ] Professional-record counterpart manually confirmed: __________

### F10 — Older unread notifications cannot be reached

- **Setup:** disposable fixture with 101 notifications for one employee: the oldest is unread; the newest 100 are read.
- **Steps:** open the employee notification inbox and try to find/mark the remaining unread notification.
- **Expected:** pagination, unread filtering or another way to reach every notification counted by the badge.
- **Observed:** the badge reports one unread notification, but the list contains only the newest 100, all read. There is no next-page/unread-only control. This capacity limitation was already documented; the audit makes its user-visible consequence explicit.
- **Evidence limit:** the actual repository function was executed with bounded synthetic SQL responses; a 101-row database/browser fixture was not created during this exploratory check.
- **Source:** [listPaperNotifications](../../server/db/paper-notifications.mjs), [inbox view](../../src/features/notifications/views.js).
- **Temporary workaround:** none through the current inbox controls. Do not alter audit or notification tables manually to clear the badge.
- [ ] Manually confirmed / notes: ____________________

## 3. Workflow coverage and manual acceptance checklist

The final automated command outcomes appear in section 1. These rows describe coverage scope, not a claim that every button was clicked in every possible state. See the associated findings before accepting a workflow.

| Workflow | Automated coverage / boundary | Manual acceptance |
| --- | --- | --- |
| Login, invalid credentials, CSRF, fixed role routing | Server integration; auth/session tests; UI smoke. Expired logout has F01. | [ ] Sign in once as each role; reject wrong password; ordinary logout |
| Expiry, revocation, cookie settings, stale responses | Real MySQL expiry/revocation/authorization races; cookie tests; UI cleanup | [ ] Expire a test session; verify protected screens clear |
| Admin employee-linked account creation | Real browser wizard and MySQL; all three roles; duplicate/concurrent links; conflicts; secret cleanup | [ ] Select saved civil employee; create account; log in as it |
| Users list, filters and paging | API/UI paging; real Chrome search probe finds F05 | [ ] Search, pause, continue typing; change page/filter |
| Admin document types and text editing | Separate admin/employee browser profiles; filtered creation; edit/reopen; immutable revisions; restart | [ ] Create → find → edit → employee selects → RH preview |
| Admin leave types and retirement | Server/controller tests; filtered creation has F06 | [ ] Add/retire; existing requests retain labels |
| Admin career-reference publication | Disposable MySQL snapshots; validation; permission/conflict/rollback/pinned-version tests | [ ] Correct a synthetic reference with reason; check old dossier stays pinned |
| Approved personnel CSV import | Dry-run/validation and real MySQL atomic import/audit tests | [ ] Validate an approved synthetic CSV before import |
| RH personnel directory and dossier | Server paging/search; explicit audited detail read; role-denial tests and UI smoke | [ ] Search and open the intended synthetic identity |
| Civil-status register and form | Required/script/NIN/NSS/phone/date/geography/family rules; MySQL saves, corrections, conflicts/restart | [ ] Save/reopen; confirm only invalid fields clear |
| Initial administrative status | Saved status roundtrip; reference calculations; linkage/date/validation tests; MySQL persistence | [ ] Save status; reopen and Next; status must remain |
| Current administrative status | Saved values, calculations and linked identity; controlled corrections | [ ] Save/reopen; compare category/index with approved scale |
| Unique internal code / matricule | Concurrent allocation, imported-prefix high-water, NIN/birth components, duplicate rejection, rollback | [ ] Confirm 12 digits on synthetic identities; never edit official code manually |
| Career history in grades | Real MySQL and browser; validation/calculation/correction/linkage. F03/F04/F09 remain. | [ ] Add older event, edit with reason, reopen |
| Career history in senior positions | Same three-history browser/DB journey | [ ] Select same employee; check dates and position calculation |
| Career history in senior functions | Same journey; free title, category/seniority calculations | [ ] Check free title, category, index and correction |
| Qualifications | Professional-record DB/browser cases; references, correction, audit, same employee | [ ] Add qualification and reopen |
| Training / retraining | Professional-record DB/browser cases; fields/date guards | [ ] Add dated training and correct it |
| Special situations | Professional-record DB/browser cases; reason/date fields | [ ] Add situation; confirm it remains archival |
| Termination and reason reference list | Professional-record DB/browser cases; reference-only list and permission checks | [ ] Add archived termination; consult reasons |
| Civil/initial/current XLSX export | Authorized filtered output, text identifiers, inert formula-like strings, checksum audit, overflow denial | [ ] Open export; compare visible filters/columns and identifiers |
| Printable career dossier | Renderer tests and real Chrome print-to-PDF in EN/FR/AR | [ ] Preview complete fields; no cover-only first page |
| Employee document request / tracking | Durable idempotency, categories, server owner/type checks, review/confirmation, browser catalog journey | [ ] Submit → My requests → same saved details |
| RH document processing | Take/approve/reject/issue transitions; revoked authority, audit rollback, conversion failure | [ ] Process test request; confirm invalid transitions fail |
| Saved-data prefill and edited text | Language checks, allowed tokens, source preservation, pinned revisions, immutable issued bytes | [ ] Arabic uses Arabic; French uses Latin; number/date stay handwritten blanks |
| PDF download and physical signature | Owner/role checks, encryption, restart, ready notice, separate manual-signature declaration | [ ] Other employee cannot download; RH records physical completion |
| Employee leave request / tracking | Calendar dates, durations, balance/overlap, idempotency, privacy/restart. F03/F07 remain. | [ ] Submit and revisit; check exact dates and outcome |
| RH leave decisions and balances | Year split, shared annual group, audited exception, rejection, concurrent charge/audit tests. F02 remains. | [ ] Allocate; approve/reject; verify charged days and reason |
| Approved leave paper issuance | Prefill, protection, notification, immutable decision/bytes, manual stamp/signing | [ ] Issue an approved supported leave; owner downloads |
| My Documents aggregation | Document/leave cards and ownership; independent failure finds F08 | [ ] Both kinds appear; failure of one should not hide the other |
| Ready notification inbox | Private/idempotent creation, mark-read, audit rollback/restart; F10 beyond latest 100 | [ ] Receive notice; open it; mark read; badge changes |
| Admin/RH activity and critical confirmations | Authorized filtered/paged audit reads, minimized identity, transaction/outbox rollback; shared confirmations | [ ] Save/edit/retire/cancel; verify actor/time/action/outcome |
| Own profile and role navigation | Own-profile server route, permission-driven menus, deep links and refresh tests | [ ] Refresh a nested route; access another role's URL |
| Language, RTL, header/sidebar, responsive layout | Dedicated workspace browser checks for all roles and EN/FR/AR | [ ] Change language, refresh, scroll, collapse menus, test mobile |
| Operational health, grants, audit evidence and concurrency | Automated deadline/readiness/grant/outbox tests; bounded disposable load check | [ ] Restricted metrics deny an ordinary account |

## 4. Optional test scripts that need maintenance

These failures must not be mistaken for evidence that a saved personnel record is lost. They are outside the normal `npm test` chain and were explicitly executed during this audit.

| Script | Observed failure | Why it is a test-maintenance issue |
| --- | --- | --- |
| [career-record.browser.mjs](../../tests/ui/career-record.browser.mjs) | Times out at “reopened civil form” | Its predicate still demands exactly 6 linked-record buttons. The current component intentionally supplies 10 after the additional professional records were added. The form is actually present in the failure output. Later assertions repeat the outdated count. |
| [civil-status.browser.mjs](../../tests/ui/civil-status.browser.mjs) | Browser expression error while inspecting the current linked reference | Its injected `careerRecordLinks()` fixture omits `signedIn`, RH role and permissions; the current permission guard removes the links, so the test calls `getComputedStyle(null)`. The fixture does not represent an authorized RH user. |
| [sidebar-scroll.browser.mjs](../../tests/ui/sidebar-scroll.browser.mjs) | Expects sidebar top to be viewport coordinate zero | This predates the requested permanently visible identity band. The current sidebar belongs below that fixed band; the newer workspace-scroll check tests that intended behavior and passes. |

No test assertions were changed in the repository to make these failures disappear. Repairing these tests belongs in the next phase, with current permission fixtures and layout requirements.

## 5. Existing boundaries that are not newly discovered bugs

- Generic exceptional-leave issuance is intentionally blocked until its unfinished source model is approved. A review checkbox does not make it usable.
- The maternity model remains provisional: source wording conflicts between 98 and 150 days. Ministry confirmation is still required; do not treat this audit as legal approval.
- Sick/maternity decree references and approved multilingual grade labels still require authoritative values. Missing translations are not invented.
- New ordinary admin-created leave types can be requested/decided but do not automatically gain a ministry PDF model.
- Downloaded papers are prepared unsigned. Handwritten signature and DRH stamp are physical steps; RH's completion action records that declaration without rewriting issued bytes.
- History/special-situation/termination entries record archival facts. They do not automatically deactivate accounts or reconcile every legacy personnel/current-state field.
- Current career print/XLSX scope is the original civil/initial/current sections. Exporting all progression/professional records is not implemented. Register XLSX rejects more than 500 matching records rather than silently truncating.
- Official reference scales/effective dates and the broader conflicting workbook catalog remain pending approval. Excel VBA behavior has not been completely inspected/reproduced.
- Personnel-directory searches currently use the stored Latin identity projection; full Arabic-name search needs a separate confirmed requirement and implementation.
- Signup/approval queues, custom roles, Payroll, Help and the standalone no-login presentation server were deliberately retired. They were checked as absent, not counted as broken workflows.

## 6. Suggested confirmation and fixing order

1. Confirm **F02** and **F01** first: avoid accidental balance resets and stale private screens.
2. Confirm **F03**, **F04** and **F07**: failed saves, lost drafts and misleading tracking are likely to confuse users.
3. Confirm **F05**, **F06**, **F08**, **F09** and the large-inbox boundary **F10**.
4. Repair the outdated optional browser fixtures before relying on them as gates.
5. For each accepted defect, add a failing regression that expresses the desired behavior, fix only that cause, then rerun its workflow and the project suite. No application fixes were made in this audit.

For each confirmation, record only: finding ID, role, language, browser, synthetic fixture label, exact steps, actual result and whether it reproduced. Keep sensitive identity data and session information out of the report.
