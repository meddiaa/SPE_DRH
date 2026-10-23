# Security and capacity remediation

Latest code review: [21 October OWASP review and remediation](reviews/2026-10-21-owasp-review.md), with current transaction/session fixes, registered regressions and fresh full-suite/concurrency evidence. The dated results below describe the earlier remediation.

Started 19 October; verification continued on 20 October 2026 (Africa/Algiers). This follows the [diagnostic review](reviews/2026-10-19-code-review.md) and [presentation cleanup](presentation-cleanup.md). Tests use synthetic records in disposable databases, never load-test the personnel database. A checked application item does not certify the ministry deployment.

## Work order

1. [x] Bound database acquisition, statements and transactions; test timeout rollback and recovery.
2. [x] Add persistent session inactivity expiry without notification polling keeping a workstation logged in.
3. [x] Bound repeated security-denial logging and add sanitized request correlation and readiness checks.
4. [x] Support identifiable encryption keys and recovery without changing existing blind indexes or losing legacy ciphertext.
5. [x] Remove password hashes from non-authentication account reads.
6. [x] Verify overload, cross-employee isolation and audit consistency with an executable, failing-on-regression load test.
7. [x] Review runtime/dependency patch levels and pin the supported runtime. The globally installed runtime still needs an operator upgrade.
8. [x] Add transactionally generated audit-export evidence and a tested runtime grant plan.
9. [x] Add a separate fixed export permission, preserving the existing HR role's access.
10. [x] Replace silent request truncation/unbounded account lists with server paging, filtering and independent totals; remove repeated identifier-sequence scans.
11. [x] Encrypt new non-template PDFs and employee leave reasons as well as ministry-template outputs.
12. [x] Fix SQL statement splitting without changing historical migration checksums.
13. [x] Document remaining approval/infrastructure work with evidence and instructions.

## Changes and limits

### Database work and overload

`server/db/bounded-pool.mjs` bounds pool acquisition to 3 seconds, individual client statements to 10 seconds and transactions to 15 seconds. Waiting remains capped at 100, with API admission capped at 128. On a client statement/transaction timeout the connection is destroyed, never returned with unfinished work. Late acquisitions are released. Rollback failure preserves the original failure and destroys the lease. Queries/writes/COMMIT are never blindly retried.

Connections also set a five-second InnoDB lock wait and a server statement budget (MySQL `max_execution_time`, MariaDB `max_statement_time`). MySQL's setting limits eligible reads, not every write; destroying a socket is not a guarantee of immediate cancellation of every server operation. Business writes still use transactions, and ambiguous commit outcomes require reconciliation/idempotency. The migration CLI has a separate, larger statement budget. Real integration verification used MySQL 8; the MariaDB-specific configuration needs validation on the intended version.

Known saturation/timeout errors become generic 503 responses with Retry-After, including in feature handlers that previously swallowed all failures as 500. Logs carry sanitized error categories and a server-generated request ID rather than SQL, decrypted payloads or credentials.

### Sessions and authentication

Migration 020 adds persisted inactivity timestamps. The current requested usability policy allows 30 minutes of inactivity and an eight-hour absolute limit. The stored expiry of an existing session is not extended; new logins receive the new lifetime. These values are centralized in `server/lib/session-policy.mjs` and still require ministry policy approval. Notification GET polling does not renew it; ordinary authenticated requests touch at most once per minute. An expired session cannot be resurrected by touching it, and live account/permission checks remain. See the [endpoint and session verification](reviews/2026-10-20-endpoint-session-security.md).

Protected API 401 responses now invalidate the browser's private workspace state, pending confirmations and stale responses; the language preference stays. Login failures and temporary outages do not trigger this cleanup. This does not replace a managed workstation/browser locking policy or erase already downloaded files.

Password work retains the original scrypt cost and two concurrent hashes. Up to 32 jobs can wait, each for at most five seconds; larger/expired bursts receive controlled busy responses. This changes waiting capacity without increasing concurrent scrypt memory. Shared-NAT/proxy quota design and ministry SSO remain pending. Cookie Secure follows actual TLS; forwarded headers are never blindly trusted, and public/production startup remains disabled.

### Confidentiality and keys

Password hashes are selected only for password verification, not session lookup or account listings. All newly issued PDFs, including custom demonstration outputs, use authenticated encryption and checksum verification. All new employee leave reasons use encrypted request payloads, including non-template leave types. Missing protection prevents these writes. Existing plaintext files/reasons remain readable under authorization and are not silently rewritten.

Optional `PERSONNEL_ENCRYPTION_KEYRING` and `PERSONNEL_ACTIVE_KEY_ID` enable version-2 ciphertext with authenticated key IDs. Old envelopes remain readable and blind indexes stay anchored to the original `PERSONNEL_ENCRYPTION_KEY`. Tests cover lost/renamed/wrong keys, context substitution and restoring a fresh protection instance from backed-up keys. Do not replace/delete the original key or old ring entries. This is keyring support, not an automatic historical re-encryption utility or a full infrastructure backup/restore exercise.

Core employee summaries, payroll amounts, historical applications, workflow/decision comments and some operational metadata remain database readable. Approve field classification, minimize sensitive free text, and protect disks/database/backups. No claim that every database field is application encrypted.

### Traceability and privileges

Migration 021 adds request IDs to transactional audits. They are generated by the server; client IDs are ignored. Security denial logging allows at most four events per actor/IP/resource/method/status per minute and 120 per server/database instance. Repetitions are coalesced; the next admitted event carries a suppressed count. Attack-denial aggregation is best effort in memory, not an exact durable count across crashes or a distributed quota. Successful critical business audits are never suppressed by this limit.

Migration 023 backfills minimized audit metadata and uses an INSERT trigger to add export evidence in the same transaction as every new audit. Audit failure/outbox failure cannot commit a successful business mutation. The CLI exports bounded batches with hash chaining and independent-key HMAC signatures. Keep checkpoints and output in independently protected storage. Verification detects changes/reordering/missing interior exported events; an independently retained checkpoint is needed to detect truncation. Unexported evidence is still vulnerable to a privileged database attacker. Payloads/comments are deliberately excluded from the export; this preserves evidence of actor/action/resource/outcome/time, not a complete independently verified copy of personnel changes.

`db:runtime-grants` generates a reviewable plan for a **new** database account. It omits DDL, audit/revision mutation, role changes, payroll writes and document-file mutation; `users` updates are limited to last_login. Only sessions and rate-limit buckets receive DELETE. Actual MySQL tests prove allowed audit/employee writes and rejection of audit/revision/schema/role/account-status modification. Existing/global/inherited grants are not revoked by this utility. It does not alter the configured local account.

Migration 024 adds `employees.export`. Export/print require both this grant and ordinary personnel consultation, plus the exact HR role, CSRF and transactional audit. The existing fixed HR role receives the grant to preserve the requested workflow. Direction scope and approved handling/retention of full NIN/NSS exports still require a ministry policy.

### Lists and identifier generation

Document, leave and account endpoints return 25 records per page, validated server filters and complete counts. Document/leave status totals are independent of the selected page and stay scoped to the employee session. Shared translated pagination controls replace silent loss after 500 records; issued-paper lists can retrieve older issued documents. Back from a request restores its list page. Search requests are debounced and stale responses cannot replace a newer query or another session.

Migration 022 reconciles the identifier high-water mark once. Database triggers reserve new/updated imported numeric prefixes in their own transaction. Creating an employee locks/increments the maintained counter without rescanning personnel tables. Rollback tests verify imports do not advance the sequence after a failure. Migration 025 adds employee/status/page indexes. Substring search and deep offsets still need realistic-data query-plan/capacity assessment; deadlines are a guard, not a substitute for index planning.

The migration parser now ignores semicolons inside SQL strings/comments. It preserves historical checksums and rejects malformed SQL instead of replaying or overwriting migration history.

### Operations

- `/health/live`: minimal liveness, no database access.
- `/health/ready`: coalesced/cached readiness; unavailable encryption or database returns generic 503.
- `/api/admin/health`: exact admin role plus audit.view, with audited access to aggregate pool/admission/hash metrics. No account, key, SQL or connection configuration is returned.
- `.node-version` and package engines pin the reviewed Node 24 baseline to at least 24.21.0. `npm run security:runtime` detects the installed older runtime. Tests used a separate official Node 24.21.0 executable whose SHA-256 matched the official distribution manifest; the Windows-wide installation/PATH and running portal were not replaced. See [official release](https://nodejs.org/en/blog/release/v24.21.0), [security release](https://nodejs.org/en/blog/vulnerability/july-2026-security-releases). Recheck for newer patches before deployment.

## Findings already corrected

- Account self-registration/review was retired at the user's request; existing employee/account ownership checks remain.
- Fixed template durations are checked before leave submission/approval.
- Durable actor/payload-bound submission keys prevent retry duplication.
- Document conversion runs outside business transactions, followed by fresh authorization and version checks.
- Database waiting and API admission have finite limits; successful business writes require transactional audits.
- Administrative audit consultation, security-denial recording and graceful HTTP shutdown are implemented.

## Items requiring ministry infrastructure or policy

- Institutional SSO/MFA, HTTPS certificates, approved proxy trust and removal/rotation of demo credentials. Public/production startup stays disabled.
- Runtime installation, database/OS/Office patching, restricted converter identity and a supported conversion service with durable jobs.
- Database/disk/backup encryption and independent protected key backups; an infrastructure restore exercise.
- Separate migration/runtime database principals and independently retained immutable audit evidence.
- Approved retention periods, organizational/export scope, personnel source/projection policy and legal reference/template approvals.
- Realistic large-data query plans, sustained mixed traffic, multi-instance deployment tests and official capacity targets.
- See [personnel authority](personnel-authority.md) before introducing synchronization between imported/current/historical representations.

These items must not be marked complete merely because a local code test passes.

## Apply locally

No configured personnel database or its credentials were changed during this work. Migrations 020–025 are additive. Historical migration files/checksums and existing personnel/issued files are preserved. New triggers require the migration principal's TRIGGER privilege. First back up the database and stable keys using the existing protected procedure, stop the old portal, and install a patched Node 24 LTS release.

```powershell
npm.cmd run security:runtime
npm.cmd run db:migrate
npm.cmd start
```

For separate principals, set optional DB_MIGRATION_USER/DB_MIGRATION_PASSWORD locally; db:migrate uses them, while the portal keeps using DB_USER/DB_PASSWORD. Do not send passwords in chat. Provision a fresh runtime account with the DBA, review `npm.cmd run db:runtime-grants -- drh_runtime localhost`, apply its output through the DBA, set DB_SEED_DEMO=0, and test every required workflow before using that account. Import/maintenance/demo-account tools need a separate appropriately authorized principal. Trigger definer accounts must retain their required privileges.

For independent audit export, use a separate read-only principal with SELECT on audit_export_outbox, and an independently protected 32-byte base64 AUDIT_EXPORT_KEY available only to the exporter. `npm.cmd run audit:export -- <afterId> <previousHash>` is the local shortcut and prints at most 1,000 signed NDJSON events. For deployment, avoid npm banners/shared portal configuration: `node --env-file=/protected/path/audit.env server/db/export-audit.mjs <afterId> <previousHash>`. Protect that exporter configuration separately and do not load its key into the portal. Capture output in an approved external sink, retain the last returned ID/hash independently, and advance a checkpoint only after durable acknowledgement. Do not run exports into public assets or commit them. No retention/deletion policy is automatically applied.

## Reproduce verification safely

Use disposable loopback MySQL TEST_DB_* credentials; never DB_* credentials for load testing. The load harness refuses the normal port 3306, creates a randomly named schema and drops only that schema. Unit/integration tests create their own fixture schemas. No real employee identifiers, secrets or encryption keys are included in reports.

```powershell
npm.cmd run test:security
npm.cmd test
npm.cmd run test:load
npm.cmd run test:scroll
```

Enable REQUEST_PAGINATION_BROWSER=1 for the installed-Chrome paging/revocation check, WORD_PDF_INTEGRATION=1 for real Word conversion and CAREER_REFERENCE_TEST_DB_* for the optional reference test. The final run enables these checks. Passing tests are evidence for these workloads, not certification or a promise that arbitrary concurrency succeeds.

## Verified results — 20 October 2026

- Full `npm test` on the SHA-256-verified official Node 24.21.0 runtime: **544 tests passed, zero failures, zero skipped**, plus six frontend smoke commands (the presentation command also checks its separate request flow). Optional career-reference integration, installed Word conversion and real-browser request paging/revocation were enabled. Word conversion completed in approximately 9.88 seconds in this run.
- After tightening the runtime grant plan further, reran its unit checks and the complete security integration/browser fixture: **14 checks passed**, including denied role/account-status/audit/revision mutation and permitted last_login updates.
- `npm audit --omit=dev`: zero known dependency advisories. This does not scan Node, Windows, Office, MySQL or deployment infrastructure.
- [Final synthetic load results](reviews/2026-10-20-security-load-results.json): 1,200 authenticated reads at concurrency 10/50/100 all returned 200; 100 concurrent submissions all returned 201. At concurrency 100, read latency p95 was about 157 ms for this fixture.
- Forced pool saturation: 180 requests produced 100 successful responses and 80 controlled 503 retry responses; subsequent reads/readiness recovered and no lease remained active. The test asserts recovery rather than treating overload responses as normal-capacity successes.
- 24 concurrent valid logins: 24 successful responses, approximately 4.64 seconds for the burst. Peak RSS around 457 MiB includes the in-process client/fixtures and hashing; it is not an isolated production-server memory measurement.
- All 102 committed document requests had matching workflow/submission audits; all 1,438 audit records had export evidence. Retry pair returned 201/200 for one entity. Cross-employee detail access returned 404. A submission completed while PDF conversion was paused outside the transaction.
- Real MySQL fixtures verified query/transaction budgets, rollback, pool recovery, inactive-session persistence across reconnect, notification non-renewal, key-dependent encrypted leave reads, atomic outbox creation, imported-prefix rollback, restricted runtime permissions and full pagination beyond 500 entries. Real Chrome checked two request lists, same-page return, Arabic and post-revocation private-state cleanup.
- `git diff --check` passed. No configured personnel records, credentials, keys, global Node installation or running portal process were changed. Synthetic schemas/accounts were removed; the isolated test MySQL service is stopped after verification. Apply the documented migrations and restart before judging the updated backend.

## Original review disposition

| Finding | Disposition |
| --- | --- |
| 1. Runtime patching | Repository baseline pinned and patched runtime used for tests; operator must upgrade the installed runtime |
| 2. Identity/transport/session policy | Inactivity/Secure-cookie behavior implemented; SSO/MFA/HTTPS/proxy approval still required |
| 3. Account approval integration | Retired at the user's request; future association/SSO is a separate ministry decision |
| 4. Leave duration mismatch | Fixed and regression tested in the prior cleanup |
| 5. Selective encryption | New PDF/employee-reason gaps closed; historical conversion, classification and infrastructure encryption remain |
| 6. Conversion under locks | Conversion outside transactions with authorization/version recheck; durable job service still pending |
| 7. Unbounded database work | Bounded admission/acquisition/statements/transactions and overload recovery tests implemented |
| 8. Word bottleneck | Bounded prototype adapter retained; supported isolated rendering service/durable queue needs deployment approval |
| 9. Login burst rejection | Bounded larger waiting window, unchanged hashing cost/concurrency; deployment/NAT capacity assessment remains |
| 10. Duplicate submissions | Actor/payload-scoped durable idempotency implemented and retested |
| 11. Denial tracing | Minimized, correlated, bounded/coalesced denial logging implemented; exact independent attack monitoring remains operational work |
| 12. Audit tamper resistance | Transactional outbox, signed exports and tested grant tooling implemented; independent retention/DBA provisioning still required |
| 13. Key rotation/recovery | Key IDs/keyring/legacy recovery tests implemented; custodianship, historical re-encryption and infrastructure restore remain |
| 14. Lists/search/sequence scaling | Paging/filtering/full totals, indexes and maintained high-water mark implemented; realistic-data query plans remain |
| 15. Export scope | Separate grant enforced; direction scope and downloaded-file policy require ministry approval |
| 16. Personnel representations | Sources and reconciliation boundary documented; official source/activation policy must be agreed before synchronization |
| 17. Operations | Correlation, readiness, restricted aggregate metrics, generic retry responses and sanitized diagnostics implemented; alerting/deployment drain/restore exercises remain |
| 18. Maintainability/synchronous output | Reused shared pagination/preferences/controllers and removed superseded list paths; no wholesale UI/server rewrite or worker deployment introduced |
