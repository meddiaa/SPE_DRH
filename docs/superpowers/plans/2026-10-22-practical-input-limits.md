# Practical input limits

**Goal:** Ease unnecessary account/catalog limits while preserving personnel validation, authorization, auditing and resource budgets.

**Architecture:** Keep native Node, browser modules and MySQL. Reuse the shared account validator for a 12-character minimum and 128-character maximum; consume the same policy in the form and translated labels. Generate 20 uniformly selected URL-safe characters using Web Crypto. Raise each catalog's retained-entry ceiling from 100 to 1,000 without raising request/queue/export budgets.

**Security trade-off:** This deliberately lowers the local-account minimum below OWASP's 15-character password-only recommendation. MFA/approved institutional identity remain pending. Existing accounts and hashes are unchanged; this is not a claim of production compliance.

## Tasks

- [x] Add and observe failing password boundary, multilingual form, generated-password and real catalog-cap regressions.
- [x] Implement the shared policy, localized labels and shorter cryptographic generator; raise the shared catalog ceiling.
- [x] Verify 12-character account creation/login, invalid-field rejection, existing account links/audits, and catalog boundaries on disposable MySQL. Run the full project suite and update HTML documentation.
- [x] Activate the changes on the local server; leave the ordinary personnel database untouched by tests.

## Scope exclusions

NIN/NSS/phone formats, dates, mandatory dossier fields, correction reasons, authentication throttles, cookies, session lifetimes, ownership, transaction auditing, PDF queue/deadlines and pagination/export budgets are retained. Catalog entries remain subject to the existing per-row validation and soft retirement.

## Verification (22 October 2026)

- Observed the relevant regressions fail before implementation, then pass.
- Full project suite: 751 tests passed, zero failures/skips/cancellations, plus six smoke checks. Disposable MySQL port 64140, all existing browser gates and Word integration were enabled. No configured personnel database was used by integration tests.
- Account creation/login accepts a 12-character passphrase, rejects shorter input and preserves employee links, hashing and audits. Real catalog fixtures verify entries 101/1000 succeed and 1001 is blocked.
- Shared header checks cover every complete source model with no body/other-package changes, actual AR/FR/EN Word conversion, admin browser publication/reopen, unauthorized/CSRF denials, version conflicts, revision retention, audit rollback and restart persistence. Deterministic converter barriers exercise a header changed before queued leave processing and during document/leave conversion; explicit retries succeed with the new provenance.
- Independent bounded review found an XML-invalid Unicode edge case; a failing regression was added, the validator fixed and review completed without remaining actionable findings. Its final focused run passed 18 tests. Updated least-privilege grant checks separately passed both tests.
- Applied only additive migration 030 to the configured development database and restarted the normal portal. A read-only browser check verified the shared editor in all three languages and confirmed version 0: no shared publication or personnel edits were made by local verification. Original assets and issued files remain unchanged.
- JavaScript syntax, HTML local links/anchors and diff whitespace were checked. No commit or push was requested.
