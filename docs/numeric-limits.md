# Practical numeric limits

Updated 23 October 2026 at the user's request. These are usability settings for the existing local portal; they do not change roles, employee ownership, encryption, confirmation or audit requirements.

## Changes

| Setting | Previous | Current | Source |
| --- | --- | --- | --- |
| New managed-account password minimum | 12 characters | 10 characters | [Shared account policy](../src/shared/admin-management.js) |
| Session inactivity | 15 minutes | 30 minutes | [Session policy](../server/lib/session-policy.mjs) |
| Absolute session lifetime | Four hours | Eight hours for new logins | [Session policy](../server/lib/session-policy.mjs) |
| Document body text | 4,000 characters | 12,000 characters | [Shared template limits](../src/shared/admin-management.js) |
| DOCX letterhead upload | 4 MiB | 8 MiB | [Shared letterhead policy](../src/shared/document-letterhead.js) |
| Issued PDF | 1 MiB | 5 MiB | [Shared server limit](../server/lib/paper-limits.mjs), [migration 032](../database/migrations/032_practical_pdf_size.sql) |
| Filtered career XLSX export | 500 records | 1,000 records | [Export transaction](../server/db/career-records.mjs) |

The password minimum counts Unicode characters; its unchanged maximum is 128 UTF-16 code units. Cryptographically generated passwords still contain 20 characters. Ten characters is a requested usability compromise below the password-only recommendation recorded in the existing security documentation; MFA is not implemented. Longer passphrases remain accepted. Existing passwords are neither changed nor invalidated.

The server enforces both session deadlines and the stored expiry. Existing four-hour deadlines are not extended; sign in again to receive the eight-hour lifetime. Background notification polling still does not count as activity. Cookie protections, live account/permission checks, revocation and private-state clearing remain in place.

## Persistence and resource boundaries

Run `npm.cmd run db:migrate` before restarting with these changes. Migration 032 changes only the PDF byte-length CHECK constraint; it preserves issued files, encrypted content and audit evidence. Its `DROP CONSTRAINT` syntax supports MySQL 8.0.19+ and compatible MariaDB. Applied migrations are unchanged.

Catalog/template JSON now uses the existing 64 KiB transport ceiling so a 12,000-character Arabic body fits. The title maximum remains 150 characters, matching storage. Issued-PDF validation uses the same limit in rendering, storage and integrity-checked reading, including the larger base64 envelope. The converter retains its independent 10 MiB PDF-output ceiling; publication still stops at 5 MiB. Upload admission, converter handoff and translated help agree on 8 MiB, while actual ZIP inflation remains capped at 16 MiB.

Exports refuse more than 1,000 matches before decrypting/generating an incomplete file. They retain filters, column order, exact identifiers, authorization and transactional audit evidence. Ordinary list pages are unchanged.

## Deliberately retained

- NIN: exactly 18 digits; NSS: exactly 14 digits with the birth-year prefix; mobile number: exactly 10 digits and an allowed prefix. Internal-code format and sequence uniqueness are unchanged.
- Required fields, date ordering/no-future-date rules, leave balances, calendar-day counting and audited exceptions.
- Role and ownership checks, CSRF/origin validation, secure cookie flags, encryption, SQL placeholders and required correction reasons.
- Login/write rate limits, password-hashing concurrency, database pool/transaction budgets, queue/backlog bounds, conversion timeouts and XML/ZIP safety limits. Raising these without workload measurements can reduce availability for other users.

## Verification

Boundary regressions cover 9/10/129-character passwords, the two session deadlines, 12,000/12,001-character wording, 8 MiB upload overflow, 5 MiB PDF overflow and encrypted PDF read-back above the old limit. Disposable-MySQL integration checks the updated schema, actual 10-character account creation/login, large Arabic text publication/editing, larger issued-file downloads and restart persistence. Existing security tests continue checking expiry, polling, revocation, cross-employee isolation and audit rollback.

See [HTML documentation](project-documentation.html#numeric-limits) and the [implementation plan](superpowers/plans/2026-10-23-practical-limits.md) for the final execution evidence.

The complete suite coverage has final passing evidence for 767 distinct tests and six smoke checks, using disposable MySQL, real Word and all browser gates. An old cookie assertion and its dependent log test were corrected/rerun; the separate reference-data database gate was also run explicitly. Migration 032 was applied locally and the restarted portal passed readiness and unauthenticated-denial checks. No ministry-host capacity claim is made by these local checks.
