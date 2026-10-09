# Persisted, linked career records

## What is saved

The normal authenticated portal stores the three sections in the configured MySQL database:

- Civil status (`civil`). Saving a new civil record also creates its employee directory row.
- Administrative status at initial recruitment (`initial`). RH selects an employee with a saved civil record.
- Current administrative status (`current`). RH selects the same employee; this section does not create another employee.

All three sections use `employees.employee_id` as their stable link. Names and identifiers are unsuitable as foreign keys because corrections can change them. A successful save returns to the relevant section's register and refreshes its list. The presentation server remains an isolated, unsaved demonstration.

The initial register maps its workbook employment, status, decision and visa columns to the saved recruitment fields. Initial administrative status is an explicit required RH choice; old records without one remain unassigned until corrected. All editable career dates must be real calendar dates no later than today in Africa/Algiers. Administrative dates cannot precede the linked civil birth date. These checks run on Next, Review and Save and on the server; inspection mode does not bypass saves. Field feedback remains generic.

## Migration 008

Run `npm.cmd run db:migrate` before starting the normal server. Migration 008 adds:

| Table | Purpose |
| --- | --- |
| `employee_career_records` | One versioned, encrypted record per employee and section; foreign keys to the employee and RH actor. |
| `employee_career_record_revisions` | Encrypted creation and modification snapshots, encrypted correction reasons, actor and timestamp. |
| `employee_internal_code_sequence` | Locked counter used to allocate generated identifiers atomically. |

Existing migrations and the original SQL reference are preserved. The runner applies these additions to `DB_NAME`; it does not create a second application database or import workbook rows automatically.

## Automatically generated matricule

For a newly created employee, both `employee_number` (matricule) and `internal_code` receive the generated 12-digit identifier:

1. Six zero-padded counter digits, allocated under a database lock.
2. Last two digits of the birth year.
3. NIN digits 11–14, counted from one.

RH cannot supply or override this identifier. The sequence starts above existing numeric identifiers. Existing imported matricules are preserved. A civil correction preserves the counter; if its birth-year/NIN suffix changes, the internal code is recomputed. A matricule previously generated from the same code follows that correction. The employee ID and its linked records remain unchanged.

## Key configuration and backups

Set `PERSONNEL_ENCRYPTION_KEY` in the local, ignored `.env` file. It must be a base64 encoding of 32 random bytes. `.env.example` contains the configuration name and a generation command, never a real key.

Generate the key once. Keep a protected backup separately from database backups. Losing the key makes encrypted records and their history unreadable. Replacing the key after records exist is not a supported rotation procedure and also changes uniqueness indexes. The server never creates a replacement automatically or writes plaintext when the key is unavailable; the protected API is unavailable until the key is restored.

## Protection and authorization

- Full new form payloads and revision snapshots use authenticated AES-256-GCM encryption with a random nonce. Employee ID, section, version and payload purpose are authenticated context, preventing ciphertext from being moved to another dossier or used as a correction reason.
- NIN and social-security uniqueness use separate HMAC blind indexes. The database does not store a second cleartext copy of these identifiers.
- RH permissions are checked by the server; employee and administrator accounts cannot use these dossier endpoints. Modification needs `employees.manage`; reads need `employees.view`, and revision history additionally needs `history.view`.
- Writes require same-origin requests and a valid CSRF token. Body size, filters, editable fields and identifiers are bounded and validated. SQL values use parameters.
- All readonly calculations and linked identities are recomputed on the server. Client form fields cannot assign another employee's identity.
- Updates need a correction reason and the version that RH opened. Administrative saves also check the civil version. A stale edit cannot overwrite a newer record silently.
- Employee/record/revision/audit changes commit together. A failed audit insert rolls the save back. Reads are audited too. Audit metadata avoids plaintext form fields and correction reasons.
- Registers follow the workbook columns. Full NIN and NSS/social-security identifiers, civil parent names and birth date are available only in the authorized, paginated RH civil-status register; administrative registers do not include NIN/NSS. Address, phone and other non-register details require an explicit dossier read. Every register read records the section, page and returned employee IDs in the same audit transaction without logging the identifiers themselves. The application exposes no record deletion endpoint.

## Boundaries

The user interface has no version-history button, panel, or revision pagination, and linked-section buttons do not display version numbers. The browser does not fetch revision history. Encrypted database revisions, transactional audit records, correction reasons, and server-side version checks remain in place for traceability and conflict protection.

Directory names, matricules, internal codes and operational metadata remain searchable plaintext in existing tables. Existing legacy personnel, account applications and other modules are not retroactively encrypted by this migration. New civil records keep sensitive DOB/birthplace in the encrypted payload rather than adding new cleartext duplicates; existing imported core values are preserved.

Creating a career dossier does not create or approve a login account. The existing account approval process still requires a separately verified directory identity/contact record; no account is automatically attached to a newly created employee.

Application history is append-only through these APIs. This does not make MySQL administrator access tamper-proof. Production deployment still needs approved identity integration, TLS, database least-privilege grants, protected backups/key custody and independent audit retention. The existing development server remains restricted to loopback and fictional demo accounts.

## Verification

Pure security/API tests run without database credentials. Integration tests use `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD` and create/drop only a uniquely named test schema; never point them at real personnel data. The suite checks encrypted storage, all three linked saves, calculation tampering, concurrent identifier allocation, stale edits, duplicate identities, authorization/CSRF, transactional audit rollback and persistence after closing and reopening the server and database pool.

Verified on 2026-10-07: eight real MySQL integration cases, 106 UI unit tests and the full UI smoke suite passed. Browser checks passed for authenticated creation of all three linked sections, correction with a reason and history, and isolated presentation forms in French, English and Arabic. Migration 008 was applied locally with existing employee/account counts unchanged.

The cryptographic implementation uses the authenticated-encryption APIs documented in the [Node.js crypto reference](https://nodejs.org/docs/latest-v24.x/api/crypto.html).
