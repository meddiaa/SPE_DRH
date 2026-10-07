# Linked Career Records Implementation Plan

> **For agentic workers:** Use the Superpowers development and verification workflows. Work within the ownership boundaries below; preserve existing uncommitted work.

**Goal:** Save civil status, initial administrative status and current administrative status in MySQL, linked to a single employee dossier, with protected data and audited creation/modification.

**Architecture:** Keep the existing Node server, MySQL migration runner and shared form metadata/validation. Each section has one versioned record per employee; AES-256-GCM protects the full form payload and revision snapshots, with employee/section/version bound as authenticated context. Stable employee IDs provide linkage; identifiers are never accepted from editable browser fields.

**Tech stack:** Node 24 built-ins, mysql2, existing plain JavaScript UI.

## Decisions

- Use the configured MySQL schema and add migration 008; do not modify old migrations or the original SQL snapshot.
- User clarification: new employees receive an automatically generated matricule using the same 12-digit internal-code rule; both core fields are populated from that generated code, never manual input. Preserve existing imported matricules. No automatic account creation.
- Allocate a six-digit counter under a database row lock. Internal code is counter + last two birth-year digits + NIN digits 11–14. Preserve the counter on corrections, audit suffix changes, and enforce uniqueness.
- Encrypt new complete form payloads and history. HMAC blind indexes prevent duplicate NIN/social-security records without plaintext identifier columns. Encryption and indexing keys derive separately from a locally configured 32-byte master key. Never log keys or plaintext forms. Directory names/internal code remain searchable legacy metadata, explicitly documented.
- Recompute readonly outputs on the server. Administrative identities come from the linked civil record. Updates require a reason and exact record version; administrative saves also check civil version.
- RH permissions required for reads/writes; origin/CSRF checks for writes, bounded body/filters, parameterized queries, audited detail/list/history reads. No deletion endpoint.
- Presentation stays isolated and unsaved; save buttons are offered by the normal authenticated portal.

## API contract

- `GET /api/hr/career-records?section=civil|initial|current&q=&name=&internalCode=&status=&page=` → `{employees:[{id,firstName,lastName,employeeNumber,internalCode,employmentStatus,recordVersion,sections,...safeDisplayFields}],page,pageSize,total}`. IDs are employee IDs. Lists mask NIN/SS numbers and omit parent/contact secrets; full details load explicitly.
- `POST /api/hr/career-records/civil` → body `{data,expectedVersion:0}`; creates employee + civil record + official internal code transactionally. Response `{employee,record,links}`, status 201.
- `GET /api/hr/employees/:id/career-records` → `{employee,records:{civil:record|null,initial:record|null,current:record|null},links}`.
- `POST /api/hr/employees/:id/career-records/:section` → `{data,expectedVersion,expectedCivilVersion?,reason?}`. Zero version creates; positive version updates. Administrative records require civil status and its current version. Updates require a reason. Response `{employee,record,links}`, status 201/200.
- `GET /api/hr/employees/:id/career-records/history` → protected revision history for RH with `history.view` and `employees.view`.
- Record: `{section,version,data,updatedAt,updatedBy}`; data includes server-derived identity and readonly calculations. Links: `{employeeId,internalCode,civilVersion,initialVersion,currentVersion}`.
- Invalid data: 400 `{error:'INVALID_FIELDS',fields:[fieldNames]}`; no exact failed rule or submitted value. Unauthorized: 401/403; conflicts: 409; absent record: 404; unavailable key: 503. All error details must stay generic.

## Tasks and ownership

- [x] Protection/schema worker: migration 008; `server/lib/personnel-protection.mjs`; `server/lib/career-record-validation.mjs`; pure security tests. Interface: `createPersonnelProtection(env=process.env)` returns `{encrypt(data,context),decrypt(envelope,context),blindIndex(value,purpose)}`. `validateCareerRecord(section,data,context={})` returns `{data,fields}`; administrative context contains `civilData,internalCode,employeeId`. Validation allows only editable field names, ignores/rejects supplied readonly identity, validates all required fields and outputs trusted calculated values.
- [x] Backend worker: `server/db/career-records.mjs` and `server/features/career-records.mjs`, transaction and handler tests. DB public interface `listCareerRecords(pool,{section,...filters,userId,ip},protection)`, `getCareerRecords(pool,{employeeId,userId,ip},protection)`, `saveCareerRecord(pool,{section,employeeId:null|number,data,expectedVersion,expectedCivilVersion,reason,userId,ip},protection)`, `getCareerRecordHistory(pool,{employeeId,userId,ip},protection)`. Returns DB result `{status,...payload}` as appropriate. Feature `createCareerRecordsFeature(auth,pool,protection)` returns `{handle}`. Share schema/protection expectations before implementing.
- [x] Frontend worker: reusable record API/controller, save+confirmation/reason forms, employee linkage and section lists, field metadata/views, main/state/session cleanup, UI tests. Notify root of new public module names. Preserve existing career-event workflow; keep presentation isolated. Prevent double saves and ignore responses after logout/navigation/identity changes.
- [x] Orchestrator: inspect each deliverable, wire server/protection configuration/static whitelist, configure a local ignored encryption key without exposing it, add end-to-end MySQL tests and documentation.
- [x] Verify real MySQL migrations, encrypted payload contents, create/read/update/linkage/restart persistence, duplicate identities, concurrent counter allocation and stale-version rejection, audit rollback, employee/admin denial and CSRF, presentation/UI regressions in three languages.

No commits or pushes are included in this request. Existing work is kept in the current working branch.
