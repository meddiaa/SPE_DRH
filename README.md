# Portail RH — prototype Node.js et MySQL

This repository is a local prototype for the ministry HR portal. The browser uses plain JavaScript. The Node.js server uses MySQL 8 or compatible MariaDB for accounts, employee links, sessions, catalogs, document requests, workflow history, audit records, and issued unsigned PDFs.

Start with the [HTML developer guide](docs/project-documentation.html): architecture, setup, workflows, API routes, database, security, important functions and extension instructions. Open the file directly in a browser from your local checkout.

Agreed remaining work is tracked in the [final project TODO list](docs/final-todo.md).

See the [database persistence map](docs/data-persistence.md) and [security review](docs/security-review.md) for storage, verified controls and deployment requirements. Use a patched Node 24 LTS runtime and run `npm.cmd run security:runtime`; the checker enforces the reviewed minimum, not the newest upstream patch.

## Local setup

Use a patched Node.js 24 LTS release (at least 24.21.0) and a **disposable development database**. Create an empty MySQL database and a dedicated migration user with rights to create/alter tables and create triggers in that database. Do not point the migration command at an existing DRH database: it refuses schemas that already contain tables without its migration history.

The [security remediation report](docs/security-remediation.md) records verified fixes, load-test evidence and remaining deployment controls. Run the complete migration chain, including 026 (career supplements) and 027 (admin provisioning and text templates), before updated code starts. Separate runtime grants and migration credentials are supported; the tooling never changes the configured account's grants automatically. Run `npm.cmd run security:runtime` to check the installed Node baseline.

```powershell
npm.cmd ci
# First setup only; preserve an existing .env:
Copy-Item .env.example .env
# Edit .env locally: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
npm.cmd run db:migrate
npm.cmd start
```

Open `http://127.0.0.1:3000/`. The server binds only to loopback. `.env` is ignored by Git. `DB_SEED_DEMO=1` inserts fictional staff and the three requested example accounts into the chosen database; remove it when you no longer need those accounts. Seeded data and later changes survive a restart.

### Start and stop from Windows

After setup/migrations, use the root launcher from PowerShell:

```powershell
.\server.cmd start
.\server.cmd status
.\server.cmd stop
```

It starts the existing Node server in the background using this folder's `.env`, waits for readiness, and checks the process ID, creation time and absolute server path before stopping it. No database or migration command is run automatically. Logs and process metadata are kept outside the repository under `%LOCALAPPDATA%\SPE-DRH\server-control`. The CMD wrapper runs the adjacent PowerShell script with a process-only execution policy; it does not change system policy. You can also use `server.ps1` directly when script execution is allowed.

Use this launcher for both start and stop. A server started separately with `npm.cmd start` should be stopped with **Ctrl+C in its terminal**; the launcher refuses to terminate untracked processes on the same port. Stop is process termination on Windows, so let current PDF jobs finish first; interrupted database transactions roll back and durable pending jobs recover on restart. Saved records and files are not deleted.

The URL retains the selected section, for example `/hr#careerCivilStatus`. Refresh restores that section after the server verifies the session and the browser checks its permissions. Only section names are retained: unsaved forms are cleared, career forms reopen their register, and individual request details reopen their parent list. Personal data and tokens are never stored in the URL or browser storage for restoration.

| Workspace | Username | Password |
| --- | --- | --- |
| Administration | `admin` | `admin` |
| RH | `rh@example.com` | `rhrh` |
| Employee | `employee@example.com` | `employee` |

These credentials are for a **local demonstration only**. The server refuses production mode until a real identity provider and deployment security are designed.

## Application server and automated fixtures

Use `npm.cmd start` for the authenticated, database-backed portal. The standalone no-login presentation server and `present` command have been removed. Automated browser tests retain a synthetic fixture under `tests/support`; it opens only a temporary loopback port for the check and closes afterward. It is not an application launch mode and cannot write personnel data.

## Document journey

PDF issuance uses a durable MySQL queue shared by documents and leave papers. RH receives immediate acceptance and progress feedback; the owner is notified only after the protected PDF is committed. Apply migration **029** with `npm.cmd run db:migrate` before starting this version. Existing runtime users need reviewed queue-table grants; `npm.cmd run db:runtime-grants -- runtime_user` prints the proposed table and column permissions without applying them. Queue payloads use the existing stable personnel encryption key. See [queue architecture and recovery](docs/pdf-generation-queue.md).

The worker serializes Word conversions, recovers interrupted jobs, checks issuing authority/source versions again, and limits automatic generation to three total attempts. Default backlog is 100 (`PAPER_JOB_QUEUE_LIMIT`), and conversion timeout is 60 seconds (`WORD_PDF_TIMEOUT_MS`, bounded at 120 seconds). An idle/expired or revoked issuing session prevents completion; RH can explicitly retry after signing in again. Supplied document templates are unchanged.

An employee selects an active document type and submits a request. RH takes it, approves or rejects it with a reason, and issues an approved request. Preparation fills the original Word model and stores the exported unsigned PDF. The owner can download it from **Mes documents délivrés**; another employee cannot read the request or download the PDF. Every successful state change inserts a workflow action and an audit event in the same database transaction. A download verifies the stored file checksum and inserts a read audit event before delivery.

New PDFs preserve the supplied Word model and fill its mapped blanks; no demonstration banner, instruction or signature box is added. The downloaded paper is unsigned: the employee prints it and brings it to RH for handwritten signature and DRH stamp. Existing historical demonstration PDFs remain immutable.

Administrators can create Employee, HR or Administrator accounts from **Users ? Create account**, selecting an existing civil employee and confirming a unique username/strong password. Document catalog types can include editable, versioned text models with server-filled placeholders. See [account and template management](docs/admin-account-and-template-management.md) and the [HTML guide](docs/project-documentation.html#admin-provisioning).

Self-registration and administrator account approval have been retired. Existing linked accounts remain usable; the ministry will confirm the future identification/SSO method. The normal portal keeps authentication, role checks and employee ownership controls. Historical application records are retained when populated.

## Leave journey

An employee submits a request for an active leave type and follows its status and history in **Demandes de congé**. RH reviews a queue and approves or rejects each request; rejection requires a reason shown to the employee. Submission, decisions, balance changes, workflow history, and audit events are stored in MySQL transactions. Employees can only read their own requests and balances.

Days are counted as **calendar days**, including both start and end dates. Requests spanning two years charge each year separately. For types marked **Décompter du solde individuel**, RH enters an individual annual allocation with a reason. Approval debits that balance; submission does not reserve days. An approval with insufficient balance requires an explicit RH exception reason, recorded in the audit history. Overlapping approved leave is blocked. The catalog's default days are informational and do not allocate entitlement automatically; RH must confirm the ministry's rules for each leave type before using real personnel data.

Catalog changes, sessions, document and leave requests, career decisions, workflow actions, audit events, and PDF bytes are stored in MySQL. The RH **Employés** page reads paginated employee records and career events from MySQL. Career forms and choices are stored in versioned database records. Employee profiles and authorized activity history read MySQL. Private paper-ready notifications are implemented; email, SMS and browser push are not.

## Career decisions

**Gestion des carrières** expands/collapses three translated sections inside the RH sidebar. Each section opens its own workbook-shaped personnel list with full-name, internal-code and employment-status filters. Choose **Nouveau dossier** to open its form. **État civil** offers five steps (identity, birth, parents, family, contact). Initial recruitment has three steps; current administrative status has five. All use the same progress, validation, Back/Next and complete-review components. Closing returns to the same list. Workbook classifications and indices are read-only calculations; ambiguous workbook lookups show an unresolved reference message. See [docs/career-workbook-formulas.md](docs/career-workbook-formulas.md) for the copied formulas and limitations.

The normal authenticated portal saves all three workbook forms to MySQL through versioned, encrypted employee records. RH can create and modify, with a correction reason and audited revision history; deletion is unavailable. Each section register lists its saved records, and administrative forms select the same saved civil employee. Matricules/internal codes are generated transactionally using the confirmed 12-digit rule. Editing from review and leaving an unsaved form require confirmation; cancelling keeps the draft. Configure `PERSONNEL_ENCRYPTION_KEY` locally, then run `npm.cmd run db:migrate`. See [linked career persistence and security boundaries](docs/career-record-persistence.md).

RH can review an employee's current direction, position, grade, and decision history, then record an appointment, promotion, grade change, position change, or transfer. A new decision requires its reference and dates and a change relevant to its type. The server verifies the selected references, rejects a stale dossier or duplicate decision number, and saves the event, current employee state, and audit entries in one transaction. Existing decisions are retained. See [docs/career-decisions.md](docs/career-decisions.md) for the workflow and limits. This prototype does not decide legal eligibility for promotion or transfer.

Career reference tables are managed from the administrator's **Référentiels de carrière** sidebar page. Run `npm.cmd run db:migrate` for migration 010, which assigns the dedicated management permission only to admins. RH can still use the reference values in career forms, but cannot open or publish reference tables. Publications remain confirmed, versioned and audited.

## Employee career history

RH navigation now separates **Career Management** (civil, initial and current administrative status) from **Career Progression** (grade/senior-position/senior-function histories) and the independent **Professional record** menu (qualifications, training/retraining, special situations and end-of-employment records). Professional record also includes a read-only list of the workbook's employment-termination reasons. All four new record types select the same civil employee and persist encrypted payloads/revisions with audited, version-checked creation/correction; deletion is unavailable. Run `npm.cmd run db:migrate` for migration **026** before restarting. These archival entries do not automatically change accounts, current status or payroll. See [the exact workbook inventory and discrepancies](docs/career-supplements-workbook.md) and [the HTML developer guide](docs/project-documentation.html#career-supplements).

RH can also maintain **grade history, senior-position history and senior-function history** under Career Progression. Select an existing civil-status employee, add dated archival entries and make confirmed corrections with a reason. The three workbook tables retain their 7/7/15 event fields; entries and immutable revisions are encrypted, linked to that employee, and audited transactionally. Backdated entries do not replace initial/current administrative records. Run `npm.cmd run db:migrate` for migration 017 before restarting. See [career history usage and security](docs/career-history.md) and [the new workbook inventory](docs/career-history-workbook.md). The broader rank catalog remains pending approval; current database references are preserved.

## Personnel import and RH dossier

The organigram and original SQL sketch define the structure, but neither is an authoritative employee list. Obtain a DRH-approved employee and direction export before importing real personnel. The import command accepts two UTF-8 CSV files, checks identities and direction hierarchy, and defaults to a dry run. An applied import is insert-only, transactional, audited, and records the source hashes and database principal. See [docs/personnel-import.md](docs/personnel-import.md) for the exact fields and commands. Do not store real employee CSV files in this repository or use the fictional demo database for an authoritative import.

RH can search and open employee dossiers. The list shows limited fields; personal contact and birth data load only when an RH user opens a dossier. Both reads are authorized and audited. Dossier editing and source synchronization are not yet available.

## Tests

For measured API traffic and **real Word/PDF load**, use the separate isolated launcher documented in [load testing](docs/load-testing.md): `npm.cmd run test:load:pdf`. It needs local k6, Python/pypdf, Word and explicit disposable `TEST_DB_*` settings on a nondefault MySQL port. It never uses the ordinary portal or `.env`. The existing `npm.cmd run test:load` uses a converter stub and measures different limits.

For frontend checks without MySQL, run `npm.cmd run test:ui`. This runs the existing interaction smoke flows and unit tests for grouped navigation, permission filtering, employee-only previews, loading/error states, and document submission guards. It does not replace the database integration suite below.

Optional Chrome check: `node tests/ui/civil-status.browser.mjs`. It starts its own temporary synthetic fixture server and isolated headless browser, tests form review/edit, required fields, language switching, RTL/mobile layout and draft cleanup, and verifies that no API receives draft data. Set `CHROME_PATH` if Chrome is installed outside the default Windows location. It uses synthetic values and never connects to MySQL.

Sidebar scrolling check: `npm.cmd run test:scroll`. It verifies that the ministry identity remains fixed while the language/account controls scroll away and desktop navigation stays pinned through page end for all roles and languages, with reachable short-screen navigation and the normal mobile menu. It uses its own test-only fixture server and requires Chrome, without accessing personnel data or MySQL.

The HTTP integration suite creates temporary databases named `spe_drh_test_<random>`, runs all migrations, and removes those databases afterward. Set `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, and `TEST_DB_PASSWORD` to a **separate local test MySQL user** with database creation rights. Never set these to a production server.

```powershell
$env:TEST_DB_HOST='127.0.0.1'
$env:TEST_DB_PORT='3306'
$env:TEST_DB_USER='your_test_user'
$env:TEST_DB_PASSWORD='your_local_test_password'
npm.cmd test
```

Tests cover migration and server routes, retired registration endpoints, unique employee-account linkage, session durability, document and leave transitions, balance exceptions, PDF download, cross-employee denial, personnel import conflicts and rollback, RH-only dossier reads, and browser smoke flows. See [docs/architecture.md](docs/architecture.md) for module responsibilities. The original schema sketch is retained at `database/reference/BDD.sql`; versioned migrations are under `database/migrations/`.

## Career exports and printing

RH can export each filtered career register to Excel and print the three saved career sections from an employee dossier. Both actions require confirmation and server authorization, and create a transaction-scoped audit before delivery. See [usage and implementation details](docs/career-exports.md). No additional migration is needed for these outputs.

## Supervisor-provided employee papers

The catalog now maps the 13 supplied Word models to four document types and nine leave types. Employees request the appropriate type; RH reviews, completes the issuance fields and prepares an unsigned PDF from an annotation-cleaned copy of the supplied Word template. Annual leave abroad shares the domestic annual balance. New ministry request details, leave reasons, issuance data and PDF files are protected using `PERSONNEL_ENCRYPTION_KEY`.

Run `npm.cmd ci` and `npm.cmd run db:migrate` before restarting the normal server. Original-template PDF preparation requires Windows with Microsoft Word installed; conversion failures do not mark a paper ready. See [activation, workflow, security and unresolved source-model questions](docs/ministry-papers.md). The maternity model has conflicting 98/150-day wording and requires explicit RH review; issuance of the unfinished generic exceptional model is blocked until an approved replacement is provided. Red formatting annotations are removed from runtime copies; the fixed 2018 is preserved, and inserted values may change line wrapping. The employee prints the unsigned paper and visits RH for handwritten signature and DRH stamp. The portal records private ready notifications and a separate audited RH declaration of physical completion; the approved final layout and signatory rules are still pending. Existing issued PDFs remain unchanged for traceability; new preparations use the supplied Word models.

## Before any real deployment

Replace demo credentials with individual accounts and MFA, approve the official document template and physical signing and DRH stamping process, configure TLS and network access, establish backups and retention rules, and review the prototype against the ministry's security and privacy requirements. Never enter real personnel data into the demo database.

## Presentation cleanup and workflow reliability

Run `npm.cmd run db:migrate` before starting this version. Migration 018 adds actor-scoped submission operation keys; matching retries return the original request. Migration 019 retires the account-review permission. Fixed-duration source templates are checked before leave submission and RH approval. PDF conversion runs outside business transactions; finalization checks record versions and the live RH session before committing the file, workflow, notification and audit.

Admin **Historique** provides action, result, local-date and actor/reference search filters, user identifiers and timestamps including seconds. Critical actions and leaving unsaved forms use confirmation dialogs. Unimplemented HR document previews, registration screens and internal implementation remarks were removed. See [the change and cleanup record](docs/presentation-cleanup.md).

## Administrator provisioning and editable document text

Administrators can create employee-linked Employee, HR and Admin accounts, and create/edit versioned document text with automatic dossier fields. All saves require confirmation and server authorization/audit. Original Word templates and existing issued PDFs are preserved. Run migrations through **032** using the separate migration identity and review updated runtime grants before restarting. **Document catalog -> Shared letterhead** accepts a complete DOCX header design (up to 8 MiB), including its fonts, logo and layout, for future Word-generated ministry documents and leave papers. Private extraction, version checks and audited confirmation preserve original assets and issued PDFs. See [administrator account and template management](docs/admin-account-and-template-management.md).

## Retired Payroll and Help modules

Payroll and Help have been removed from navigation, page routes and application code. Migration 028 retires the payroll permission while preserving historical audits. Empty payroll tables can be removed with the guarded cleanup command; populated tables are preserved. See [safe database retirement](docs/project-documentation.html#retired-modules). No Help-specific database table existed.

Numeric usability settings are documented in [Practical numeric limits](docs/numeric-limits.md): 10-character managed passwords, 30-minute idle sessions and eight-hour fresh logins, larger template/uploads/PDFs and 1,000-row filtered career exports. Apply migration 032 before restarting; roles, ownership, encryption and audit controls are unchanged.
