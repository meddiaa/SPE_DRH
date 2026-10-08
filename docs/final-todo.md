# Final project TODO list

This list tracks agreed remaining work. Add other tasks as they are confirmed.

## Career reference data

- [ ] Migrate the Excel-derived career reference tables from `src/features/hr/career-workbook-data.js` into versioned MySQL tables.
  - Cover rank/category mappings, senior-function/category mappings, grade indexes, seniority indexes, and senior-position allowances.
  - Confirm the authoritative reference data with DRH and record its source, approval and effective dates.
  - Create new versioned database migrations and a validated import; preserve existing employee records and identifiers.
  - Reconcile these references with the existing `grades` and `positions` tables before introducing new tables. Link personnel records to the applicable reference/version using foreign keys where appropriate.
  - Preserve previous reference versions so historical calculations remain reproducible. Do not silently recalculate past records using new values.
  - Restrict reference changes to explicitly authorized staff and audit who changed what, when and why in the same database transaction.
  - Perform authoritative calculations on the Node.js server. Load permitted reference options into the frontend for dropdowns and previews.
  - Keep the original Excel formula inventory and documented corrections as a source reference.
  - Verify Excel/reference parity, effective-date selection, unauthorized-access rejection, transactional audit rollback, and persistence after restart before replacing the JavaScript reference arrays.

**Completion criteria:** the three career forms use the approved database references; their existing workflows still pass; historical calculations retain their original reference versions; reference changes are authorized and audited.
