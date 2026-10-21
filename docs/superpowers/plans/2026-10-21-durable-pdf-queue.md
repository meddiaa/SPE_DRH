# Durable PDF generation implementation plan

**Goal:** Resolve the measured PDF admission failures and conversion timeouts without changing the ministry's supplied document layouts.

**Architecture:** Persist encrypted generation jobs in MySQL. Return an authorized, audited acceptance promptly, then let one database-coordinated worker convert outside transactions. Commit the issued file, workflow, ready notification and completed job together after rechecking authority and source versions.

**Stack:** Existing native Node HTTP server, browser ES modules, MySQL and Word adapter.

## Constraints and review focus

- Preserve existing work, applied migrations, personnel records and issued documents.
- Synthetic integration/load fixtures only, on isolated MySQL port 64140; never stress the normal portal.
- Preserve template bytes/layout, handwriting blanks and language-specific identity selection.
- Duplicate enqueue, concurrent workers, process restart and late results must not duplicate issuance.
- Logout, revoked authority, changed employee data or changed source must prevent stale issuance.
- Persist sensitive job inputs encrypted; expose only safe status metadata through authorized endpoints.
- Bound backlog, retries, polling and conversion deadlines; do not hide failed or unfinished work in test results.

## Parallel tasks

- [x] Backend worker: write failing queue regressions, add migration and encrypted job repository; wire authorization, worker recovery, single-converter coordination, audited transitions and shutdown.
- [x] Frontend worker: write failing async issuance regressions; add localized queued/progress/failure feedback and safe polling; recover status on revisit without storing bearer credentials.
- [x] Load worker: adapt k6 scenarios/accounting to accepted jobs and eventual completion, keeping burst admission simultaneous and strict artifact/ownership checks.
- [x] Orchestrator: add bounded configurable converter deadline with regression tests; review transaction/authorization/lifecycle contracts and integrate workers.
- [x] Run targeted concurrency/restart/security tests, then the full suite and corrected real-Word load test. Inspect every generated PDF with the corrected identity scanner.
- [x] Obtain independent review; resolve substantive findings and record exact measured results and remaining limitations in documentation.

The user has authorized implementation and parallel execution. No additional plan approval is needed. No commit or push is requested in this task.
