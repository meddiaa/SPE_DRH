# Practical numeric limits

User request: relax everyday numeric restrictions, including a 30-minute idle timeout, without weakening ownership, roles or privacy checks.

## Scope

- Account password minimum: 12 → 10 characters. Preserve scrypt, 128-code-unit maximum, control-character rejection and strong generated passwords. This is a usability compromise for the current portal, not a claim of strongest password policy.
- Sessions: 15 → 30 minutes inactive; four → eight hours absolute for new logins. Keep cookie security, revocation, live permission checks and nonrenewing background polling. Existing stored expiry deadlines are not extended.
- Document text: 4,000 → 12,000 characters; raise only catalog/template JSON transport budgets to 64 KiB. Preserve title storage bounds and token validation.
- DOCX letterhead upload: 4 → 8 MiB. Keep the separate 16 MiB actual-inflation budget and XML/ZIP protections. Match browser, server and converter limits.
- Issued PDF: 1 → 5 MiB consistently through rendering and encrypted storage; keep the converter's independent 10 MiB output ceiling.
- Career-register XLSX: 500 → 1,000 filtered records with the same permissions, exact identifiers, audit and explicit refusal above the bound.

## Steps

- [x] Add and observe failing boundary regressions.
- [x] Implement shared policies and update every enforcing layer; no applied migrations edited. Migration 032 raises the existing PDF length constraint without rewriting stored data.
- [x] Run focused tests and disposable-MySQL/browser checks, review, then required regression gates.
- [x] Update HTML documentation and record an inventory of changed and retained limits; activate locally after verification.

Keep identifier formats, dates, leave entitlement rules, audit reasons, rate limits, queue/concurrency caps, SQL/transaction budgets and key/crypto sizes unchanged. These are domain or resource safeguards, not arbitrary form inconvenience. Review unrelated dirty HTML changes without overwriting them.

## Evidence so far

- Initial boundary regressions failed against the old password, session, template, upload and PDF limits before implementation. A further encrypted PDF read-back regression exposed and fixed the independent old base64 bound.
- Focused checks: 53 passed, zero failures, one optional real-Word check not enabled in that command. The subsequent full suite enables real Word and all disposable-MySQL/browser gates.
- Independent review identified a test return-shape mistake and MySQL-only CHECK-drop syntax. Both were corrected; the final bounded review found no remaining concrete regression.
- HTML documentation: 289 local/anchor/source links validated; existing unrelated documentation color preserved.

## Final verification and activation

- All project-suite stages were exercised against disposable MySQL on port 64140. Real Word and all browser gates were enabled. The initial `npm test` stopped at an old four-hour cookie assertion and its dependent logout-evidence check. Updating that expectation to eight hours and rerunning the four dependent authentication tests passed; the remaining suite scripts all passed. The reference-data integration initially skipped because it requires its own `CAREER_REFERENCE_TEST_DB_*` variables; it was rerun separately against the disposable server and passed. Across the suite there are **767 distinct tests with final passing evidence**, plus **six smoke checks**; no test remains unverified because of the initial failure/skip.
- Remaining scripts: `test:career-history` (22), `test:admin-management` (26), `test:career-supplements` (22), `test:ministry` (66, including installed Word), `test:ui` (311 plus six smoke checks). Earlier suite stages covered paper jobs (6), load configuration (24), security (105) and the core batch (185, with the corrected/reconfigured reruns above).
- The disposable admin integration created and authenticated accounts using a 10-character password, published/reopened a 12,000-character Arabic body and edited it, and issued/downloaded 2 MiB PDFs before and after restart. The schema CHECK constraint and encrypted read path were exercised together. Converter handoff also accepted a 5 MiB private header source without exposing it outside its private job.
- Applied migration 032 locally with `npm.cmd run db:migrate`, then restarted the verified portal process. Accounts, personnel, issued files and audit evidence were preserved. Fresh HTTP checks: `/` 200, `/health/ready` 200, unauthenticated `/api/hr/employees` 401; the served shared policy contains the 10-character minimum.
- `git diff --check` passed. No credentials were printed or modified, and no commit was requested. These checks do not substitute for capacity measurements on the ministry's actual hosting hardware or establish absence of vulnerabilities.
