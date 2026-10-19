# Portal code layout

The project uses Node.js and browser JavaScript without a framework or build step. The browser still loads `index.html`, `styles.css`, and `src/main.js`; the Node server still starts from `server/server.mjs` and serves the same page routes and API paths.

| Location | Responsibility |
| --- | --- |
| `src/main.js` | Browser entry point, page navigation, and delegated DOM events. |
| `src/app/state.js` | Temporary page state and the pages allowed for each role in the UI. Server routes enforce actual access. |
| `src/app/access.js`, `src/features/access/` | UI permission checks and the admin users page/API client. |
| `src/api/submission-key.js` | Actor/flow/payload-scoped operation keys retained for submission retries. |
| `src/api/request.js` | Same-origin, no-store API request defaults and JSON response parsing. |
| `src/features/auth/` | Login/session/logout API, controller, and login view. |
| `src/features/admin/`, `employee/`, `hr/`, `documents/`, `leaves/` | Screens and prototype actions for each work area; the documents and leaves controllers load their catalogs. |
| `src/ui/` | Shared HTML components and escaping for values shown in pages. |
| `src/ui/navigation.js`, `src/ui/icons.js` | Shared role-based sidebar groups, active parent sections, mobile menu behavior and local labeled icons. Opening the menu updates the DOM without replacing form fields. |
| `src/shared/i18n.js` | French, English, and Arabic text, date formatting, and shared local search matching. |
| `src/demo/data.js`, `src/demo/payroll.js` | Fictional presentation and preview records. Normal employee profile, payroll and history screens use authorized database reads. |
| `server/server.mjs` | Node server composition and development-only startup checks. |
| `server/features/` | Authorized HTTP handlers for authentication, catalogs, document requests, and leave requests. |
| `server/db/` | MySQL pool, migrations, demo seed, repositories, and transactional audit/workflow writes. |
| `server/features/access.mjs` | Three fixed roles with server permissions and the protected account-list endpoint. |
| `server/features/catalog.mjs` | Persistent document catalog with administrator-only creation and retirement. Retired titles remain available for historical request labels. |
| `server/features/leaves.mjs` | Persistent leave type catalog with administrator-only creation and retirement. |
| `server/features/documents.mjs` | Employee submission, RH transitions, and authenticated PDF download. |
| `server/features/leave-requests.mjs` | Employee leave submission and tracking, RH decisions, and balance allocation. |
| `server/features/personnel.mjs` | RH-only, audited employee list and dossier endpoints. |
| `server/features/careers.mjs`, `server/db/careers.mjs` | RH-only career reference lists and transactional, audited decisions. |
| `server/db/leave-requests.mjs` | Calendar-day accounting, yearly charges, transactional decisions, and audit writes. |
| `server/db/personnel.mjs` | Paginated employee reads and career history for the RH dossier. |
| `server/db/form-references.mjs`, `server/features/form-references.mjs` | Versioned civil/administrative options and geography, with database validation and historical snapshots. |
| `server/db/payroll.mjs`, `server/features/payroll.mjs` | HR-only, audited reads of saved payroll periods, records and elements. |
| `server/features/profile.mjs` | Employee profile derived exclusively from the authenticated session's employee link. |
| `server/db/activity.mjs`, `server/features/activity.mjs` | Authorized audit activity with a minimized projection and pagination. |
| `server/db/rate-limits.mjs`, `server/db/read-audit.mjs` | Durable login quotas and shared transaction-scoped sensitive read audits. |
| `server/db/personnel-import.mjs`, `server/db/import-personnel.mjs` | Validated, transaction-based CSV import and its dry-run/apply command. |
| `server/lib/catalog-validation.mjs` | Shared validation for French, English, and Arabic catalog names. |
| `server/lib/` | Shared HTTP validation, security headers, cookies, tokens, and password hashing. |
| `server/static.mjs` | Role-gated pages and the explicit public-file allowlist. Server modules and database files are not public. |
| `database/reference/BDD.sql` | Unchanged versioned copy of the original SQL sketch. |
| `database/migrations/` | Ordered schema changes applied by `npm run db:migrate`; the base migration derives from the original sketch. |
| `tests/` | HTTP integration tests and browser interaction smoke tests. |

`styles.css` stays as one small stylesheet so the browser makes a single CSS request. Split it when there are enough distinct styles to justify more files or a build step.

## Adding a real feature

1. Put browser rendering and behavior in the relevant `src/features/<feature>/` directory. Reuse `src/ui/` only for controls shared by several features.
2. Put server authorization, validation, and storage behind a matching `server/features/` module. Hiding UI controls does not enforce permissions.
3. Add any browser module to the allowlist in `server/static.mjs`. The integration test crawls the page's module imports and checks they all load.
4. Add API and UI tests for the new behavior. Run `npm.cmd test` in Windows PowerShell before committing (`npm test` works in shells where the npm script is available).
5. Add database changes as versioned migrations. Keep credentials and real personnel data out of Git.

Account requests, rejection reasons, approved accounts, catalog changes, sessions, document and leave requests, leave balances, workflow actions, audits, issued PDF bytes, imported personnel, and import provenance are durable MySQL records. The three sample passwords are development-only; the server binds to loopback and refuses production mode. A real deployment still needs a DRH-approved authoritative employee source, approved signing, TLS, MFA, backups, and retention controls.

The server checks roles, permissions and ownership on protected APIs. Role choices are limited to Employee, RH, and Administration. Normal profiles, payroll reads and audit activity are database backed; payroll calculation/write workflows and other preview modules still require their own implementation. See [the persistence map](data-persistence.md) and [security review](security-review.md) for boundaries and remaining deployment work.

Account registration/review is retired; active navigation exposes implemented modules. Shared action confirmation and semantic button intent live in `src/ui/` and `styles.css`. The admin audit API uses filtered, paginated, minimized records; denied API access is recorded by `server/lib/security-events.mjs`. See [presentation cleanup](presentation-cleanup.md).
