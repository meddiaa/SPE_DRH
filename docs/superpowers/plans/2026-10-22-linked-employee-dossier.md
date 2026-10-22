# Linked employee dossier implementation plan

**Goal:** Show the selected employee's saved civil, initial-recruitment and current administrative records in Employees without duplicating protected values in plaintext.

**Architecture:** Keep the existing employee primary/foreign keys. Extract a transaction-bound career dossier reader from the existing audited career API, compose it into the authorized Employees detail read and reuse the existing field/review/reference components. Directory queries remain limited projections. No migration or framework is needed.

**Scope:** Existing native Node HTTP server, browser ES modules, MySQL and personnel encryption. Preserve the unrelated local HTML color edit. No commit or push requested.

## Tasks

- [x] Reproduce missing saved sections with failing database/API and UI regressions. Cover complete and incomplete records, distinct employees, matching response identity, audit failure, authorization, unavailable protection and encrypted-context mismatch.
- [x] Extract `readCareerRecords(db, employeeId, protection)` without transaction/audit ownership; retain the existing `getCareerRecords` audited wrapper. Compose only the selected ID into the Employees detail read under fresh HR authority and one required audit transaction.
- [x] Reuse the civil/administrative review groups and each record's pinned references for read-only detail sections. Fill the visible overview from saved civil/initial/current values; retain legacy fallback for employees without a saved section. Keep directory, return/filter context and session cleanup behavior.
- [x] Run targeted regressions, actual browser checks with synthetic records on disposable MySQL, independent bounded review and the full suite. Update HTML documentation, preserve its local edit, and activate the fix on the local portal.

## Verification

- The initial UI regressions failed for missing saved fields, absent section states and accepting a mismatched employee response. The real API regression failed because Employees returned no linked career projection. All passed after implementation.
- Real MySQL checks cover complete/missing sections, distinct employees, contextual-payload swapping, current civil corrections, audited reads, audit-outage rollback, limited directory fields and restart persistence. The browser gate covers Arabic/French/English, mobile layout, read-only rendering and return/filter cleanup.
- Independent bounded review reported no actionable defects. Its suggested pinned-reference view assertion was added and passes.
- The full suite passed 740 tests, zero failures, zero skips and zero cancellations, plus six smoke checks. Word, the existing browser gates and `PERSONNEL_DOSSIER_BROWSER=1` were enabled against disposable MySQL port 64140. HTML source links and JavaScript syntax were checked.
- Restarted the normal portal and performed a read-only check against an existing saved civil employee: the same ID resolves to the Employees dossier, all three section containers render and returning clears detail state. No configured personnel values were printed or changed. No migration was added; the unrelated local HTML color edit was preserved.

## Review focus

- Join by employee ID only; never match a person by display name or matricule text.
- Decrypt with employee/section/version context; a corrupt or mismatched payload must not produce a partial dossier.
- No decryption or complete dossier in directory lists, storage, URLs, logs or audit payloads.
- Audit commit is required before returning protected details. An expired/revoked/changed HR session must not authorize the composed read.
- Missing sections remain explicitly missing; no default/example values or automatic writes. Existing read-only calculated values are displayed, not recalculated under newer references.

## Follow-up: read-only archival career histories

- [x] Reproduce the absent grade/senior-position/senior-function histories in Employees.
- [x] Reuse a transaction-bound, paginated history reader and contextual decryption; compose all three kinds into the same authorized/audited personnel read.
- [x] Render saved dates/fields using existing history definitions and read-only field markup. Keep pagination as read actions; expose no add/edit/save/delete controls in Employees. Preserve the existing editable career-management workflows.
- [x] Verify employee isolation, empty histories, pagination/stale replies, decryption/audit failures, actual multilingual browser behavior and the complete suite; update documentation and reload the normal portal.

### Follow-up verification

- The history UI/controller regressions and real MySQL dossier assertion failed before the implementation; targeted and browser checks passed afterward. The browser checks cover all three history kinds, Arabic/French/English, mobile width and navigating to the 51st record without editing controls.
- Independent bounded review found no actionable defects and independently passed 51 focused tests.
- The full suite passed 744 tests, zero failures/skips/cancellations and six smoke checks, with all existing browser gates, Word integration and PERSONNEL_DOSSIER_BROWSER enabled against disposable MySQL port 64140. Changed source syntax and all 268 HTML links/67 IDs were checked.
- Restarted the normal portal and verified an existing employee's saved histories render as three read-only sections; no mutation controls are available and returning clears the detail. Readiness is healthy and anonymous dossier access is denied. No personnel values were printed or modified and no migration was added.
