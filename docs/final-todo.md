# Final project TODO list

This list tracks agreed remaining work. Add other tasks as they are confirmed.

## Persistence and security

- [x] Persist form options/geography, employee profiles, existing payroll reads, audit activity and login/signup quotas; verify restart behavior and access boundaries.
- [x] Update the MySQL driver, harden role checks, audit sensitive reads and require verified TLS for remote database connections.
- [ ] Update the installed Node runtime to the current Node 24 LTS security patch and rerun tests.
- [ ] Configure ministry SSO/MFA and HTTPS, approve network/proxy settings and replace local demo credentials before deployment.
- [ ] Separate migration/runtime database principals, independently retain audit logs, and test encrypted storage/backups/key restoration.
- [ ] Complete payroll calculation, controlled payroll edits and approved payslip delivery. Current payroll integration reads existing records only.
- [ ] Confirm official document templates/signing, personnel sources, retention rules and operational monitoring.

See [the persistence map](data-persistence.md) and [security review](security-review.md) for exact scope.

## Career reference data

- [ ] Complete approval and statutory integration of the career references.
  - [x] Migration 009 stores the six workbook lookup tables in typed MySQL snapshots; records and revisions are linked to their reference snapshot.
  - [x] Admin-only reference editing, confirmation, optimistic concurrency, transaction-scoped audit, database-backed RH dropdowns and server calculations are integrated. Historical records retain their original values and reference version.
  - [ ] Obtain ministry approval of the provisional workbook values. Define effective-date applicability and reconcile with statutory `grades` and `positions` before official use.
  - [x] Preserve the original Excel formula inventory and JavaScript seed/presentation baseline.
  - [x] Verify source reconstruction, unauthorized-access rejection, rollback, version pinning and restart persistence in disposable MySQL.
  - [ ] Define an explicit process for adopting a newer scale on an existing employee dossier; never silently recalculate it.
  - [ ] Add ministry-approved reference imports and an approval workflow with supporting source documents.

**Completion criteria:** the three career forms use the approved database references; their existing workflows still pass; historical calculations retain their original reference versions; reference changes are authorized and audited.
