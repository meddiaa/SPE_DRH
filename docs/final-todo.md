# Final project TODO list

This list tracks agreed remaining work. Add other tasks as they are confirmed.

## Career reference data

- [ ] Complete approval and statutory integration of the career references.
  - [x] Migration 009 stores the six workbook lookup tables in typed MySQL snapshots; records and revisions are linked to their reference snapshot.
  - [x] RH reference editing, confirmation, optimistic concurrency, transaction-scoped audit, database-backed dropdowns and server calculations are integrated. Historical records retain their original values and reference version.
  - [ ] Obtain ministry approval of the provisional workbook values. Define effective-date applicability and reconcile with statutory `grades` and `positions` before official use.
  - [x] Preserve the original Excel formula inventory and JavaScript seed/presentation baseline.
  - [x] Verify source reconstruction, unauthorized-access rejection, rollback, version pinning and restart persistence in disposable MySQL.
  - [ ] Define an explicit process for adopting a newer scale on an existing employee dossier; never silently recalculate it.
  - [ ] Add ministry-approved reference imports and an approval workflow with supporting source documents.

**Completion criteria:** the three career forms use the approved database references; their existing workflows still pass; historical calculations retain their original reference versions; reference changes are authorized and audited.
