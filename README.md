# Portail RH — prototype Node.js et MySQL

This repository is a local prototype for the ministry HR portal. The browser uses plain JavaScript. The Node.js server uses MySQL 8 or compatible MariaDB for accounts, employee links, account applications, sessions, catalogs, document requests, workflow history, audit records, and issued demo PDFs.

## Local setup

Use Node.js 24 or newer and a **disposable development database**. Create an empty MySQL database and a dedicated user with rights to create and alter tables in that database. Do not point the migration command at an existing DRH database: it refuses schemas that already contain tables without its migration history.

```powershell
npm.cmd ci
Copy-Item .env.example .env
# Edit .env locally: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
npm.cmd run db:migrate
npm.cmd start
```

Open `http://127.0.0.1:3000/`. The server binds only to loopback. `.env` is ignored by Git. `DB_SEED_DEMO=1` inserts fictional staff and the three requested example accounts into the chosen database; remove it when you no longer need those accounts. Seeded data and later changes survive a restart.

| Workspace | Username | Password |
| --- | --- | --- |
| Administration | `admin` | `admin` |
| RH | `rh@example.com` | `rhrh` |
| Employee | `employee@example.com` | `employee` |

These credentials are for a **local demonstration only**. The server refuses production mode until a real identity provider and deployment security are designed.

## Document journey

An employee selects an active document type and submits a request. RH takes it, approves or rejects it with a reason, and issues an approved request. Issuance stores a marked, unsigned demonstration PDF. The owner can download it from **Mes documents délivrés**; another employee cannot read the request or download the PDF. Every successful state change inserts a workflow action and an audit event in the same database transaction. A download verifies the stored file checksum and inserts a read audit event before delivery.

The PDF says **DOCUMENT DE DÉMONSTRATION — SANS VALEUR OFFICIELLE**. It is not an official attestation, certificate, or signed ministry document. An approved ministry template and signing process are still needed before real issuance.

Account approval compares employee number, first name, last name, date of birth, and work email with an existing `employees` row before creating a linked account. The UI verification checkbox alone cannot attach an account to another employee. The three roles remain fixed.

## Leave journey

An employee submits a request for an active leave type and follows its status and history in **Demandes de congé**. RH reviews a queue and approves or rejects each request; rejection requires a reason shown to the employee. Submission, decisions, balance changes, workflow history, and audit events are stored in MySQL transactions. Employees can only read their own requests and balances.

Days are counted as **calendar days**, including both start and end dates. Requests spanning two years charge each year separately. For types marked **Décompter du solde individuel**, RH enters an individual annual allocation with a reason. Approval debits that balance; submission does not reserve days. An approval with insufficient balance requires an explicit RH exception reason, recorded in the audit history. Overlapping approved leave is blocked. The catalog's default days are informational and do not allocate entitlement automatically; RH must confirm the ministry's rules for each leave type before using real personnel data.

Catalog changes, account applications, sessions, document and leave requests, career decisions, workflow actions, audit events, and PDF bytes are stored in MySQL. The RH **Employés** page reads paginated employee records and career events from MySQL. **Carrières** now records dated decisions against those records; payroll remains a read-only sketch with fictional data. Notifications are not implemented.

## Career decisions

RH can review an employee's current direction, position, grade, and decision history, then record an appointment, promotion, grade change, position change, or transfer. A new decision requires its reference and dates and a change relevant to its type. The server verifies the selected references, rejects a stale dossier or duplicate decision number, and saves the event, current employee state, and audit entries in one transaction. Existing decisions are retained. See [docs/career-decisions.md](docs/career-decisions.md) for the workflow and limits. This prototype does not decide legal eligibility for promotion or transfer.

## Personnel import and RH dossier

The organigram and original SQL sketch define the structure, but neither is an authoritative employee list. Obtain a DRH-approved employee and direction export before importing real personnel. The import command accepts two UTF-8 CSV files, checks identities and direction hierarchy, and defaults to a dry run. An applied import is insert-only, transactional, audited, and records the source hashes and database principal. See [docs/personnel-import.md](docs/personnel-import.md) for the exact fields and commands. Do not store real employee CSV files in this repository or use the fictional demo database for an authoritative import.

RH can search and open employee dossiers. The list shows limited fields; personal contact and birth data load only when an RH user opens a dossier. Both reads are authorized and audited. Dossier editing and source synchronization are not yet available.

## Tests

For frontend checks without MySQL, run `npm.cmd run test:ui`. This runs the existing interaction smoke flows and unit tests for grouped navigation, permission filtering, employee-only previews, loading/error states, and document submission guards. It does not replace the database integration suite below.

The HTTP integration suite creates temporary databases named `spe_drh_test_<random>`, runs all migrations, and removes those databases afterward. Set `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, and `TEST_DB_PASSWORD` to a **separate local test MySQL user** with database creation rights. Never set these to a production server.

```powershell
$env:TEST_DB_HOST='127.0.0.1'
$env:TEST_DB_PORT='3306'
$env:TEST_DB_USER='your_test_user'
$env:TEST_DB_PASSWORD='your_local_test_password'
npm.cmd test
```

Tests cover migration and server routes, account identity matching, session durability, document and leave transitions, balance exceptions, PDF download, cross-employee denial, personnel import conflicts and rollback, RH-only dossier reads, and browser smoke flows. See [docs/architecture.md](docs/architecture.md) for module responsibilities. The original schema sketch is retained at `database/reference/BDD.sql`; versioned migrations are under `database/migrations/`.

## Before any real deployment

Replace demo credentials with individual accounts and MFA, approve the official document template and digital signing process, configure TLS and network access, establish backups and retention rules, and review the prototype against the ministry's security and privacy requirements. Never enter real personnel data into the demo database.
