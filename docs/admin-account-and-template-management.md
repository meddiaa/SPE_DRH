# Administrator accounts and document templates

## Accounts

Open **Users → Create account**. Search the existing personnel register, select the employee, choose Employee, HR or Administrator, enter the username and an initial password of at least 16 characters, then review and confirm. Only personnel with a saved civil-status record and no existing account are selectable. The account is active immediately; no signup or approval queue is restored.

`POST /api/admin/users` requires the exact admin role, `users.manage`, origin/CSRF verification and a fresh authorization check within the write transaction. The employee's civil-record version must match. Employee locking plus the database's unique account/employee constraint prevent concurrent duplicate links. Username, salted scrypt password hash, employee association, fixed role, profile and creation audit commit together. Passwords are never returned by the endpoint or written into audit events. Role creation and arbitrary permission assignment remain unavailable.

`GET /api/admin/users/employees` provides a paginated/searchable list of unlinked identities. It excludes NIN, NSS, date of birth, encrypted dossiers and credentials. This administrator-selected association is a local provisioning method; institutional SSO and independent identity verification still require ministry approval. Password rotation/reset and first-login password change remain separate follow-up work.

## Document creation and editing

Open **Document catalog → Add document type**, provide its three display names, document language, printed title and text, then confirm the text. The type and initial text revision are committed atomically. Use **Edit template** on an active type to change its text; publication requires a correction reason and confirmation. Existing supplied Word models initialize the editor from their mapped source text, not employee samples.

The shared field picker inserts allowlisted tokens such as `{{employeeName}}`, `{{employeeNumber}}`, `{{birthDate}}`, `{{rank}}` and `{{employmentStart}}`. Unknown fields, expressions, HTML and control/format characters are rejected. Names and textual identity fields use Arabic data for Arabic documents and Latin data for French/English. Missing or wrong-script source values are not fabricated or automatically translated. Saved dossier values are filled by the server; where the existing RH workflow permits complementary fields, only missing, relevant fields are editable and validated. Missing identity data must be corrected in the employee dossier.

The editor changes the text body, not the letterhead or Word package internals. Edited text is printed as simple paragraphs under the checksum-pinned ministry letterhead. Original DOCX files remain unchanged; untouched types retain their original Word layout. `{{outgoingNumber}}` and `{{deliveryDate}}` always print unfilled dotted spaces for handwriting, even if a caller attempts to supply values. No electronic signature or stamp is generated. The existing ready notification, protected download and handwritten DRH signature/stamp workflow continue to apply.

## Persistence and traceability

Migration **027** grants `users.manage` only to admin and adds `document_template_revisions`, a catalog active-revision pointer and a request revision foreign key. Immutable revision rows contain the language/title/text, checksum, actor, timestamp and correction reason. Composite foreign keys bind a revision to its own catalog type. Update/delete triggers retain revision history; the runtime principal receives only SELECT/INSERT on revisions, role links and profiles. It can insert accounts, but only update `users.last_login`.

Requests pin their template revision at submission. A later wording change applies to new requests; pending requests retain their selected version and issued PDF bytes never change. HR sees a completed text preview during issuance. Generation uses the existing Word converter outside the commit transaction, then rechecks personnel versions, the request snapshot and RH authority before committing encrypted PDF storage, issuance, audit and notification together. Reads/downloads retain employee ownership checks. A failed required audit rolls back account creation, template publication or issuance.

## Activation

Stop the portal, run `npm.cmd run db:migrate` with the separate migration credentials, have the DBA review/apply the updated `npm.cmd run db:runtime-grants -- <runtime_user> localhost` plan, then run `npm.cmd start`. Retention-trigger creation requires an authorized migration identity; do not give DDL/SUPER privileges to the runtime account. Existing employee records, accounts, catalogs, requests and PDFs are preserved.

## Verification

`npm.cmd run test:admin-management` covers input/token validation, source-model extraction, escaped DOCX rendering and real MySQL provisioning/issuance. Enable `WORD_PDF_INTEGRATION=1` for conversion in all three languages, and `ADMIN_MANAGEMENT_BROWSER=1` for the actual admin interface. Provide disposable `TEST_DB_*` credentials independently; tests never read `.env`. UI controller tests run with `npm.cmd run test:ui`.

Tests cover role/CSRF denial, stale employee links, duplicate/concurrent creation, role login, secret-free responses/audits, pinned wording, optimistic conflicts, encrypted downloads, cross-employee denial, immutable revisions, audit-outage rollback, restart persistence, confirmation dialogs and language switching.

Verified on 20 October 2026: the complete working-tree suite passed **601 tests, zero failures and zero skips**, plus six smoke commands. Real MySQL, actual admin/career browser flows, pagination and Word/PDF checks were enabled. The exact staged feature was additionally exported to a separate directory and passed its own UI/smoke and MySQL/browser/three-language Word conversion gates independently of earlier uncommitted work.
