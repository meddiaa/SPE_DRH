# Ownership, authentication cookies and SQL parameters

Reviewed 20 October 2026 (Africa/Algiers). Scope: Node endpoint handlers, their database adapters, session issuance/validation and frontend storage. Verification uses synthetic records on a separate local MySQL instance; the configured personnel database and its credentials are not changed.

## Findings and changes

| Requested control | Finding and resulting behavior |
| --- | --- |
| Employee ownership | Document and leave lists, counts, details and downloads use the authenticated session's employee ID. Profile, leave balance and notifications also derive identity from that session. Employee request bodies cannot assign another owner. Downloads additionally verify that the issued document belongs to the request's employee. |
| Staff access | HR personnel, career, payroll and export endpoints require the exact HR role and relevant permission. Administrative account/audit lists require the admin role and permission. These are intentionally authorized staff reads across employees; direction-specific restrictions still need an approved ministry policy. |
| Missing personnel association | Document/leave handlers now reject an employee session without a positive integer employee ID before reading data. Employee balance requests reject caller-supplied identity parameters. |
| Browser storage | Authentication uses random 256-bit opaque tokens, not JWTs. Only a token hash is stored in the session table. The browser receives the authentication token through an HttpOnly cookie, never through login JSON or local/session storage. The CSRF value returned in JSON is a separate request-verification token, not an authentication bearer credential. Local storage is used only for `spe-drh.language`. |
| Cookie attributes | Session and CSRF cookies use `HttpOnly`, `SameSite=Strict`, `Path=/` and no Domain. Cookie helpers now default to `Secure`. The explicit exception is the existing loopback HTTP development server; those cookies cannot honestly be described as Secure. Direct non-loopback HTTP authentication is rejected even with a forged `X-Forwarded-Proto`. Real HTTPS is still required before deployment; no trusted proxy or production TLS integration is claimed. |
| Expiration | Shared server policy now limits sessions to 15 idle minutes and four absolute hours. Notification polling does not extend inactivity. Validation, touching and cleanup enforce both deadlines; the absolute age check also caps older eight-hour sessions. Logout revokes the database session. The four-hour cookie does not override the shorter server idle deadline. |
| SQL values | Reviewed query/execute calls and SQL-building helpers. User-supplied names, search terms, IDs, dates and other values use bound parameters. Converted the remaining validated numeric LIMIT/OFFSET interpolation in personnel, career records/history, payroll and activity to prepared parameters too. |
| SQL structure | Optional WHERE/JOIN clauses and IN placeholder counts are constructed from server-owned fragments. Career reference table/column names are internal constants. Migration SQL comes from versioned repository files. Cleanup DDL identifiers come from an exact obsolete-table allowlist; the grant-plan CLI validates its identifiers. SQL identifiers/DDL cannot generally be replaced by value placeholders. No request field is accepted as an arbitrary table name, column name, sort expression or SQL statement. |

## Verification

Final verification: `npm test` passed **553 tests, zero failures and zero skips**, plus the six existing smoke commands. Real MySQL, browser pagination/session-expiry checks and the optional Word/PDF integration were enabled on the isolated fixture. `git diff --check` passed. No new migration is required; restart the Node server to activate these code changes.

- Cookie tests cover TLS, local IPv4/IPv6 HTTP, rejected remote cleartext, rejected missing transport metadata and forged forwarding headers.
- A real-database TLS-transport login test checks all session-cookie attributes, four-hour expiry, hash-only storage and absence of the session token in response JSON. This exercises the authentication handler with a TLS-marked request; it does not claim a deployed TLS listener/certificate test.
- Real MySQL tests cover idle expiry, absolute expiry (including older sessions), expiry after reconnect and notification polling not touching activity.
- Cross-employee integration checks cover document detail/download/list, leave detail/download/list/balance isolation, and marking another employee's notification as read.
- HR/admin permission tests reject employee access even when an unrelated staff permission is mistakenly granted. Career-history tests bind entry ID to employee and history kind.
- Query tests include SQL-injection-like search strings and verify bound pagination values. Real database tests exercise the prepared statements.

These checks do not constitute a guarantee against every vulnerability or approval for public deployment. Existing authentication-provider, HTTPS, organizational scope, key handling and infrastructure work remains in [security remediation](../security-remediation.md).

References: [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [mysql2 prepared statements](https://sidorares.github.io/node-mysql2/docs/documentation/prepared-statements).
