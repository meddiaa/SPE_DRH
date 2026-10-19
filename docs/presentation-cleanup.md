# Presentation cleanup and workflow changes

## Implemented

- Retired self-registration, account requests, admin approval/rejection, pending-account login messages and the `accounts.review` permission. Existing accounts, authentication, fixed roles and employee ownership checks remain active. Future account association/SSO needs the ministry's decision.
- Enforced source-template leave durations before submission and approval. Invalid historical requests can still be rejected. The unresolved maternity and generic exceptional-leave source approvals remain on the final TODO list.
- Added actor-scoped document/leave submission operation keys. The frontend retains a key after a lost response; matching retries retrieve the saved request rather than create another one. Different employees cannot reuse a key to retrieve each other's requests.
- Moved PDF conversion outside database transactions. Finalization checks the request/input versions and a fresh RH session/permission using the same transaction connection. Only one concurrent issuance can commit its file, workflow, notification and audit.
- Bounded MySQL pool waiting to 100 and API admission to 128 in-flight operations. Saturation/transient database errors return a controlled retry response; HTTP timeouts are not database cancellation guarantees.
- Standardized shared navigation, layout, form fields, button intent and confirmation dialogs. Arabic remains the default and uses RTL; readable Arial/Noto Sans Arabic and the supplied ministry identity are retained.
- Added common confirmations for submissions, RH take/approve, logout, review returns and leaving unsaved forms; retained the existing save/delete/issue/export/signature confirmations. Cancelling keeps drafts; stale confirmations cannot execute after identity/page/version changes. Read-only browsing does not require repeated confirmations.
- Removed illustrative HR document navigation/fallbacks, demo presentation/footer notes, account-review UI and the generic Word-template callout. Necessary field errors, rejected-request reasons, unfinished-template warnings and relevant signature instructions remain.
- Admin history now shows translated actions/resources, actor account/ID, outcome and Algiers timestamps including seconds. Search, action, outcome and inclusive local-date filters run on the server with pagination. HR retains its limited feed. Read permissions cannot expose raw audit payloads or grant admin history.
- Added minimized failed authorization/CSRF audit events. Successful critical business mutations retain mandatory transactional audits. A database failure while logging a denial never grants access.

## Repository and database cleanup

Removed obsolete files:

- `server/features/registration.mjs`
- `src/features/registration/api.js`
- `src/features/registration/controller.js`
- `src/ui/module-preview.js`
- `tests/ui/registration.smoke.mjs`
- Five superseded planning notes under `docs/superpowers/plans/` (27/30 September and 7/8/9 October).

Removed the unused in-memory role store and approval translations/routes. The fixed role policy continues to come from database roles and grants. Removed tests for retired features were replaced with negative endpoint/navigation checks; employee linkage, ownership, audit and session checks remain.

No active business table was identified as disposable. The only retired table candidate, `account_applications`, contains two historical records in the configured local database and is therefore preserved under the user's **empty tables only** cleanup rule. Runtime code no longer reads or writes it. Historical migrations/checksums, the supplied reference schema, source provenance, user-supplied assets, audit logs and encrypted revisions remain necessary.

`npm.cmd run db:cleanup` inventories eligible tables without modifying them. Apply requires an exact allowlist while the portal is stopped. The utility checks inbound foreign keys, takes a write lock, recounts, refuses populated tables and records system audit events around DDL. MySQL DDL is not transactional. Never use recursive file/database deletion to clean project history.

## Apply and verify

```powershell
npm.cmd run db:migrate
npm.cmd start
```

Migration `018_submission_idempotency.sql` adds durable operation keys; `019_retire_account_approval.sql` removes the retired grant. Do not modify historical migrations or delete their checksums.

### Verification completed on 19 October 2026

- Full `npm test`: **484 tests passed, zero failed, zero skipped**, followed by six successful frontend smoke scripts. Both optional career-reference MySQL integration and installed Microsoft Word conversion were enabled. The Word conversion test completed in approximately 8.64 seconds during this run.
- Covered paused-converter contention, concurrent issuance, session revocation during conversion, actor-isolated retry keys, catalog retirement followed by a retry, fixed leave durations, cross-employee denial, audit privacy/failure, cleanup races and form confirmation cancellation/staleness.
- Real Chrome navigation/layout checks passed through `npm run test:scroll`, including Arabic RTL, shared button colors and scrolling across roles.
- Bounded synthetic load: 1,200 authenticated reads at concurrency 10/50/100 all returned 200; 100 concurrent submissions all returned 201. A matching retry pair returned 201/200 with one request. An unrelated submission completed while PDF conversion was paused. All 102 committed document requests had matching workflow and submission audit records.
- A 24-login burst returned 18 successes and six controlled busy responses. Password hashing remains admission-limited; this result is not a promise that all simultaneous logins succeed immediately. See [the synthetic load results](reviews/2026-10-19-cleanup-concurrency-results.json).
- Applied migrations 018 and 019 to the configured local database while the old portal was stopped. Row counts and SHA-256 comparisons before/after migration verified unchanged content in **51 preserved tables**, including 11 employees, four accounts, nine issued documents and two historical account applications. No populated table was dropped.
- Restarted the normal portal at `http://127.0.0.1:3000/`. Existing administrator, RH and employee accounts authenticated; users, the civil register and employee profile returned 200. A wrong-role RH read returned 403 and appeared in the admin audit feed. Retired account-request endpoints, `.env` and server source paths returned 404.
- `git diff --check` passed. No credentials, personnel payloads or encryption keys were written into this report. The separate disposable MySQL service used for tests was shut down afterward.

## Remaining deployment work

The presentation cleanup does not complete institutional SSO, runtime patching, approved reference/template rules, key rotation/recovery, independent immutable audit retention or a production infrastructure capacity assessment. These remain tracked in [the final TODO list](final-todo.md). The prototype's public/production startup restrictions remain enforced.
