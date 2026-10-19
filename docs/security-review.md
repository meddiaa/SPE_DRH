# Security review — 9–10 October 2026

Follow-up: [20 October remediation, application changes, load evidence and remaining deployment controls](security-remediation.md). The original dated observations below are retained as history.

Reviewed the Node portal, presentation isolation, database access, frontend rendering/state cleanup, migrations, dependencies, accounts, careers, documents, leave, profiles, payroll and audit activity. Verification uses synthetic records in disposable MySQL schemas, UI tests and a real browser. This is an application review, not a ministry infrastructure penetration test or certification.

## Findings fixed

| Finding | Correction |
| --- | --- |
| MySQL driver had published authentication-downgrade/decompression advisories | Updated `mysql2` to 3.24.5; disabled cleartext plugins and protocol compression |
| Restart erased login/signup limits | Durable hashed quota keys, expiration and serialized database transactions |
| A valid account could reset another account's failure window | Independent account/IP limits; success clears only its account bucket |
| MySQL-equivalent username spellings bypassed the account limit | Known account/application limits use the resolved database identity rather than the supplied spelling |
| Some fixed-role APIs relied on permissions alone | Admin/HR operations require exact role plus permission; accidental grants cannot open another workspace |
| Sensitive account/document/leave reads lacked audits | Shared read transactions commit a minimized audit before delivery; audit failure prevents a response |
| Remote MySQL could use unverified plaintext transport | Non-local connections require a trusted CA and certificate/hostname verification |
| Auth console logs included usernames/internal DB error text | Removed these fields; audit records retain actor references |
| HTTP resource deadlines were too permissive | Explicit header/body/idle/keep-alive limits and requests-per-socket bound |
| Profile/payroll/history used sample or incomplete data | Authorized database reads; minimized summaries; no private payslip file paths |

Maintainer sources: [auth plugin advisory](https://github.com/sidorares/node-mysql2/security/advisories/GHSA-3f6p-5ww8-9rcr), [decompression advisory](https://github.com/sidorares/node-mysql2/security/advisories/GHSA-rgwj-5xj2-c3m3). npm's advisory database reports zero known dependency vulnerabilities after the update; this does not prove the absence of application/runtime vulnerabilities.

## Controls verified

- Server roles/permissions and ownership checks for employee requests, leave, downloads and profiles; caller-supplied IDs cannot select another employee profile.
- Exact Origin and CSRF checks for writes, bounded JSON, strict field validation, parameterized SQL.
- Salted scrypt hashes, random hashed session tokens, HttpOnly/SameSite cookies, session expiry/revocation and live account permissions.
- AES-256-GCM career payloads/reasons, employee/section/version context binding, purpose-separated blind indexes and unique identity allocation.
- Atomic workflow/audit writes, optimistic conflicts, counter concurrency and rollback on audit/revision failures.
- Escaped UI values, CSP, no-store, anti-framing, explicit static allowlist and realpath containment; configuration, SQL and server modules are not served.
- Separate read-only presentation mode; normal server still refuses public binding and production mode.

Tests cover cross-employee denial, invalid fields, missing CSRF/Origin, wrong roles with forged permissions, altered ciphertext, unavailable keys, stale responses, audit rollback, concurrent quotas, login-reset bypass, database reconnect and full restart. Real-browser career checks exercise database references, linked saves and corrections. See `package.json`; integration tests require isolated `TEST_DB_*` credentials. Remote CA policy is unit tested; the actual ministry TLS handshake remains to be verified with its server/certificates.

### Verification performed

- Full `npm test` passed: 138 backend checks, 196 UI checks and seven workflow smoke scripts.
- After resolving database-equivalent username throttling, its new regression passed; six authentication/registration checks were rerun successfully against the final auth implementation.
- The real-browser linked career workflow passed with database-backed references, corrections and Arabic/RTL rendering.
- `npm audit --omit=dev` reported zero known dependency advisories; `git diff --check` passed.
- Local migrations 011 and 013 were applied. Before/after row counts and SHA-256 comparisons across all 42 pre-existing business tables matched, including encrypted records and audit history. Migration metadata and newly added columns/tables were excluded from the old-data comparison.
- The restarted local portal passed live login/logout, career list, form references, payroll periods, own profile and activity reads, wrong-role denial and blocking of `.env`, server and SQL files.

These checks used an isolated disposable MySQL service for synthetic test records. The local configured database was used only for migration preservation checks and authenticated read/startup verification.

## Remaining host/deployment requirements

1. **Update Node.** The inspected Windows runtime is 24.12.0, older than later security fixes. Install the current Node 24 LTS patch (24.21.0 at review time), then rerun tests. Official sources: [July security release](https://nodejs.org/en/blog/vulnerability/july-2026-security-releases), [24.21.0 release](https://nodejs.org/en/blog/release/v24.21.0). npm audit does not scan Node itself; the global runtime was not replaced by this repository change.
2. **Institutional authentication/HTTPS.** Requested weak demo accounts remain confined to local development. Ministry SSO/MFA, certificates, proxy trust and network access need approved configuration before production can be enabled.
3. **Storage/backups.** Career payloads/reasons are application encrypted. Core employee summaries, application contact data, payroll amounts, PDF bytes and operational metadata remain database readable. Protect disks, database access, backups and separate key backups; test restoration. Every table is not application encrypted.
4. **Least privilege/independent audits.** Separate migration and runtime database users. Runtime privileges should exclude DDL and updating/deleting audits/revisions. Independently retain/monitor audit logs so a compromised DB principal cannot rewrite history. Application audit tables alone do not resist a privileged database attacker.
5. **Operational assessment.** Ministry employee sources, retention/access policies, official signing, monitoring, incident response and server/database patching still need approval and independent verification.

No zero-vulnerability or production-readiness guarantee is made. Deployment restrictions remain in force.
