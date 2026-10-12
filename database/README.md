# Database files

`reference/BDD.sql` is an unchanged snapshot of the original SQL sketch from the parent `stage_ministere` folder. The Node.js prototype uses MySQL tables created by the numbered scripts in `migrations/`; it does not execute the snapshot directly.

Add numbered, reviewable SQL migrations here rather than editing the snapshot in place. Run `npm.cmd run db:migrate` against a dedicated development database before starting the server. Migration 005 adds stable source codes and import provenance for personnel and directions. See [the personnel import instructions](../docs/personnel-import.md). Do not place employee records, database exports, or credentials in this repository.

Migration 008 adds linked, encrypted civil/initial/current career records, revision history and the automatic matricule counter. Configure a stable `PERSONNEL_ENCRYPTION_KEY` locally before using these forms. See [career persistence and key backup instructions](../docs/career-record-persistence.md).

Migration 009 adds typed, versioned career lookup tables and reference foreign keys on administrative records and revisions. `db:migrate` seeds the supplied workbook values as **provisional**, preserves existing encrypted records, and pins their original reference version. Migration 010 grants `career_references.manage` exclusively to the admin role. Administrators consult and publish corrections from **Référentiels de carrière** in their sidebar; RH forms continue to use these references for calculations without access to management. See [reference management](../docs/career-reference-management.md). Ministry approval and reconciliation with the existing `grades` and `positions` catalogs remain necessary before official use.

Migration 011 stores versioned form options and the existing Algeria geography baseline in MySQL. Career records/revisions pin their form-reference snapshot. Migration 013 persists hashed login and signup quotas so restarting the server cannot reset them. Numbering gaps are supported; do not renumber completed migrations. See [the persistence map](../docs/data-persistence.md).

Remote database connections require `DB_TLS_CA_FILE` pointing to the trusted database CA certificate; certificate and hostname verification are enforced. Keep credentials in the ignored local `.env`, and back up encryption keys separately from database backups.

Migration checksums normalize LF/CRLF line endings so Windows Git checkouts do not invalidate completed migrations. Previously recorded LF/CRLF checksums remain valid without rewriting migration history or rerunning SQL. Actual file-content changes and `STARTED` (interrupted) migrations still block migration and startup. Never delete migration history or replace a checksum to bypass these checks; investigate the original migration first.
