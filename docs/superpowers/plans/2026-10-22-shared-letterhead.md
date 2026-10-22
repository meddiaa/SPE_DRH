# Shared ministry letterhead editor

**User decision:** One shared letterhead for every document type. Existing supplied assets and previously issued PDFs must remain unchanged.

**Architecture:** Add immutable, checksum-verified letterhead text revisions and a locked active pointer in MySQL. Edit four institutional headings (Arabic/Latin republic and ministry) through the existing administrator modal/review/confirmation patterns. Preserve the supplied Word header layout, fonts and logo. No HTML/XML, executable document upload, asset overwrite or electronic signature.

**Scope:** All Word-generated ministry document and leave PDFs, including custom document templates. Website branding and the separate browser-print career dossier are unchanged.

- [x] Reproduce inability to configure a shared header with failing validation/render/store/API/UI tests.
- [x] Add migration 030, immutable persistence, fresh administrator authorization, CSRF, audit, expected-version conflict handling and safe header-only rendering.
- [x] Add translated catalog action, four text fields, preview, correction reason and publication/discard confirmations using the existing management controller/dialog.
- [x] Include the active revision in document/leave issuance fingerprints, reject changed queued/in-flight jobs and record revision/hash in issued-paper provenance.
- [x] Verify malicious inputs, permission/CSRF denials, conflicts, audit rollback, restart persistence, source/body preservation, issued-byte retention, real Word rendering and browser behavior. Obtain bounded independent review and run the full project suite.
- [x] Update HTML/database documentation, migrate the configured development database through its migration identity, restart and perform read-only local checks.

**Limits:** Four nonempty plain-text headings, 180 characters each; logo/layout editing and DOCX upload are outside this change. Pending issuance uses the latest published header when queued; a changed header requires explicitly retrying an old queued job. No previously issued file is rewritten.

## Verification (22 October 2026)

- Observed the relevant regressions fail before implementation, then pass.
- Full project suite: 751 tests passed, zero failures/skips/cancellations, plus six smoke checks. Disposable MySQL port 64140, all existing browser gates and Word integration were enabled. No configured personnel database was used by integration tests.
- Account creation/login accepts a 12-character passphrase, rejects shorter input and preserves employee links, hashing and audits. Real catalog fixtures verify entries 101/1000 succeed and 1001 is blocked.
- Shared header checks cover every complete source model with no body/other-package changes, actual AR/FR/EN Word conversion, admin browser publication/reopen, unauthorized/CSRF denials, version conflicts, revision retention, audit rollback and restart persistence. Deterministic converter barriers exercise a header changed before queued leave processing and during document/leave conversion; explicit retries succeed with the new provenance.
- Independent bounded review found an XML-invalid Unicode edge case; a failing regression was added, the validator fixed and review completed without remaining actionable findings. Its final focused run passed 18 tests. Updated least-privilege grant checks separately passed both tests.
- Applied only additive migration 030 to the configured development database and restarted the normal portal. A read-only browser check verified the shared editor in all three languages and confirmed version 0: no shared publication or personnel edits were made by local verification. Original assets and issued files remain unchanged.
- JavaScript syntax, HTML local links/anchors and diff whitespace were checked. No commit or push was requested.
