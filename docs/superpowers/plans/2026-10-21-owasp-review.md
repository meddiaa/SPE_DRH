# OWASP review and remediation plan

**Goal:** Compare implemented portal controls with OWASP Top 10:2025, ASVS 5.0 and relevant cheat sheets, fix reproducible defects and record verification and deployment limits.

**Architecture:** Preserve native Node HTTP, MySQL transactions and browser modules. Reuse authorization, audit, session, escaping, encryption and bounded-work utilities. No personnel database tests, new framework, migration rewrite or credential disclosure.

## Work streams

- [x] Backend authorization: inventory all mutation routes, reproduce stale-session/permission defects, enforce fresh identity/role/linkage/CSRF/permissions inside each transaction and correct audit visibility.
- [x] Browser confidentiality and workflows: reproduce stale-response/session draft retention; keep private drafts bound to their session/request; restore required custom-document completion fields.
- [x] Injection and integrity: review parameterized SQL, process arguments, filesystem boundaries and generated content; reproduce and fix replacement-string interpretation in Word rendering.
- [x] Authentication: verify cookies, password cost, session expiration, login races and transaction locking. Add synthetic regressions before fixes.
- [x] Verification: register new tests; run dependency audit, unit tests, real disposable MySQL/browser/Word checks and bounded synthetic concurrency checks. Review fixes independently.
- [x] Documentation: publish an OWASP control/evidence matrix and findings, update HTML documentation and final todo with exact remaining gaps.

Verified: 676 registered tests passed, no failures/skips, six smoke commands; actual optional MySQL/browser/Word gates enabled. Synthetic pressure harness passed and wrote `docs/reviews/2026-10-21-security-load-results.json`; dependency audit returned zero known advisories. Independent review ran 66 focused checks with no substantive finding. Local portal restarted/readiness checked; disposable MySQL stopped. No commit requested.

## Review focus

- Authorization must use current database authority, not a repeatable-read snapshot or pre-body/pre-conversion session.
- Session revocation, identity changes, CSRF rotation and permission removal must reject queued writes; successful actions and required audit events remain atomic.
- Old async responses and abandoned drafts must not affect another user or employee context.
- Approved template content must remain literal and preserve document integrity.
- Overload, invalid input and audit/encryption failures must produce bounded, generic failures with rollback rather than unauthorized partial work.

## Sources

- https://top10.owasp.org/2025/
- https://owasp.org/projects/asvs
- https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html

This is an evidence-based repository review, not certification or a production deployment approval. No commit is requested.
