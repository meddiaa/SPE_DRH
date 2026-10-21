# OWASP security review — 21 October 2026

## Scope and method

Reviewed the working tree against [OWASP Top 10:2025](https://top10.owasp.org/2025/), using [ASVS 5.0](https://owasp.org/projects/asvs) as a verification reference and the linked OWASP cheat sheets below. This covers the existing native Node HTTP/MySQL/browser portal, including account provisioning, employee-linked career records/history/supplements, document and leave workflows, catalogs/references, exports, notifications, activity and supporting security utilities. Retired Payroll/Help/presentation routes stay unavailable.

Findings below were reproduced using synthetic identities. No credentials or personnel records were included in prompts/logs; integration tests use a disposable loopback MySQL instance on port 64140 and random temporary schemas. Existing migrations, personnel data, issued documents and audit history are preserved. This review is not an ASVS certification, exhaustive penetration test or deployment authorization.

## Confirmed findings and fixes

### 1. High — transaction authorization coverage

Some routes checked the session before reading the body or performing other work, but omitted an existing transactional authorization callback. Career stores had no callback. A session revoked during body processing could still reach a write; a synthetic manual-signature route returned 200 after revocation. Document take/approve/reject also incorrectly rechecked the issuance permission instead of `requests.process`.

**Fix:** shared `server/lib/authorization.mjs:mutationAuthorizer()` rechecks the same session key, actor, employee association, exact role, CSRF and all required permissions on the committing connection. Business/catalog/leave/notification/account/template/career writes and career export/print pass the guard. Career stores call it before business locks/writes. Paper generation retains checks in both the initial snapshot transaction and final commit after conversion. Self-service ownership still comes from the session; the client cannot substitute another employee ID. Offline/internal store callers remain responsible for supplying authority; HTTP routes do so explicitly.

### 2. High — stale database snapshots and login races

A nonlocking read inside MySQL REPEATABLE READ can retain authority from an earlier snapshot. Separately, login validated a password outside its transaction and then created a session without rechecking account state. Synthetic tests changed password/status during verification and obtained 200 before the fix.

**Fix:** `getSession(request, connection, { lock: true })` uses a locking current read of the session and shared current reads of account/role/permission associations, held until transaction completion. Normal reads avoid these locks. Login locks session then account, rereads credentials/status/employee association after hashing, and denies changes with a generic 401 and failed login audit; no new session cookie is issued. It returns current account projections. Real MySQL tests establish an old snapshot, change authority independently, and verify that a current read rejects it. Separate lock-wait probes verify session deletion, account disabling and permission deletion cannot commit while a write holds authority locks.

### 3. Medium — confidential rejection draft lifetime

An HR rejection explanation remained in browser memory after logout/session expiry, and cancellation could reuse it for another employee's request.

**Fix:** authentication teardown clears the explanation and confirmation state. Opening a rejection, cancelling or pressing Escape resets its draft. Synthetic shared-browser/event regressions verify a later user/request receives no previous explanation.

### 4. Medium — delayed response affects replacement session

A 401 from a request issued before logout/relogin could clear the replacement login.

**Fix:** `src/api/request.js` binds expiry handling to the authentication generation captured when the request started. Only a current-generation protected 401 triggers cleanup; an old response cannot expire the newer session.

### 5. Low — replacement-string interpretation corrupts generated documents

The custom DOCX renderer inserted escaped text using a JavaScript string replacement argument. Valid text containing `$&`, `$'`, ``$` `` or `$$` was interpreted as replacement instructions, duplicating document XML or changing literal content. This was a document integrity/issuance failure; code execution was not demonstrated.

**Fix:** the replacement uses a callback returning literal XML. Three regressions cover titles, bodies and saved employee values; they failed before the fix and now preserve the exact text and a single document/body structure.

### 6. Functional validation regression — custom document completion

Custom text templates were excluded from the UI's required issuance fields because the interface only tested a supplied Word `templateKey`. Server validation still rejected missing data; this was not a demonstrated server authorization bypass.

**Fix:** the HR view renders the required custom-template fields, validates them and sends entered `paperData`. Missing required fields prevent submission; the server remains authoritative.

### 7. Audit visibility gap — career history

HR activity omitted career-history corrections and revision reads despite their existing audit rows.

**Fix:** include those entity types in the HR activity allowlist. Administrator access retains its wider audit view; unrelated security/account events are not exposed to HR.

## OWASP control and evidence matrix

The category names below identify the review areas. Findings and safeguards describe this repository's code and tests, not a declaration that every possible vulnerability is absent.

| OWASP 2025 area | Inspected/implemented controls | Evidence and limits |
| --- | --- | --- |
| A01 Access control | Exact roles and permissions, session-derived ownership, identifier/parent associations, fresh transactional guards, separate export grant | Mutation, server, cross-employee, export and race regressions. Staff direction scopes still require ministry policy. |
| A02 Configuration | Loopback/development-only startup, production refusal, static allowlist with realpath containment, CSP/security headers/no-store, no trust in forwarded TLS headers | Static/header/cookie/server tests. Production HTTPS/proxy/host hardening requires approved deployment. |
| A03 Supply chain | Lockfile, runtime baseline check, local fonts, checksum-pinned templates, dependency audit | Current `npm audit` reports zero known advisories. This does not scan Node/Windows/Office/MySQL installations or prove packages safe. |
| A04 Cryptography | Salted scrypt N=2^17/r=8/p=1, bounded hashing; random opaque sessions stored hashed; contextual AES-256-GCM, key IDs/keyring | Crypto, keyring, encrypted storage and restart tests. Core summaries/legacy data are not all application encrypted; disk/backup/key custody remain operational duties. |
| A05 Injection | Parameter placeholders for values; fixed/allowlisted SQL fragments and identifiers; escaped HTML/XML; XLSX string cells; process argv with shell disabled | No confirmed SQL/OS injection, XSS or request-controlled traversal in reviewed flows; literal DOCX replacement fixed. Not an untrusted-upload security assessment. |
| A06 Design | Server workflow states, optimistic versions, balance/exception rules, durable submission idempotency, atomic workflow/audit/file transactions | Business/ownership/retry and concurrency gates. Official ministry rules and supported rendering service still need approval. |
| A07 Authentication | HttpOnly/Strict host-only cookies, Secure with TLS; local HTTP exception; 15-minute idle/four-hour absolute session lifetime; generic login failures and durable quotas; login commit revalidation | Cookie/session/login and race tests. Demo credentials stay local; SSO/MFA, password reset, approved handover and forced first-login rotation remain pending. |
| A08 Integrity | Pinned source models, immutable revisions, expected versions, authenticated ciphertext context, retained issued bytes, source/reference snapshots | Rendering/revision/key-context/issuance tests; replacement-string bug fixed. Ministry template/reference approval is separate. |
| A09 Logging | Mandatory transactional business audits, correlated bounded denial events, workflow history, restricted activity feed, audit outbox/signed export support | Audit failure rollback, feed/denial/export tests. Independent immutable retention and active alerting require deployment setup; coalesced denial logs are not an exact attack counter. |
| A10 Exceptional conditions | Payload limits, input allowlists, bounded pool/admission/queries/transactions/hash/conversion work; generic failures and rollback | Deadline/overload/recovery tests. Resource limits are finite safeguards, not a promise of arbitrary production throughput. |

## Sources and implementation references

- [Authorization cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): per-request checks, correct authorization location, least privilege and denial by default. Implementation: `server/lib/authorization.mjs`, protected feature handlers and transactional stores.
- [Session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html): protected cookies, server expiration and invalidation. Implementation: `server/features/auth.mjs`, `server/db/sessions.mjs`, `src/api/request.js`, auth teardown.
- [Password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html): repository scrypt parameters match a listed minimum configuration. No plaintext password persistence or audit payloads.
- [SQL injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html) and [OS command injection defense](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html): placeholders, controlled identifiers and separated process arguments.
- [Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html): minimized event context, confidentiality and protection against logging overload.
- [Node.js security](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html): bounded resources, safe errors and dependency/host maintenance.
- [MySQL locking reads](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html): current reads and locks held through transaction completion. Code uses `LOCK IN SHARE MODE` for account associations to retain MySQL/MariaDB syntax compatibility; this run verifies installed MySQL, not every MariaDB version.

## Remaining deployment and policy work

1. Approve institutional identity/SSO/MFA and account verification. Implement password reset/first-login rotation if local passwords remain. Keep weak synthetic demo identities confined to development; do not expose this service publicly.
2. Approve HTTPS, host/proxy trust, supported runtime/database/Office patch levels and least-privilege service identities. Review the printed runtime grant plan against actual grants, including inherited privileges.
3. Approve access scopes, export custody, retention/classification, encrypted disks/backups, separate key custody and a tested recovery/rotation procedure. Re-encrypt historical plaintext only through a reviewed migration.
4. Set up independent immutable audit retention, monitoring and incident response. Application audit tables alone cannot resist a privileged database/host attacker.
5. Approve a supported isolated rendering service/durable bounded queue and the official templates/reference scales. Existing ZIP parsers handle checksum-pinned local sources; do not repurpose them for arbitrary uploads without streaming expansion limits and upload controls.
6. Calibrate session inactivity, request limits and capacity with the ministry's risk policy and realistic anonymized workloads on deployment hardware. The present 15-minute inactivity setting requires explicit security approval for sensitive personnel use.

## Verification

Focused regressions were observed failing before implementation. Independent read-only review found no further substantive defect in the changed scope and ran 66 focused regressions successfully.

- Full registered `npm.cmd test`: **676 passed, zero failures, zero skips**, plus six smoke commands, on Node v24.22.0. Disposable MySQL reference/integration tests, actual admin/career/pagination browser checks and Word/PDF integration were enabled. This includes the previously unfinished authorization, activity and browser-session/template regressions, now registered in normal scripts.
- Dependency audit: `npm audit` reports **zero known advisories**. Runtime, database, OS and Office patch management are separate.
- [Bounded synthetic concurrency results](2026-10-21-security-load-results.json): 1,200 authenticated reads at concurrency 10/50/100 all returned 200; p95 at concurrency 100 was approximately 95.9 ms for this local fixture. One hundred concurrent submissions all returned 201. Cross-employee access returned 404; duplicate retry returned 201/200 for one request. A submission and unrelated read completed while conversion was deliberately paused outside business transactions.
- Forced overload: 180 requests produced 100 successes and 80 controlled 503 responses; readiness recovered to 200 and the pool had no active/waiting leases. These are overload safety checks, not normal capacity promises.
- Twenty-four concurrent valid logins all succeeded in approximately 3.20 seconds; observed peak RSS was about 458 MiB including the in-process synthetic client and fixtures. All 102 committed document requests matched their submission/workflow audits; all 1,440 audit records had an outbox event.
- Real locking tests verified that disabled/password-changed accounts cannot authenticate using a stale verification, old transaction snapshots cannot retain disabled authority, and concurrent revocation is serialized by the current-read locks.

The synthetic fixture uses a converter stub for its pressure test; actual Word conversion is exercised separately by the full suite. This is a bounded local workload with pre-created sessions, not production sizing, a sustained soak test or a zero-vulnerability guarantee. Automated regressions and pressure tests did not use the configured personnel database. Post-restart readiness and unauthenticated access checks used the normal local portal; no personnel records were read or edited. These checks returned 200 for readiness, 401 for protected HR/admin endpoints and 404 for private files/retired payroll. The disposable MySQL service was stopped. No new migration is required for these code fixes; the local portal has been restarted to load updated backend modules.
