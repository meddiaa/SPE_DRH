# Database files

`reference/BDD.sql` is an unchanged snapshot of the original SQL sketch from the parent `stage_ministere` folder. The Node.js prototype uses MySQL tables created by the numbered scripts in `migrations/`; it does not execute the snapshot directly.

Add numbered, reviewable SQL migrations here rather than editing the snapshot in place. Run `npm.cmd run db:migrate` against a dedicated development database before starting the server. Migration 005 adds stable source codes and import provenance for personnel and directions. See [the personnel import instructions](../docs/personnel-import.md). Do not place employee records, database exports, or credentials in this repository.

Migration 008 adds linked, encrypted civil/initial/current career records, revision history and the automatic matricule counter. Configure a stable `PERSONNEL_ENCRYPTION_KEY` locally before using these forms. See [career persistence and key backup instructions](../docs/career-record-persistence.md).

Migration checksums normalize LF/CRLF line endings so Windows Git checkouts do not invalidate completed migrations. Previously recorded LF/CRLF checksums remain valid without rewriting migration history or rerunning SQL. Actual file-content changes and `STARTED` (interrupted) migrations still block migration and startup. Never delete migration history or replace a checksum to bypass these checks; investigate the original migration first.
