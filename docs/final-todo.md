# Final project TODO list

This list tracks agreed remaining work. Add other tasks as they are confirmed.

## Persistence and security

- [x] Add encrypted durable PDF queuing, bounded admission/retries, interrupted-worker recovery, atomic issuance/audit/notification finalization and localized RH progress feedback. The corrected real Word load run issued 35/35 papers, including 2/5/10-request bursts, and verified each PDF's owner and identity. See [queue verification](reviews/2026-10-21-durable-pdf-queue.md).
- [ ] Approve a ministry-server conversion platform and capacity target. Desktop Word remains serial and has unattended-automation limitations; repeat the queue workload on approved test infrastructure and measure longer mixed-load stability before setting service commitments.

- [x] Split RH navigation into independent Career Management (civil/initial/current), Career Progression (only grade/senior-position/senior-function histories) and Professional Record (additional workbook records and termination reasons) menus.
- [x] Add employee-linked qualifications, training/retraining, special situations and end-of-employment records, with database references, encrypted corrections, retained revisions and transactional audits.
- [x] Add a read-only employment-termination reasons list from the supplied workbook. Preserve its distinction from senior-function termination reasons.
- [ ] Obtain DRH approval of the extracted education/certificate/training/special-situation/termination options and translated labels, required fields and date safeguards. Keep the source dropdown/date anomalies documented in [workbook supplements](career-supplements-workbook.md).
- [ ] Agree how a termination or special situation activates official employee/account/payroll status. Current entries record archival facts without automatic status changes.
- [ ] Extend internal dossier print/XLSX outputs to the additional workbook records if DRH approves their layout and exported-data scope. Current exports cover the original three status sections.

- [x] Add acquisition/query/transaction budgets, server lock/read limits, persisted inactivity expiry, bounded denial logging, request correlation and restricted operational metrics.
- [x] Add encrypted key IDs/legacy recovery support, encrypt all new PDF outputs and employee leave reasons, and remove password hashes from non-login reads.
- [x] Add transactionally generated audit-export evidence, signed export batches, explicit export permission and tested least-privilege runtime grant tooling.
- [x] Add server paging/search/counts for requests/accounts and transactional identifier high-water marks; verify older-than-500 access, stale UI responses and cross-employee isolation.
- [x] Add a failing-on-regression load command covering authenticated reads, concurrent writes, overload recovery, idempotency, audit evidence and login bursts. See [security remediation and remaining deployment requirements](security-remediation.md).
- [x] Review server ownership checks, authentication-cookie attributes, browser token storage and SQL parameters. Tighten session expiry and bind pagination values; see [endpoint/session verification](reviews/2026-10-20-endpoint-session-security.md).
- [ ] Approve the 30-minute inactivity and eight-hour absolute session policy. Notification polling does not renew sessions; managed workstation locking and institutional session policy still need confirmation.
- [ ] Configure independent durable audit retention/checkpoints and an exporter identity/key outside the portal process. The outbox/signed exporter is implemented; an approved external immutable sink is not configured.
- [ ] Establish protected keyring custody/backup and an audited historical re-encryption procedure. Preserve the original blind-index key and all keys needed by existing ciphertext; test a full infrastructure restore.
- [ ] Approve the personnel current-state reconciliation policy before synchronizing legacy directory/decisions and encrypted workbook snapshots. See [personnel sources](personnel-authority.md).

- [x] Persist form options/geography, employee profiles, audit activity and login quotas; verify restart behavior and access boundaries.
- [x] Retire self-registration and administrative account approval while preserving existing accounts and historical records. Confirm the ministry's employee/account association policy before implementing its replacement.
- [x] Add durable actor-scoped document/leave retry keys, fixed-template leave durations, conversion outside database locks and session/permission revalidation before issuance commits.
- [x] Provide an administrator audit feed with actor, action, outcome, local timestamps, server-side filters and pagination; record minimized authorization denials.
- [x] Standardize action colors and confirmation dialogs, remove illustrative modules and unnecessary presentation notes, and provide a guarded cleanup tool for verified empty obsolete tables.
- [x] Update the MySQL driver, harden role checks, audit sensitive reads and require verified TLS for remote database connections.
- [ ] Update the installed Node runtime to the current Node 24 LTS security patch and rerun tests.
- [ ] Configure ministry SSO/MFA and HTTPS, approve network/proxy settings and replace local demo credentials before deployment.
- [ ] Separate migration/runtime database principals, independently retain audit logs, and test encrypted storage/backups/key restoration.
- [ ] Approve retention and capacity limits for durable submission keys, audit events and archived account applications. Expired retry keys must not be removed before the ministry's retry/reconciliation window; historical personnel and issuance evidence must remain recoverable under the approved retention policy.
- [ ] Confirm official document templates/signing, personnel sources, retention rules and operational monitoring.

See [the persistence map](data-persistence.md) and [security review](security-review.md) for exact scope.












## Career reference data

- [ ] Review the broader rank catalog from `cours excel.xlsm` before importing it. The user confirmed on 19 October 2026 that existing database references must remain in use pending approval. The workbook contains 329 rank rows, including six groups with conflicting categories. Reconcile conflicting source rows, extended categories and historical applicability; do not silently replace existing reference snapshots. See [the workbook audit](career-history-workbook.md).
- [ ] Complete approval and statutory integration of the career references.
  - [x] Migration 009 stores the six workbook lookup tables in typed MySQL snapshots; records and revisions are linked to their reference snapshot.
  - [x] Admin-only reference editing, confirmation, optimistic concurrency, transaction-scoped audit, database-backed RH dropdowns and server calculations are integrated. Historical records retain their original values and reference version.
  - [ ] Obtain ministry approval of the provisional workbook values. Define effective-date applicability and reconcile with statutory `grades` and `positions` before official use.
    - **What this means:** storing the workbook scales in MySQL and allowing an administrator to edit them does not establish their official validity. DRH must confirm the applicable grades, categories, indices, seniority scales and position allowances against approved source documents.
    - **Required work:** record the approving authority, source document/reference, approval date, effective start date and any end date for each approved scale version. Confirm which employee groups and decision dates it applies to, and how overlapping or replacement scales are handled.
    - **Completion evidence:** approved sources are recorded; calculations select the applicable approved version using the ministry's confirmed rules; tests cover effective-date boundaries. Existing dossiers retain their recorded versions unless an explicit, authorized and audited update is made.
  - [x] Preserve the original Excel formula inventory and JavaScript seed/presentation baseline.
  - [x] Verify source reconstruction, unauthorized-access rejection, rollback, version pinning and restart persistence in disposable MySQL.
  - [ ] Define an explicit process for adopting a newer scale on an existing employee dossier; never silently recalculate it.
  - [ ] Add ministry-approved reference imports and an approval workflow with supporting source documents.

**Completion criteria:** the three career forms use the approved database references; their existing workflows still pass; historical calculations retain their original reference versions; reference changes are authorized and audited.

## Excel macros and worksheet buttons

- [ ] Inspect the workbook's VBA and worksheet buttons, then implement the required behavior that is still missing.
  - **What this means:** the fields, formulas and register columns have been examined, but the workbook's VBA has not been inspected completely. We cannot yet confirm whether its buttons perform additional validation, record insertion, navigation, printing, export or other actions. These are possibilities to investigate, not confirmed workbook features.
  - **Required work:** inspect a read-only copy without executing its macros; inventory the VBA procedures, button assignments and their dependencies. Compare each action with the website and ask DRH which behaviors are required, replaced by an existing website workflow, or unnecessary.
  - **Implementation:** reproduce approved missing actions using the existing application architecture. Any action that reads or changes personnel data must use server authorization, validation and the appropriate audited database transaction; do not embed or execute VBA in the website.
  - **Completion evidence:** every identified button/procedure has a documented disposition and supporting tests for implemented behavior, including invalid input, unauthorized access and persistence where relevant. DRH confirms that the required workbook workflows are covered.

## Career exports and printing

- [x] Export the filtered civil, initial recruitment and current administrative registers to XLSX with the workbook column order, exact textual identifiers and Arabic/French/English labels.
- [x] Print a saved employee career dossier containing all three sections, with local fonts, RTL and browser Save as PDF support.
- [x] Require RH permissions, CSRF and confirmation; commit output checksum audits before delivering data; verify denied access, audit failure and browser output flows.
- [ ] Obtain DRH approval of the internal dossier layout and define handling/retention of exported files and printed copies. Official signed documents still require approved templates and a signing workflow.

See [career export documentation](career-exports.md) for usage, security boundaries and tests. These exports contain saved values; original workbook macros and formula-bearing workbook reproduction remain separate work.

## Ministry employee papers

- [ ] Ask the supervisor for the approved executive decree number, decree date and covered employee category for sick-leave and maternity papers. These blanks exist in the supplied Word models. Confirm and store the authoritative reference values before enabling automatic reference prefill; the system must not invent them. Until confirmed, RH must verify and supply them before preparing a paper.
- [ ] Replace the local Microsoft Word automation adapter with an approved, supported conversion service before production deployment. Keep processing on ministry-controlled infrastructure, secure temporary files, and validate the installed fonts and rendered layouts against the original models. The current adapter is for the Windows prototype.

- [x] Inspect the 13 supplied Word templates and map their four document types and nine leave types to employee and RH workflows.
- [x] Add supplementary request fields, RH issuance confirmation, protected PDF delivery and employee tracking while preserving historical requests.
- [x] Share the annual balance between domestic and abroad leave; retain approved leave decisions when a paper is issued.
- [x] Add private database-backed ready notifications, download/print instructions and separate audited RH confirmation of handwritten signature and DRH stamp. No electronic signature is used.
- [ ] Obtain a corrected maternity model: the supplied source conflicts between 98 and 150 days. Confirm applicable entitlement rules with DRH.
- [ ] Complete and approve the unfinished generic exceptional leave model.
- [x] Convert all 13 original models through installed Microsoft Word and visually compare filled French visa and Arabic annual-leave samples against original Word exports. Preserve source-template SHA-256, template key/version, field-map SHA-256 and generated PDF SHA-256 in protected issuance records/audits; verify unchanged XML formatting and nonmapped package content.
- [x] Remove red formatting annotations, lines and arrows from runtime Word copies at the user's request, while retaining original-source and cleaned-template checksums. Keep the supplied Desktop originals unchanged.
- [ ] Obtain DRH layout approval. Legacy ministry wording and a fixed 2018 remain in the supplied models. Filled reference/date lines can wrap differently; the models need adequate space for actual values. Recheck rendering after approved template changes; do not claim pixel-identical output for every possible value.
- [ ] Add ministry-approved multilingual grade/function labels to the database-backed career references. Existing grades use one stored label; an Arabic-only grade cannot automatically supply the French visa paper's Latin grade. RH must supply the missing correct-language label until an approved translation is stored.
- [ ] Obtain DRH approval of hierarchical approval, official numbering, physical signing/stamping, supporting evidence, salary rules and retention. Papers remain unsigned until printed and signed/stamped in person; RH's recorded completion declares that physical act and is not an electronic signature.
- [ ] Plan an audited conversion of any legacy plaintext document files and leave reasons; the new protection does not retroactively rewrite historical content.

See [ministry paper workflows and security boundaries](ministry-papers.md).

## Administrator provisioning and document text

- [x] Administrator-created, uniquely employee-linked Employee/HR/Admin accounts with strong salted password hashing and transactional audits.
- [x] Versioned document text editing, approved field tokens, original Word preservation, pinned request revisions and encrypted audited issuance.
- [ ] Add an approved password reset/rotation and first-login password-change policy before broader deployment.
- [ ] Obtain ministry approval of new/edited text and bilingual personnel/rank values; never guess missing official translations.

## Application cleanup and developer handover

- [x] Retire the standalone no-login presentation server and its launch command. Keep synthetic fixtures under the automated test lifecycle; preserve authenticated portal access and saved database records.
- [x] Update [the HTML developer guide](project-documentation.html) with current role workflows, administrator account creation, editable document revisions, career supplements, API/storage/function maps and explicit remaining limitations. Remove retired presentation launch instructions.
- [x] Reproduce and fix the earlier authorization/session/custom-template regressions, register their tests and map implemented controls to OWASP guidance. See [the OWASP review](reviews/2026-10-21-owasp-review.md) for exact evidence and limitations.
- [ ] Complete ministry deployment approval: institutional authentication/MFA or an approved local-password reset/first-login-change process; HTTPS/proxy policy; independent audit retention/alerting; least-privilege identities; protected backups/key custody and recovery; session/capacity policy. An OWASP code review is not production certification.

- [x] Retire Payroll and Help navigation, APIs and dedicated code; revoke payroll access and provide audited cleanup of verified empty payroll tables while preserving historical data.
