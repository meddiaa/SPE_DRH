# Administrator accounts and document templates

## Accounts

Open **Users → Create account**. A three-step wizard separates the tasks:

1. **Select employee:** search by name or matricule, page through eligible personnel cards and select the employee. Only personnel with a saved civil-status record and no existing account are selectable.
2. **Access and credentials:** check the visible employee identity, choose an Employee, HR or Administrator role card, and accept or edit the suggested `agent.<employee_id>` username. Enter and confirm a password of at least 16 characters, or generate a 48-character password from 24 cryptographically random bytes. The generator fills both fields and reveals them for handover; show/hide controls are available. Communicate it to the intended employee through an approved channel before confirming. No password is sent by email or stored in browser persistence.
3. **Review and confirm:** check employee, matricule, username and role without displaying the password. Back preserves the credential draft; selecting a different employee clears the password. Confirm commits the account; closing a changed dialog requires discard confirmation.

The account is active immediately; no signup or approval queue is restored. Usernames remain editable and server-checked for uniqueness. The suggestion uses a database primary key, not an official identifier or NIN. Existing accounts, APIs and migration requirements are unchanged by the wizard.

Passwords stay in private controller variables, not global state or rendered confirmation HTML. `restoreCredentials()` restores them only into the mounted credential inputs after a redraw. Language changes, review/back and unrelated field errors preserve valid values. Invalid password fields are cleared; reset, successful save, confirmed discard and logout clear the private draft. Unsaved drafts are lost on refresh. This is credential provisioning, not a completed first-login rotation or reset workflow.

`POST /api/admin/users` requires the exact admin role, `users.manage`, origin/CSRF verification and a fresh authorization check within the write transaction. The employee's civil-record version must match. Employee locking plus the database's unique account/employee constraint prevent concurrent duplicate links. Username, salted scrypt password hash, employee association, fixed role, profile and creation audit commit together. Passwords are never returned by the endpoint or written into audit events. Role creation and arbitrary permission assignment remain unavailable.

`GET /api/admin/users/employees` provides a paginated/searchable list of unlinked identities. It excludes NIN, NSS, date of birth, encrypted dossiers and credentials. This administrator-selected association is a local provisioning method; institutional SSO and independent identity verification still require ministry approval. Password rotation/reset and first-login password change remain separate follow-up work.

## Document creation and editing

Open **Document catalog → Add document type**, provide its three display names, document language, printed title and text, then confirm the text. The type and initial text revision are committed atomically. Use **Edit template** on an active type to change its text; publication requires a correction reason and confirmation. Existing supplied Word models initialize the editor from their mapped source text, not employee samples.

The shared field picker inserts allowlisted tokens such as `{{employeeName}}`, `{{employeeNumber}}`, `{{birthDate}}`, `{{rank}}` and `{{employmentStart}}`. Unknown fields, expressions, HTML and control/format characters are rejected. Names and textual identity fields use Arabic data for Arabic documents and Latin data for French/English. Missing or wrong-script source values are not fabricated or automatically translated. Saved dossier values are filled by the server; where the existing RH workflow permits complementary fields, only missing, relevant fields are editable and validated. Missing identity data must be corrected in the employee dossier.

The editor changes the text body, not the letterhead or Word package internals. Edited text is printed as simple paragraphs under the checksum-pinned ministry letterhead. Original DOCX files remain unchanged; untouched types retain their original Word layout. `{{outgoingNumber}}` and `{{deliveryDate}}` always print unfilled dotted spaces for handwriting, even if a caller attempts to supply values. No electronic signature or stamp is generated. The existing ready notification, protected download and handwritten DRH signature/stamp workflow continue to apply.

### Catalog visibility and refresh

Successful creation clears excluding search/category filters and displays active types, including the new row and its **Edit template** action. Failed saves retain the text draft for correction. The administrator catalog and employee request screen refresh when opened; employees also have a **Refresh documents** button on the first request step. Returning focus to these screens refreshes choices only when no editor, confirmation or submission is open. Existing selections and entered request details are preserved.

Catalog reads return newest types first, and committed creations are placed first immediately. The affected row is highlighted and scrolled into view after its dialog closes. A duplicate warning offers **Show existing document** using the matching type returned by the authorized administrator endpoint. This clears excluding filters, includes removed types and focuses the saved entry; it preserves the unsaved draft in memory and does not change the existing template. Available entries retain **Edit template**; removed entries remain unavailable to new employee requests.

The document controller coalesces overlapping refreshes, discards invalidated read results and requests a trailing read after catalog mutations. Create responses merge by type ID, avoiding duplicates if a read already observed the committed type. An earlier authentication session cannot overwrite the current catalog. Refresh failures retain the last known list and show an error; the server still checks active types and authority on submission.

## Persistence and traceability

Migration **027** grants `users.manage` only to admin and adds `document_template_revisions`, a catalog active-revision pointer and a request revision foreign key. Immutable revision rows contain the language/title/text, checksum, actor, timestamp and correction reason. Composite foreign keys bind a revision to its own catalog type. Update/delete triggers retain revision history; the runtime principal receives only SELECT/INSERT on revisions, role links and profiles. It can insert accounts, but only update `users.last_login`.

Requests pin their template revision at submission. A later wording change applies to new requests; pending requests retain their selected version and issued PDF bytes never change. HR sees a completed text preview during issuance. Generation uses the existing Word converter outside the commit transaction, then rechecks personnel versions, the request snapshot and RH authority before committing encrypted PDF storage, issuance, audit and notification together. Reads/downloads retain employee ownership checks. A failed required audit rolls back account creation, template publication or issuance.

The catalog visibility fix requires no new migration or grant changes beyond the existing migration 027 setup.

## Activation

Stop the portal, run `npm.cmd run db:migrate` with the separate migration credentials, have the DBA review/apply the updated `npm.cmd run db:runtime-grants -- <runtime_user> localhost` plan, then run `npm.cmd start`. Retention-trigger creation requires an authorized migration identity; do not give DDL/SUPER privileges to the runtime account. Existing employee records, accounts, catalogs, requests and PDFs are preserved.

## Verification

`npm.cmd run test:admin-management` covers input/token validation, source-model extraction, escaped DOCX rendering and real MySQL provisioning/issuance. Enable `WORD_PDF_INTEGRATION=1` for conversion in all three languages, and `ADMIN_MANAGEMENT_BROWSER=1` for the actual admin interface. Provide disposable `TEST_DB_*` credentials independently; tests never read `.env`. UI controller tests run with `npm.cmd run test:ui`.

Tests cover role/CSRF denial, stale employee links, duplicate/concurrent creation, role login, secret-free responses/audits, pinned wording, optimistic conflicts, encrypted downloads, cross-employee denial, immutable revisions, audit-outage rollback, restart persistence, confirmation dialogs and language switching.

The catalog-visibility follow-up passed the full working-tree suite with **732 tests, zero failures and zero skips**, plus six smoke checks. Its 15 focused catalog tests and real browser journey verify newest-first display, actual visibility below the sticky header, duplicate discovery without draft loss and invalidation of older reads after duplicate lookup. Read-only checks of the restarted portal confirmed Convention in the admin list in all three languages and in the employee's French choices, preserving the existing text.

Verified after the catalog workflow fix on 21 October 2026: **684 tests passed, zero failures and zero skips**, plus six smoke commands, with disposable MySQL, real browser flows and Word/PDF integration enabled. Independent administrator and employee sessions exercise creation under excluding filters, editing/reopening saved text, refreshing an already-open employee form and submitting the new type. Mobile checks cover Arabic, French and English. Eight catalog-controller regressions cover filtering, read/save response ordering, duplicate prevention, failed-save/refresh recovery, retirement and session isolation. Focus smoke checks preserve request details and prevent refresh during dialogs or busy submission. Existing requests keep their original revision, later requests use revised text, and download bytes survive restart unchanged.

Verified on 21 October 2026 after the wizard update: the complete working-tree suite passed **605 tests, zero failures and zero skips**, plus six smoke commands. Real disposable MySQL, actual admin/career browser flows, pagination and Word/PDF checks were enabled. The account browser flow exercises employee selection, secure generation, exact credential preservation across all three interface languages, review/back and account creation, with mobile overflow checks during each wizard step. The eleven focused admin controller/view tests also cover conflict recovery, confirmed discard, private-secret cleanup and changing/reselecting employees. The running local portal serves the updated sources and its readiness endpoint returns 200. No database migration is needed for this UI update.
