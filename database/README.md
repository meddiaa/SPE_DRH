# Database files

Migration **032** raises the issued-PDF length check from 1 MiB to 5 MiB. Apply it before activating the updated renderer. It does not rewrite issued bytes or personnel data; encrypted content remains in the existing LONGBLOB column.

Migrations **030–031** add immutable shared letterhead revisions, a singleton active pointer and private extracted DOCX bytes/filename. Apply with `npm.cmd run db:migrate` before starting the upload editor. Runtime needs SELECT/INSERT on `ministry_letterhead_revisions` and SELECT/UPDATE on `ministry_letterhead_state`; review the generated grant plan. Previous text revisions remain readable. No personnel, source assets or issued files are modified. Existing queued jobs may require explicit retry because the header participates in issuance fingerprints. See [admin templates and letterhead](../docs/admin-account-and-template-management.md).

Migration **029** adds encrypted, durable PDF jobs and a singleton admission/converter safety gate. Apply it before starting the queue-enabled server. Preserve the stable personnel encryption key. Runtime requires `SELECT, INSERT, UPDATE` on `paper_jobs`, and `SELECT` plus column-restricted updates to `converter_owner_token`/`converter_safe_after` on `paper_job_queue_control`; the grant-plan command emits these permissions for DBA review. Existing personnel, request, file and audit records are preserved. See [queue lifecycle, recovery and limits](../docs/pdf-generation-queue.md).

Migration **026** adds the four employee-linked workbook supplements (qualifications, training, special situations and end of employment), encrypted retained revisions and immutable reference snapshots. Initialization seeds the reviewed workbook dropdowns only when no active snapshot exists; it fails on an unapproved source change instead of silently replacing active references. Retention triggers require the same migration-principal trigger privileges as earlier trigger migrations. Run migrations using the separate migration identity, then start with the restricted application identity. The original three dossier records, account links and issued documents are preserved.

`reference/BDD.sql` is an unchanged snapshot of the original SQL sketch from the parent `stage_ministere` folder. The Node.js prototype uses MySQL tables created by the numbered scripts in `migrations/`; it does not execute the snapshot directly.

Add numbered, reviewable SQL migrations here rather than editing the snapshot in place. Run `npm.cmd run db:migrate` against a dedicated development database before starting the server. Migration 005 adds stable source codes and import provenance for personnel and directions. See [the personnel import instructions](../docs/personnel-import.md). Do not place employee records, database exports, or credentials in this repository.

Migration 008 adds linked, encrypted civil/initial/current career records, revision history and the automatic matricule counter. Configure a stable `PERSONNEL_ENCRYPTION_KEY` locally before using these forms. See [career persistence and key backup instructions](../docs/career-record-persistence.md).

Migration 009 adds typed, versioned career lookup tables and reference foreign keys on administrative records and revisions. `db:migrate` seeds the supplied workbook values as **provisional**, preserves existing encrypted records, and pins their original reference version. Migration 010 grants `career_references.manage` exclusively to the admin role. Administrators consult and publish corrections from **Référentiels de carrière** in their sidebar; RH forms continue to use these references for calculations without access to management. See [reference management](../docs/career-reference-management.md). Ministry approval and reconciliation with the existing `grades` and `positions` catalogs remain necessary before official use.

Migration 011 stores versioned form options and the existing Algeria geography baseline in MySQL. Career records/revisions pin their form-reference snapshot. Migration 013 persists hashed login and signup quotas so restarting the server cannot reset them. Numbering gaps are supported; do not renumber completed migrations. See [the persistence map](../docs/data-persistence.md).

Remote database connections require `DB_TLS_CA_FILE` pointing to the trusted database CA certificate; certificate and hostname verification are enforced. Keep credentials in the ignored local `.env`, and back up encryption keys separately from database backups.

Migration checksums normalize LF/CRLF line endings so Windows Git checkouts do not invalidate completed migrations. Previously recorded LF/CRLF checksums remain valid without rewriting migration history or rerunning SQL. Actual file-content changes and `STARTED` (interrupted) migrations still block migration and startup. Never delete migration history or replace a checksum to bypass these checks; investigate the original migration first.

`server/db/cleanup-obsolete.mjs` is a separate offline cleanup utility, not a migration. Stop the portal before use. It defaults to a read-only inventory; applying requires the exact allowlist (`node --env-file-if-exists=.env server/db/cleanup-obsolete.mjs --apply --allow=account_applications`). It checks for migration history, inbound foreign keys and rows, then takes a write lock and recounts before dropping. A populated or newly written table is preserved. Successful and blocked DDL attempts are recorded in `audit_logs` as the system actor. MySQL DDL autocommits, so inspect the audit events and resulting schema after a run.
# Security migrations and runtime privileges

Migrations 020–025 add session inactivity, audit request correlation, transactional identifier reservations, a minimal audit-export outbox, an explicit career-export grant and request pagination indexes. Apply with `npm.cmd run db:migrate` before starting updated code; do not rewrite old checksums. The migration account needs TRIGGER and schema-change privileges. Database and stable-key backups remain required.

Optional DB_MIGRATION_USER/DB_MIGRATION_PASSWORD separate migration credentials from the portal's DB_USER/DB_PASSWORD. `npm.cmd run db:runtime-grants -- drh_runtime localhost` prints a plan for a new DBA-provisioned runtime account; it does not create users, change grants or revoke inherited privileges. Set DB_SEED_DEMO=0 when using restricted runtime credentials. Read [security remediation](../docs/security-remediation.md) for deployment limits, export custody, key rotation and verification commands.

Migration **027** adds the administrator account-creation permission and immutable document text revisions pinned by requests. Account creation uses existing users/profiles/role links and their unique employee association. Runtime grants now allow account/profile/role-link inserts while preserving column-restricted user updates and append-only revision history. See [activation and safeguards](../docs/admin-account-and-template-management.md).

## Retired Payroll and Help modules

Migration **028** removes the retired `payroll.view` permission and records the module retirement in the audit log. Help has no dedicated database table. Existing migrations and historical audit events remain unchanged; populated payroll tables are preserved.

After migration, stop the portal and inspect the four legacy payroll tables with:

```powershell
npm.cmd run db:cleanup -- --allow=payslips,payroll_elements,payroll_records,payroll_periods
```

If they are empty and have no external dependencies, apply the guarded cleanup:

```powershell
npm.cmd run db:cleanup -- --apply --allow=payslips,payroll_elements,payroll_records,payroll_periods
```

Cleanup uses the migration database credentials when configured, removes children before parents, locks and recounts each table before dropping it, and records the operation in `audit_logs`. A populated table or an unexpected inbound foreign key blocks deletion. Restart the portal afterward. Fresh installations also use this explicit cleanup after migration; old migration files must not be rewritten. Newly generated runtime grant plans exclude retired payroll tables; reviewing any previously granted privileges remains a DBA task.
