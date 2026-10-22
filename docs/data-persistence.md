# Database persistence map

The shared document/leave letterhead is stored in immutable `ministry_letterhead_revisions` with its active pointer in `ministry_letterhead_state` (migration 030). Publications retain actor, reason, time and checksum. Issued-file provenance records the selected revision/hash; updates do not rewrite existing PDFs or original assets. See [administrator template and letterhead management](admin-account-and-template-management.md).

PDF issuance inputs and processing state now persist in `paper_jobs` (migration 029). `paper_job_queue_control` serializes admission and retains the converter safety barrier across worker loss. Encrypted payloads use the existing personnel key; final job success commits with the issued file, workflow, audit and ready notification. See [durable PDF generation](pdf-generation-queue.md).

The authenticated portal uses the configured MySQL database for saved business records. Automated UI tests use isolated fictional fixtures; there is no standalone presentation launch. Save/Confirm makes fields durable; unsaved drafts remain temporary and are not stored in browser storage.

| Data | Tables |
| --- | --- |
| Employee identities and organization | `employees`, `directions`, `positions`, `grades` |
| Every civil/initial/current form field and correction | Encrypted `employee_career_records` and `employee_career_record_revisions` |
| Automatic employee identifier counter | `employee_internal_code_sequence` and unique employee/record indexes |
| Qualifications, training, special situations and end of employment | `employee_career_supplement_entries`, `employee_career_supplement_revisions`; encrypted payloads/reasons, common civil employee link, version and duplicate controls |
| Workbook supplement dropdowns and termination reasons | `career_supplement_reference_snapshots`, `active_career_supplement_reference_snapshot`; immutable source snapshots consumed by the normal forms |
| Ranks, functions, categories and formula inputs | Typed `career_reference_*` tables and active snapshot pointer |
| Form choices and translated birthplace hierarchy | `form_reference_versions`, `form_reference_options`, `form_reference_wilayas`, `form_reference_dairas`, `form_reference_communes`, active catalog pointer |
| Accounts, roles, permissions and historical applications | `users`, `user_profiles`, `roles`, `permissions`, mapping tables, `account_applications` |
| Sessions and login quotas | `portal_sessions`, `security_rate_limits` |
| Document catalog, requests, issuance and PDF bytes | `document_catalog_types`, `document_requests`, `documents`, `document_files`, `attestations` |
| Leave types, requests, balances and yearly charges | `leave_types`, `leave_type_catalog`, `leave_requests`, `leave_balances`, `leave_request_charges` |
| Career decisions and personnel imports | `career_events`, `personnel_import_batches`, import source columns |
| Workflow and audit history | `workflow_actions`, `audit_logs` |
| Transactional minimal audit export evidence | `audit_export_outbox` |

Migration 011 imports the current form/geography baseline into typed, versioned references. Records/revisions retain their catalog version. Normal forms load MySQL choices and fail closed when unavailable; bundled source data serves only as a seed/presentation baseline. This preserves the current geography source and does not assert new legal approval of it.

Migration 013 adds durable security quotas. Historical migrations are not rewritten. Run `npm.cmd run db:migrate` before starting updated code. Existing records are preserved.

Passwords remain salted scrypt hashes, session tokens remain hashed, and sensitive career payloads/reasons remain encrypted. Profile identity comes exclusively from the verified session. Sensitive reads commit a minimized audit entry before delivery.

Payroll and Help are retired. Help had no dedicated storage; guarded cleanup removes only empty obsolete payroll tables and preserves populated historical records. Notifications, official signing/templates and institutional SSO remain separate work. UI translations, form definitions, validation code and fixed security policy belong in code; credentials and encryption keys belong in protected configuration.

Account applications are historical only: no signup/review API or UI remains. Migration 018 stores document/leave submission idempotency keys in `request_idempotency`; migration 019 removes the retired account-review grant. Empty obsolete tables can be inspected using `npm.cmd run db:cleanup`. Populated tables and all migration/audit history are preserved.
