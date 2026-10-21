# Document catalog creation, editing and discovery

**Goal:** Make a newly created document type durably available to its administrator and employees, and make its text editable through the existing confirmed, audited revision workflow.

**Architecture:** Retain the native browser controllers, Node handlers and MySQL catalog/template revisions. Investigate creation, filtered rendering, stale catalog reads, template editing and employee discovery in parallel. Reproduce faults before implementation. Preserve issued PDFs and request-pinned revisions.

## Tasks

- [x] Trace API/store creation, template read/write and returned catalog projections; reproduce and fix confirmed failures with synthetic regressions.
- [x] Trace browser creation/confirmation, filters, loading races, editor draft state and employee selection; add failing tests then minimal fixes.
- [x] Exercise the full workflow in actual browsers with independent admin/employee sessions and a disposable MySQL schema: creation, visibility, edit/reopen, employee request, stale version/security denial and restart persistence.
- [x] Update the HTML guide and focused workflow notes to describe actual behavior; include no production-readiness section.
- [x] Independently review fixes, run project verification and activate the updated local portal when necessary.

## Constraints and review focus

- No credentials or personnel records in tools/output; tests use synthetic data on isolated MySQL port 64140, never the configured personnel database.
- Preserve exact role/permission, CSRF, ownership, fresh transaction authority, audit rollback and immutable history.
- An older catalog read must not erase a newly created or edited item. Session changes must invalidate old responses.
- A successful creation must visibly identify the item even when prior filters would hide it. A failed save must retain its draft and display an honest error.
- Previously submitted requests retain their chosen template revision; edits apply to subsequent requests. Issued PDF bytes stay unchanged.
- Reuse existing components, three languages and confirmation dialogs; no framework or migration rewrite.

No commit or push is requested for this task.

## Follow-up: Convention visibility

Read-only diagnostics confirmed Convention is active, has a template and reaches the browser, but appears below the viewport because both SQL and creation append older entries first. This follow-up must prove actual viewport visibility, not only DOM membership.

- [x] Add failing tests for newest-first reads/creation, duplicate discovery without losing drafts, and browser viewport visibility.
- [x] Order document catalog reads newest first, prepend committed creations, and focus/highlight the affected row after filters reset.
- [x] Return the existing catalog projection only to authorized admins on duplicate creation; offer a translated action that reveals that entry without overwriting its template or the unsaved draft.
- [x] Verify admin editing, employee discovery/request and RH handling on a disposable database, review the changes, update the HTML guide, run the project suite and reload the local server.

Follow-up verification: three initial regressions failed on oldest-first reads, appended creations and missing duplicate discovery before implementation. Review identified an additional pending-read/duplicate race; its regression also failed before the minimal invalidation fix. All 15 focused tests now pass. The complete suite passed **732 tests, zero failures, zero skips and zero cancellations**, plus six smoke checks, using disposable MySQL port 64140, actual browser gates and Word integration. Browser checks verify that created/duplicate rows are above the viewport bottom and below the sticky identity header, then edit/reopen the template and submit it from a separate employee session. Independent review found no remaining substantive issue within this scope.

After restarting the local portal, read-only checks confirmed Convention is active, retains its saved template, appears first and visibly offers editing in Arabic/French/English, is found by its French name and appears in the employee's French request dropdown. No configured catalog/personnel records or template content were changed, and no new migration was needed.

## Results

The defects were excluding filters, stale/dropped catalog refreshes and missing refresh on administrator catalog navigation. Creation now reveals the new row and its existing editor; employees can refresh first-step choices. Catalog reads are isolated by authentication epoch and coalesced, mutations invalidate older reads, and ID-based merging prevents duplicate rows in either response order. Backend storage, migration history, source templates and issued PDFs were preserved.

Independent review reproduced an inverse read/create race; its regression failed with two rows before the ID-upsert fix and passed afterward. Final review found no further substantive issues within this scope. The complete suite passed 684 tests with zero failures and zero skips, plus six smoke commands, with disposable MySQL, real browser gates and Word/PDF integration. Documentation links passed validation. The local portal readiness endpoint returned 200, anonymous catalog access returned 401, and served source hashes matched the modified files. No new migration was needed.
