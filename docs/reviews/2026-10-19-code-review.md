# Code, security, confidentiality and concurrency review

Date: 19 October 2026. Branch: `feat/employee-career-history`, including the existing uncommitted changes.

This is the original diagnostic snapshot. Subsequent fixes, retired functionality and verification are recorded in [the cleanup follow-up](../presentation-cleanup.md); findings below describe the code inspected before those changes.

## Summary

- The application has a solid set of application protections: server authorization, employee ownership checks, CSRF checks, parameterized SQL, strong password hashes, encrypted career records, and transaction-scoped audit records.
- It is **not ready for government production deployment**. Production mode and public binding are deliberately disabled. Institutional authentication, transport, operational controls and several integration/concurrency issues remain.
- Reproduced functional problems: civil-created employee account approval fails; a ten-day request for a three-day leave template can be approved; repeated document submissions create separate requests.
- Reproduced availability/tracing problems: PDF work holds locks needed by another employee; a login burst produces controlled busy responses; a forbidden RH access attempt creates no audit entry.
- Local read bursts succeeded at 100 concurrent requests. This is encouraging evidence for the tested workload, not a production capacity guarantee.

## Scope and method

- Inspected authentication, registration, authorization across API handlers, MySQL stores/migrations, personnel/career records and histories, references, documents, leave/balances, payroll reads, notifications, static serving, document conversion, frontend state/rendering and output generation.
- Ran the complete `npm test` command with synthetic records in disposable schemas on a separate loopback MySQL instance. It passed **455 tests**, with two opt-in tests initially skipped. Both skipped checks were then explicitly enabled and passed: career-reference MySQL integration and installed Microsoft Word conversion. Seven frontend smoke scripts also passed.
- Ran `npm audit --omit=dev`: **zero known dependency advisories**. This does not scan Node, Windows, Office, MySQL or application logic. The installed runtime is **Node v24.12.0**.
- Ran an additional bounded concurrency/integration harness using 100 synthetic employee accounts, a ten-connection pool, and a newly created portal on a random local port. The harness creates and drops only its own randomly named schema, does not load `.env`, and does not call the running portal.
- The load harness pre-creates valid sessions to measure authenticated APIs separately from password hashing. PDF lock testing uses a deliberately paused synthetic converter; a separate real Word conversion test passed in approximately **5.43 seconds**.
- No real personnel records, production credentials or encryption keys were printed or used by the synthetic tests. The existing portal was left running. No application fixes are included in this review.
- Limitations: no ministry network/infrastructure penetration test, long endurance test, realistic large personnel database, multi-instance deployment, disk/backup recovery test or statutory certification. No claim that every possible vulnerability has been eliminated.

## Prioritized findings

### 1. High — patch the installed Node runtime

- **Confirmed:** the running toolchain is v24.12.0, predating published Node 24 security fixes. The July release contains fixes affecting active Node 24 releases. Applicability of each individual advisory depends on the APIs used; this review does not claim an exploit for each advisory.
- **Evidence:** runtime inspection; `package.json` accepts any Node version >=24 and does not enforce a patched release.
- **Action:** install a supported, patched Node 24 LTS release, pin the deployment runtime and rerun tests. See the [official Node security release](https://nodejs.org/en/blog/vulnerability/july-2026-security-releases).

### 2. High before deployment — production identity and transport are unfinished

- **Confirmed:** `server/server.mjs:43` refuses production mode and non-loopback binding. Development seeding still supports the intentionally weak demonstration credentials.
- `server/features/auth.mjs:113` issues cookies without the available `Secure` flag. This matches the current local HTTP server; it must change for the approved HTTPS deployment.
- Sessions have an eight-hour absolute lifetime, without an inactivity timeout or step-up verification for sensitive operations. Shared HR workstations need an approved session policy.
- **Action:** retain the present restrictions until ministry SSO or an approved authentication policy, TLS/proxy handling, secure cookies, privileged-account protections and removal/rotation of demo credentials are implemented. Do not make this production-ready merely by removing the guards.

### 3. High functional issue — civil-created employees cannot complete ordinary account approval

- **Reproduced:** civil creation succeeded, then a matching account application was rejected on approval with `409 employee_record_mismatch`. Even populating the email in the disposable fixture did not resolve the missing birth-date match.
- **Cause:** `server/db/career-records.mjs:287` creates only the employee code/names/status in `employees`; the birth date remains in the encrypted civil record. `server/db/accounts.mjs:118` compares the application's birth date and email with `employees.date_of_birth` and `employees.email`. Newly created records do not populate those fields. Existing civil corrections can also leave legacy data inconsistent.
- **Action:** define one authoritative identity reader for account approval, using the encrypted civil identity where applicable, and an approved email source. Preserve the strict employee linkage checks; do not bypass them or duplicate sensitive fields into plaintext as a quick fix.

### 4. High integrity issue — leave approval and paper duration disagree

- **Reproduced:** `ministryBirth` accepted a ten-calendar-day submission and RH approval returned 200 with ten approved days, although its source paper requires exactly three days.
- **Cause:** `server/db/leave-requests.mjs:119` checks date validity but not the fixed template duration before submission/approval. The three-day check occurs later in `server/lib/ministry-paper.mjs:32`, when issuing the PDF. The result is an approved leave whose paper cannot be issued.
- **Action:** centralize the approved duration rules and enforce them at submission and decision, before committing state or balance changes. Keep the supervisor's pending maternity/legal-reference questions provisional; do not infer official rules from an unfinished template.

### 5. High confidentiality/deployment gap — encryption is selective

- **Confirmed:** career payloads/revisions/reasons and ministry paper payloads/PDFs use authenticated encryption. Other stored data remain database-readable: imported core employee identity/contact fields, account applications, payroll amounts, workflow/decision comments and operational metadata. Non-template demonstration PDFs use the legacy plaintext path.
- **Evidence:** `server/lib/personnel-protection.mjs`, `server/db/paper-data.mjs:82`, `server/db/accounts.mjs`, `server/db/payroll.mjs`, `server/db/leave-requests.mjs`, `server/db/documents.mjs:165` and migration schemas.
- **Action:** classify each field, minimize personal text in comments/audits, confirm which fields need application encryption, and verify disk, database, backup and export protections. Current encryption does not mean the whole database is encrypted or that an authorized/compromised application cannot read it.

### 6. High availability risk — PDF generation holds shared database locks

- **Reproduced:** while issuance was paused in the synthetic converter, another employee's submission for the same document type remained blocked. It completed after conversion was released, approximately **1,532 ms** after starting. An unrelated profile read still succeeded.
- **Cause:** `server/db/documents.mjs:118` and `server/db/leave-papers.mjs:9` open transactions and take joined `FOR UPDATE` locks before awaiting external document conversion. Document submission also locks the shared catalog row (`server/db/documents.mjs:79`). Slow conversion can therefore delay unrelated people and occupy pool connections.
- **Action:** introduce a durable issuance job/reservation with a short authorized transaction, convert outside business locks, then recheck state/version and atomically commit the immutable file, workflow, notification and audit. Define recovery and idempotency for retries.

### 7. High capacity risk — database waiting work is unbounded

- **Confirmed configuration:** `server/db/mysql.mjs:21` caps active connections at ten but enables waiting without setting a finite `queueLimit`. There is no explicit acquisition/query deadline or global API admission limit.
- HTTP socket timeouts do not themselves cancel database work or roll back a transaction after client disconnection. Slow queries/locks can retain resources and create a growing backlog. Queue exhaustion was not attempted against the real portal.
- **Action:** bound admission and pool waiting, define safe query/transaction time budgets, propagate cancellation where supported, return controlled retry responses, and test overload recovery. Review lock order and selectively handle safe deadlock retries; do not blindly replay committed work.

### 8. Medium — Word conversion is a single-process bottleneck

- **Confirmed:** `server/lib/word-pdf.mjs:92` allows one active conversion, with no waiting jobs by default. Concurrent eligible conversions receive a controlled 503. This queue exists only inside one Node process; it is not a distributed worker queue.
- A separate installed-Word test took 5.43 seconds for one conversion, including setup/export/cleanup. One sample is not a throughput estimate. Microsoft documents risks such as hangs and instability for unattended Office automation; see its [official considerations](https://learn.microsoft.com/en-us/office/client-developer/integration/considerations-unattended-automation-office-microsoft-365-for-unattended-rpa).
- **Action:** isolate rendering under a restricted service identity, use a durable bounded queue, expose job status and retries, and approve a supported conversion/deployment arrangement that preserves the ministry's exact templates.

### 9. Medium — login bursts reject legitimate simultaneous users

- **Reproduced:** 24 simultaneous correct logins for distinct synthetic accounts produced **18 successes and six 503 busy responses**. The process peaked near **440 MiB RSS**, including the in-process test client and fixtures.
- **Cause:** strong scrypt is intentionally limited to two active hashes plus 16 waiting jobs (`server/lib/crypto.mjs:3`). This is useful protection against memory exhaustion; weakening hashing is not the remedy.
- Additionally, login permits 64 attempts per source IP per 15 minutes. A future proxy/NAT may put many employees behind one socket IP. Forwarded headers are currently ignored, correctly avoiding blind trust in spoofed headers.
- **Action:** capacity-plan authentication on deployment hardware, keep bounded work, add usable retry behavior, and design approved proxy trust/SSO and per-account/network limits before shared deployment.

### 10. Medium — submission retries can create duplicate document requests

- **Reproduced:** sending the same employee/type/details twice produced two 201 responses and two different requests.
- **Evidence:** `server/db/documents.mjs:77` always inserts; there is no request idempotency key. Frontend busy flags do not protect against retries, multiple tabs or lost responses. Leave submission has the same insertion pattern; duplicate leave submissions were not separately probed here.
- **Action:** accept a validated client operation key, bind it to actor and payload, enforce uniqueness in MySQL, and return the earlier result for a matching retry. Allow genuinely separate requests according to the business rules.

### 11. Medium traceability gap — denied access is not comprehensively audited

- **Reproduced:** an employee requesting the RH employee API received 403, with **zero new audit records**. Authorization and CSRF guards generally return directly; login failures are audited separately.
- The activity UI also deliberately excludes login/logout and account/application entities (`server/db/activity.mjs:19`). It is not a complete security-monitoring interface.
- **Action:** record minimized security events for relevant access denials, CSRF failures and throttling; include actor, route/action, outcome and correlation ID without request bodies or secrets. Rate-limit/coalesce these events so an attack cannot fill audit storage. Provide restricted security monitoring separately from normal HR activity.

### 12. High assurance gap — audit storage is not independently tamper-resistant

- **Confirmed repository scope:** successful business changes, revisions and audits are transactionally linked, but there is no independent immutable audit sink or repository-provisioned separation of audit/migration/runtime privileges.
- Actual database grants and backup protection were **not inspected**. This does not establish that the installed user has excessive privileges. However, someone with sufficient database privileges could change business records and the local audit trail together.
- **Action:** separate migration/runtime principals, restrict audit/revision mutation rights, independently retain authenticated audit events, monitor gaps and test restores. Use a transactional outbox if forwarding must be reliable. Application tables alone cannot establish “100% traceability” against a privileged attacker.

### 13. Medium — key rotation and recovery are undefined

- **Confirmed:** the encrypted envelope has a format version but no key identifier/keyring. One environment master key derives the encryption and blind-index keys (`server/lib/personnel-protection.mjs:63`). Losing it prevents recovery; changing it also affects lookup/deduplication indexes.
- **Action:** define protected key storage/backup, key identifiers, gradual re-encryption and blind-index rotation, and a tested restore procedure. Treat unavailable protection as an explicit readiness/degraded-service condition; currently startup silently sets it to null while protected routes fail closed.

### 14. Medium scalability/correctness — list limits and expensive searches

- Document and leave lists silently return only the newest **500** entries, without server paging (`server/db/documents.mjs:66`, `server/db/leave-requests.mjs:105`). Older items can disappear from UI searches/counts based on those responses.
- Account/application lists are unpaginated and fetch password hashes internally before removing them from response objects (`server/db/accounts.mjs:39`). No hash exposure to the browser was found, but these reads are unnecessary.
- Career/personnel substring searches wrap concatenated columns in functions, limiting ordinary index usefulness. Counts/deep offsets become expensive as data grows. New identifier allocation also rescans numeric employee prefixes while holding the sequence lock (`server/db/career-records.mjs:177`).
- **Action:** add server filters/pagination and separate aggregate counts; use projections that exclude hashes; review query plans with realistic data; replace repeated sequence scans with a maintained high-water mark that imports also reserve safely.

### 15. Medium confidentiality policy question — RH export scope is broad

- **Confirmed behavior:** full NIN/NSS visibility is intentional in the authorized civil register, as previously requested. `server/features/career-exports.mjs:16` permits dossier printing and filtered exports using general `employees.view` permission; there is no separate bulk-export grant or direction-level scope.
- This is an access-policy decision, not proof of cross-role leakage. Employee ownership tests passed.
- **Action:** obtain ministry approval for who may see/export full identifiers, consider a separate fixed export permission and organizational scope where required, and establish handling/retention for downloaded files and physical printouts. Server access checks cannot recall an exported copy.

### 16. Medium maintainability/integration — multiple personnel representations can drift

- Encrypted civil/initial/current records, legacy `employees`/`career_events`, and the newer career-history entries have distinct writers. For example, legacy career decisions update `employees.grade_id/position_id/direction_id` in `server/db/careers.mjs`; current administrative form saves store a separate snapshot in `server/db/career-records.mjs:245`.
- Separate historical records are valid, but there is no single declared synchronization policy for the current state. The account-approval issue above is one observed consequence of mismatched readers/writers.
- **Action:** document the authoritative source for each current field, keep historical snapshots immutable, and introduce shared projections/readers or explicit audited reconciliation instead of ad hoc copying between stores.

### 17. Medium operational issue — diagnosis and shutdown handling are incomplete

- Generic errors protect users from internal details, but several catch blocks suppress server diagnostics entirely. There is no general correlation-ID logging, readiness endpoint, queue/lock/converter metrics, alerting or graceful shutdown/drain path in the entrypoint. The listen call lacks an error handler for an occupied port.
- **Evidence:** `server/server.mjs:71`, `server/server.mjs:131`, `server/server.mjs:156`, feature-level catch blocks.
- **Action:** keep public errors generic, add sanitized structured diagnostics and operational health/metrics, and drain requests/jobs/database connections on shutdown. Avoid logging decrypted payloads, NIN/NSS, passwords or session tokens.

### 18. Low/medium code smells — UI orchestration and synchronous output work

- `src/main.js` is approximately 1,085 lines, with shared mutable state spanning authentication and many features. Normal and presentation entrypoints duplicate some action orchestration. Full `innerHTML` redraws make focus, scroll, unsaved draft and stale-response handling harder; existing controllers/tests already mitigate several of these problems.
- The custom XLSX writer performs synchronous XML/CRC/compression on the Node event loop (`server/lib/career-xlsx.mjs:64`). The 500-row export limit bounds work but does not isolate simultaneous large exports. Export-heavy load was not measured here.
- Large reference data files are mostly data, so their line count alone is not a defect. No new framework is needed for these improvements.
- **Action:** incrementally extract event handlers/feature orchestration, retain shared form/confirmation utilities, and benchmark realistic maximum exports before moving heavy output jobs to workers. Preserve current escaping, XLSX text cells and CSP protections.

## Measured concurrency results

Each read phase ran 400 requests: employee profile, own document requests, own notifications and the authorized RH employee list. Figures include an HTTP client in the same Node process and a small local database; phases are short bursts, not endurance tests.

| Concurrent requests | Completed / successful | Median | P95 | P99 | Observed requests/s |
| --- | --- | --- | --- | --- | --- |
| 10 | 400 / 400 | 10.4 ms | 20.0 ms | 53.9 ms | 816.5 |
| 50 | 400 / 400 | 42.7 ms | 56.9 ms | 59.7 ms | 1,087.7 |
| 100 | 400 / 400 | 76.6 ms | 89.5 ms | 95.1 ms | 1,234.3 |

- Read phases: no HTTP failures; measured event-loop P99 approximately 12–13 ms; process peak approximately 165 MiB before the login burst.
- 100 concurrent employee document submissions: **100 created**. At the integrity checkpoint, all **103** document requests, submission workflow events and creation audits matched exactly.
- Cross-employee document access: **404**, without delivering the other employee's record. Existing tests also cover leave, PDF download, profile, wrong-role and forged-permission access boundaries.
- Paused-converter scenario: unrelated profile read 200; same-type submission blocked until conversion release. This is lock-contention evidence, not real Word speed measurement.
- Login burst: 18/24 succeeded; 6/24 returned controlled 503; total approximately 2.45 seconds; peak process RSS approximately 440 MiB.
- These results do **not** establish a safe production user limit. A deployment assessment still needs realistic row counts, exports/PDF traffic, multiple RH workers, network latency, failure injection, extended duration and approved latency/error targets.

Raw synthetic results: [concurrency-results.json](2026-10-19-concurrency-results.json). Reusable harness: [`scripts/review-concurrency.mjs`](../../scripts/review-concurrency.mjs). It requires dedicated `TEST_DB_*` settings, loopback and a nondefault test port; it never reads `DB_*` credentials from `.env`.

## Protections that passed review/testing

- Fixed role plus permission checks, employee ownership, authoritative account-link matching for imported employees, unique employee-account linkage and rejection of caller-supplied identity overrides.
- Strict Origin/CSRF checks, bounded JSON, field allowlists, NIN/NSS/name-script/date validation and server recalculation of derived career values.
- Salted scrypt, random hashed session tokens, timing-safe comparisons, HttpOnly/SameSite cookies, absolute expiry, live account-status/permission checks and restart-persistent login quotas.
- AES-256-GCM with employee/section/version context binding, purpose-separated derived keys, identity blind indexes and rejection of altered/swapped ciphertext.
- Transactional workflows/audits, rollback when audit/revision persistence fails, optimistic edit conflicts, unique identifier allocation and persistence after reconnect/restart.
- Escaped HTML/XML, XLSX values stored as text rather than formulas, strict browser policies, no-store responses, private template/config/server paths and realpath containment.
- Private conversion temporary directories, bounded converter output, restricted child environment, disabled Word macros/links, source-template integrity checks and hashed immutable PDFs.
- Separate presentation mode uses fictional fixtures and does not provide writable authenticated APIs.

No cross-employee disclosure, executable SQL injection or executable UI injection was demonstrated in the reviewed/tested paths. That is scoped test evidence, not a guarantee for all inputs or future deployments.

## Recommended work order

1. Fix authoritative identity/registration integration and leave-duration validation; add regressions for these newly reproduced scenarios.
2. Add request idempotency; move PDF work outside long business transactions; bound pool/API waiting and expose recoverable job status.
3. Upgrade Node; implement approved production identity/HTTPS, least-privilege database provisioning, key recovery and independent security/audit monitoring.
4. Add paging/search/count APIs and realistic-data query-plan tests; clarify personnel projections and export permissions.
5. Test on the intended ministry infrastructure with realistic mixed traffic and a restore/incident exercise before enabling production mode.
