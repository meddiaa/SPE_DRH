# Employee career histories

## RH workflow

Under **Parcours professionnel / Career Progression**, the three history destinations are available in
Arabic, French and English:

- **المسار المهني في الرتب** — Historique des grades / Grade history.
- **المسار المهني في المناصب العليا** — Historique des postes supérieurs / Senior position history.
- **المسار المهني في الوظائف العليا** — Historique des fonctions supérieures / Senior function history.

Search by the saved employee's name or internal code, select their civil-status
record, and consult the entries from oldest to newest. Choose **Ajouter un
événement antérieur**, enter the relevant archival fields, review and confirm.
The saved entry immediately appears in the selected employee's list. Opening an
entry permits consultation or a confirmed correction with a mandatory reason.
There is no delete action. Closing a modified form requires confirmation.

The workbook's 7, 7 and 15 event columns are retained in their original order.
Names and employee identifiers come from civil status and cannot be supplied as
independent history fields. All available termination fields are present for
senior functions; they may remain blank for an ongoing appointment. Optional
document number/date fields must be completed as pairs. Dates cannot be in the
future or precede the saved birth date. Retroactive appointments and financial
visas dated before a signed decision remain permitted. The senior-position sheet
contains no separate appointment-date column; its decision date orders that list.

History is separate from the initial/current administrative snapshots. Adding a
backdated entry or correcting history **does not overwrite** those records, an
employee's current grade or the original career-decisions workflow. Each history
belongs to the same employee foreign key as the civil dossier.

### Linked dossier navigation

Employee selectors use the shared employee-card component, with the saved Arabic
and Latin names and the employee number/internal code. Selecting an employee
opens a named dossier with links to civil status, initial/current administrative
status and all three career histories. Every link carries that employee's ID;
it does not create another employee or copy a draft between people. Responses
whose employee ID does not match the selected ID are rejected by the frontend.

**Back to list** restores the history selector's original search and page. The
directory and history pagination have separate return context. Returning during
a pending selection invalidates that response. Initial/current forms opened
from the civil-employee picker return to that picker; forms opened from their
register return to that register. Closing a form or saving still returns to its
parent register. Unsaved changes retain the existing confirmation requirement.
Return contexts live only in memory and are cleared with the session/navigation.

Database ownership remains enforced by employee foreign keys, civil-version
checks, scoped queries, transaction audits and authenticated encryption. Linking
screens does not synchronize or overwrite initial/current status from a history
event. No schema migration or rewriting of saved personnel records is needed.

Verification for this navigation update: 250 UI tests and six smoke scripts
passed, followed by 12 targeted MySQL/static-route tests. Real Chrome tests
covered selecting/returning to filtered lists, all six linked sections with one
employee ID, Arabic mobile layout, save/reopen/correction of the administrative
forms, unsaved-change confirmations, XLSX and dossier printing. Database tests
verified both employees separately across civil/initial/current records and
all three history kinds, including denied cross-employee entry edits and
encrypted/audited persistence. Test data used a separate disposable database.

## Workbook and references

The [workbook inventory](career-history-workbook.md) identifies the exact source
cells, tables, dropdowns, formulas and source SHA-256. No VBA is executed. The
history tables contain no body formulas; grade category and position allowance
prefills reuse the database references and are verified on save. Following the
19 October 2026 clarification, the senior-function title is free text and RH
selects its category from the pinned seniority scale. The history retains its
15 original columns; category is no longer inferred from the title. Existing
stored entries and encrypted revisions are not rewritten. Duplicate detection
keeps its original event identity, so changing only a category cannot create a
second copy of the same appointment.

As explicitly confirmed by the user, existing reference snapshots remain in
use. The broader rank catalog in the new workbook is not imported: six groups
have conflicting categories. Existing scales are still provisional pending DRH
approval, including their historical applicability and effective dates. An entry
pins the reference snapshot used at creation; corrections retain that snapshot.
Publishing another reference version never silently recalculates saved history.
Missing or ambiguous references block calculation instead of inventing a value.

## Database, authorization and traceability

Migration **017_employee_career_history.sql** adds
`employee_career_history_entries` and `employee_career_history_revisions`.
No existing employee or career data is rewritten.

- Reads require an authenticated RH account and `employees.view`. Creates and
  corrections additionally require `employees.manage`, same-origin verification
  and CSRF. Employees and administrators are denied even if accidentally granted
  these permissions. Internal revision reads also require `history.view`; no
  technical version-history interface is introduced.
- Payloads and correction reasons use AES-256-GCM. Authentication context binds
  each ciphertext to its employee, history kind, event ID, revision and purpose.
  Copying ciphertext to another employee or event fails authentication.
- Saves lock the employee/civil record and compare the civil version. Corrections
  additionally lock and compare the event version. Stale writes return 409.
- A keyed event fingerprint and unique constraint reject exact duplicate events
  and conflicting corrections without storing their content in plaintext hashes.
- Entry, immutable revision and audit commit in one MySQL transaction. Reads are
  audited before delivery. Failed audits roll back writes or withhold the read.
  Audit metadata includes IDs, versions, pinned reference ID and workbook hash;
  names and document text are not copied into audit values.
- Searches and history reads are paginated. Date indexes and ownership predicates
  keep queries bounded. Deletion is unavailable through the API.
- The browser clears history state on logout, role/session changes and navigation;
  stale asynchronous responses cannot restore another selected employee's data.
  Personnel data are not stored in URLs or browser storage.

API routes:

```text
GET  /api/hr/employees/:employeeId/career-history?kind=rank&page=1
POST /api/hr/employees/:employeeId/career-history/:kind
POST /api/hr/employees/:employeeId/career-history/:kind/:entryId
```

Kinds are `rank`, `senior-position` and `senior-function`. Creation requires
`data` and `expectedCivilVersion`; corrections also require `expectedVersion`
and `reason`. The UI supplies `referenceVersion` to detect a changed reference
snapshot. All values are validated again on the server.

## Running and verification

Run `npm.cmd run db:migrate`, then restart `npm.cmd start`. The isolated
presentation exposes the destinations as read-only notices; database-backed
history entry is available in the normal authenticated portal.

`npm.cmd run test:career-history` covers source fields, validation, API boundaries,
encryption, snapshots, duplicate protection and audit failures. Set `TEST_DB_*`
to a disposable MySQL instance to run real persistence/concurrency tests. Tests
never load `.env` or use the application database credentials.

For the optional real Chrome workflow, additionally set
`CAREER_HISTORY_BROWSER=1` before running that command. It creates and corrects
all three forms through the real UI and isolated database; it also verifies
field calculations/errors, confirmations, languages, RTL, module loading and
page refresh. Without test database credentials, the MySQL case is explicitly
skipped. `npm.cmd test` includes the new test group and existing regressions.

Verification on 19 October 2026: the full suite completed successfully against
the disposable MySQL instance (454 passing tests, one optional Word-converter
case skipped). The additional Chrome run created and corrected each of the
three event types through the real authenticated UI. SQL tests confirmed
restart persistence, wrong-employee/kind rejection, single-winner concurrent
corrections, encrypted payload/reason storage, duplicate rejection and audit
failure rollback. The existing three dossier snapshots remained byte-identical.
Migration 017 was then applied to the configured local development database;
employee/dossier counts were unchanged, and no career-history examples were
inserted into that database. The local portal was restarted and its new modules
and anonymous-access boundary were checked.
