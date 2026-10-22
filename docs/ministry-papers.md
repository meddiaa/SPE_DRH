# Ministry employee papers

## Activate locally

Keep the existing database credentials and `PERSONNEL_ENCRYPTION_KEY` in the ignored `.env` file. Install dependencies, stop the local portal, apply the new migrations, then start it again:

```powershell
npm.cmd ci
npm.cmd run db:migrate
npm.cmd start
```

Migrations **014**, **015** and **016** extend the configured database. They do not create a second personnel database, delete requests or replace previously issued files. Existing migration checksums remain unchanged. Back up the database and encryption key before migrating a database containing personnel data.

## Catalog and requests

The [source inventory](ministry-template-inventory.md) covers the 13 supplied Word templates. Their wording is input data; document contents are never executed.

| Employee entry | Papers |
| --- | --- |
| Request a document | Work certificate for a former employee, French work attestation for visa, employment declaration, installation minutes |
| Request leave | Annual leave, annual leave valid abroad, generic exceptional leave, birth of a child, circumcision, marriage, death, maternity, sick leave |

The employee chooses an active type, enters its supplementary information where applicable, reviews the request, then submits it. Catalog labels and forms support Arabic, French and English. The visa paper is French; the other supplied paper models are Arabic. Interface language does not silently translate an administrative document into a different official model.

The three original demonstration document types are retired from new selection, preserving their identifiers, labels and historical requests. Existing administrator-created types are preserved. An administrator can retire the new types using the existing catalog screens; retiring a type does not erase its history.

## RH processing

- Documents: take a submitted request, approve or reject with a reason, then issue the approved paper through the confirmation form.
- Leave: approve or reject through the existing decision form, then issue a paper for the approved leave through a separate confirmation form. Issuance leaves the leave decision **approved** and records a separate issuance event.
- RH issuance fields are prefilled from saved career/personnel records where available. RH verifies and completes only the paper's relevant fields; employee identity and request ownership come from the server.
- Required fields, valid dates, bounded text and supported field names are verified again by the server. Employment end cannot precede employment start. Appointment/certificate/service dates cannot be in the future; requested leave periods can be future dates.
- Issued papers are downloadable from request details and the employee's issued documents list. RH can download through the authorized leave detail; employee access remains limited to their own papers.

Annual leave and annual leave abroad share **one annual balance**. The approved dates determine the inclusive calendar-day duration. Issuance does not charge the balance again. Three-day exceptional defaults are guidance from the supplied templates, not automatic legal eligibility or a compulsory duration. No annual entitlement or medical diagnosis upload is introduced here.

## Notification, printing and physical signature

### Letterhead update — 19 October 2026

Until an administrator publishes shared heading text, newly prepared papers use an exact copy of the header from `assets/Entête Courriers Structures_Ar_Eng.docx`. Its header XML, relationships and embedded JPEG seal are copied byte-for-byte; do not substitute the separate PNG logo, rewrite wording, normalize XML or adjust the supplied spacing. The header retains its supplied Arabic/English wording, including `ET DES MINES`. During Word conversion, its effective source paragraph/character formatting and header distance are copied from the read-only source into the target header only. This preserves its appearance without inheriting the older paper's Normal style. The body, its fonts/styles, margins, footer and other mapped fields are preserved.

The outgoing serial **and issue/delivery-date blanks** are left empty for handwriting, even when the server has their actual values. Original fixed labels/year/authority-code wording remain as supplied. Internal references and actual issuance timestamps still exist in MySQL for ownership, workflow and audit. Existing issued PDFs are not regenerated or overwritten; submit and prepare a new request to obtain the new header. No original DOCX, logo, font or supplied PDF is edited.

`server/templates/ministry/letterhead.json` pins SHA-256 values for the source and three supplied fonts. The embedded logo checksum, letterhead version **2**, manifest hash and both handwritten-field policies accompany existing template metadata in protected issuance payloads and generation audits. A mismatch blocks generation. Before copying Word formatting, the helper independently verifies the source checksum and confirms that the input header exactly matches the source header. It temporarily registers the verified fonts, then unregisters them after its private Word instance exits. Source documents remain private. Separately, the website uses readable Noto Sans Arabic and Arial. Monotype Corsiva is neither declared nor publicly served by the website. These CSS settings do not restyle PDFs or printable career dossiers; the original Word letterhead retains its own fonts.

The shared-letterhead editor (migrations 030–031) accepts a full DOCX design up to 4 MiB: Word header or body-only letterhead. Fonts, logo, sizes, alignment and spacing are extracted with required dependencies and copied by Word into future document and leave PDFs, including custom templates. Uploaded body text and metadata are discarded; active/external content and tracked changes are rejected. Source assets and issued PDFs remain unchanged. Keep outgoing-number/date blanks empty in the uploaded design. Revision/hash provenance and issuance fingerprints fence stale queued/in-flight work. Download/review of the current source is restricted to administrators and audited. The filename confirmation is not a rendered preview: fonts must be available/embedded and the header must fit; a taller header can increase the top margin/pagination. Existing text revisions remain readable. See [admin upload instructions](admin-account-and-template-management.md).

Before shared text customization, all 12 usable models were compared with a Word-exported source at twice page resolution: their header crops were pixel-identical, including the original embedded seal. Tests also assert exact copied XML/relationships/image bytes and preserved number/date blanks for all usable models. The unfinished exceptional model remains blocked. The original fixed-header correction needed no migration; shared heading edits now require migration 030. The Node portal must be restarted after a generator or public-file allowlist change. The local portal was restarted to activate the correction and the new website font routes.

The ministry has **no electronic signature** for this process. RH preparation creates a private **paper ready** notification in the same transaction as the PDF, workflow and audit. Employees see notifications in the header after sign-in or when opening that panel; visible employee list pages refresh notices every minute without interrupting form entry. This is an in-app inbox, not email/SMS or a browser push service. Opening a notification marks it read through an authorized, audited transaction, then loads its owner's request.

New preparations use annotation-cleaned copies of the supplied files in `server/templates/ministry/`, with a checksum-pinned [field map](ministry-template-fields.json). At the user's request, red formatting notes, arrows and lines are removed; the Desktop originals are never edited. Other administrative wording, styles and blank fields remain as supplied. The French visa attestation fills **surname, then given name**, as confirmed. Names, grade and employment dates are prefilled from saved personnel/career data; approved leave dates, duration and balance come from the server. RH verifies missing source fields. Required blank values are not guessed: preparation is rejected until RH supplies them. The fixed source year **2018**, legacy ministry wording, and original gender alternatives are intentionally unchanged.

Arabic models resolve Arabic civil names and script-appropriate grade values; the French visa model resolves Latin civil names and a saved Latin grade value. Linguistic issuance fields are checked in the browser, on the server and before conversion; names/grades in the wrong script are rejected. References and dates can retain their prescribed numeric/alphanumeric format. The initial/current register currently stores one grade label, without a separate approved French translation column. When only an Arabic grade exists, RH supplies its correct Latin label for the visa paper; the system does not transliterate or invent an official rank translation. Prefills are loaded with request details and merged again during the authorized issuance transaction, so existing database fields need not be resent by the client. Explicit RH values are still validated and stored in the encrypted issuance payload.

The four three-day exceptional models retain their literal **03 days** wording. Preparation rejects an approved period that disagrees with that source wording. The maternity model retains both its 98-day recital and 150-day grant; its period must agree with the printed grant, and RH must acknowledge the unresolved source conflict. The unfinished generic model cannot be issued until an approved replacement is provided. These are consistency checks against the source, not ministry entitlement rules.

The employee downloads and prints the unsigned paper, then presents it to RH for a **handwritten signature and DRH stamp**. The PDF is generated from the annotation-cleaned DOCX template: mapped request and RH values fill their identified blanks, while unmapped blanks and administrative wording remain as supplied. The generator adds no demo banner, warning, instruction, or new signature/stamp box to the paper. These instructions and the provisional maternity/generic-template warnings appear in the interface only. Downloads are audited; the system cannot prove that someone actually printed a downloaded file.

After verifying the physically signed/stamped printout, RH can use **Confirm signature and stamp**. This requires an explicit confirmation and records the declaring RH account, timestamp, document link, `MANUAL_SIGNED` workflow event and audit in one transaction. Employees cannot declare completion, duplicate confirmations are rejected, and the prepared PDF and checksum remain unchanged. The timestamp is RH's recorded declaration, not electronic signature evidence or a scanned signed original. There is no deletion of this history.

Notifications contain only subject IDs, event type and dates; names, request reasons and medical fields are not copied into notification text or browser storage. Only the authenticated employee can read their own inbox or mark its notices read. Traceability records preparation, notification creation/read, download and RH's physical-signing declaration separately.

## Security and traceability

Authorization, role permissions and employee ownership are enforced by the server. Mutations require the existing session CSRF token and same-origin checks. Every submission, decision and issuance commits its workflow/audit event in the same MySQL transaction. Downloads commit a read audit before delivery and use `Cache-Control: no-store`.

New supplementary request data, ministry leave-request reasons, RH issuance data and generated ministry PDF bytes use the existing authenticated personnel encryption service. Encryption contexts bind data to its employee and request/document identifier. Issued file length and SHA-256 are checked before delivery. The configured key is required to read encrypted data; losing it makes those data unrecoverable. Legacy plaintext files and custom legacy leave reasons are still readable and are not automatically rewritten by these migrations.

RH-only issuance data is excluded from employee JSON responses. Free-text leave reasons are not copied into issued papers. Supporting medical diagnoses/attachments are not collected. Source Word files stay outside public assets; the static server does not expose server code, database files or internal documentation.

## Pending ministry decisions

Generated PDFs use the supplied DOCX source and remain **unsigned**. No electronic signature is used: the employee prints the paper and obtains the handwritten signature and DRH stamp in person. Do not add a demonstration watermark, interface warning, or printing/signature instructions to the source document. The supplied Word package's static XML and layout content must be preserved while mapped values are filled. Missing required mapped fields block preparation until RH supplies them; unmapped source blanks are preserved rather than invented.

Each new artifact records the original source DOCX SHA-256, cleaned runtime DOCX SHA-256 (`renderedTemplateSha256`), template key/version **3**, field-map SHA-256, renderer and generated PDF SHA-256 in the protected issuance payload and generation audit. After approved annotation removal, filling changes only mapped text; other package members and XML styles/layout are verified by tests. Historical issued files are never silently replaced; create a new request to prepare a cleaned-template paper instead of an earlier artifact.

The current local converter requires **Windows and installed Microsoft Word**. Node calls a fixed helper with paths only; Word macros and link updates are disabled, the document opens read-only without recent-file registration, and the private job directory is cleaned afterward. Conversion runs one job at a time with a timeout and fails closed. Database credentials and the encryption key are excluded from the helper environment. Personnel data are never sent to an online conversion service.

### Local conversion performance

On 13 October 2026, profiling one cleaned work-certificate model measured roughly 6 seconds per conversion, including a 3-second Word shutdown wait after successful PDF export. The helper now skips C# bridge compilation for ACL preparation/cleanup, explicitly releases its Documents/Options COM objects, and allows 500 milliseconds for its private Word instance to exit after closing the read-only document and restoring settings. Its existing PID, start-time and executable checks still restrict any fallback termination to the owned instance; the three-second delay is not needed for the already completed synchronous export. Cleanup waits for that terminated process before removing private job files. The converter also releases its busy state before resolving/rejecting a finished job, avoiding false queue-busy failures on immediate retry.

Three sequential local benchmark runs measured 3.44, 3.42 and 3.62 seconds afterward, roughly 40% faster than the baseline. Word startup, pagination/export, fonts and machine load still affect latency; these figures are not a service-level guarantee. Each job retains a separate Word instance and private directory. No filled document/PDF cache is introduced, and server authorization, encryption and issuance/audit transactions remain unchanged.

**Deployment limitation:** Microsoft does not support unattended Office automation as a production server architecture. Before governmental deployment, select and validate a supported, locally hosted conversion service and its font/layout fidelity. See [Microsoft's unattended automation guidance](https://learn.microsoft.com/en-us/office/client-developer/integration/considerations-unattended-automation-office-microsoft-365-for-unattended-rpa).

- The maternity source contains **98 days in one paragraph and 150 days in another**. A review warning is shown to RH in the interface only and is not inserted into the paper. RH must confirm the applicable approved duration and dates; DRH should provide the corrected model and applicable entitlement rules.
- The generic exceptional leave source contains unfinished placeholder text. Its review warning appears in the interface only, not in the paper. RH must confirm authorized wording before issuance; a completed, approved model is still needed.
- Medical models contain salary-related wording. Salary entitlement is not inferred from that wording; DRH must approve the legal rules separately.
- Hierarchical approval, official outgoing numbering, physical signing authority, evidence requirements, retention and approval of the supplied output layouts must be confirmed before operational use. Electronic signing is not part of the agreed process. A recorded RH confirmation is a declaration that the physical signature/stamp was verified; it is not an electronic signature or a scanned signed original.

## Verification

`npm.cmd run test:ministry` checks catalog mapping, reusable field rendering, employee/RH flows, encrypted storage, cross-employee denial, shared balances, audit rollback and restart persistence. Set `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER` and `TEST_DB_PASSWORD` to an isolated disposable MySQL instance for integration cases; without these variables, database cases are explicitly skipped. Tests never load `.env` or connect through `DB_NAME`.

On 13 October 2026, installed Microsoft Word successfully converted all 13 original models. Filled French visa and Arabic annual-leave samples were independently rendered and visually compared with Word-exported original baselines using synthetic identities. Arabic glyphs, source fonts, static wording, annotations and page dimensions were preserved; the samples retained their original page counts (one and two pages respectively). Tests also verify unchanged package members and XML formatting outside mapped text.

The initial baseline comparison above preceded the user's request to remove red annotations. Version 3 removes those annotations from runtime copies and retains their original-source checksum separately. All 13 cleaned templates were then converted with installed Microsoft Word, and filled French visa / Arabic annual-leave samples were visually checked: red annotations are absent and the administrative text, names, dates and grades remain readable. Original Desktop file checksums were independently verified as unchanged. Inserted values can still reflow lines; this is not a pixel-identical blank-page layout. Legacy ministry wording and the fixed 2018 remain unchanged. DRH must approve final models and sufficient space for filled values. Repeat visual approval after any source-template or converter change.

All test groups passed against an isolated disposable MySQL instance: 156 backend tests, 49 ministry/converter/account tests, 219 UI tests and seven interaction smoke flows. The optional installed-Word test is skipped unless `WORD_PDF_INTEGRATION=1`; real conversion of all 13 cleaned models was checked separately. Database workflow tests use an explicit synthetic converter fixture and cover encrypted server-side prefills without client resubmission, cross-employee denial and restart persistence. Local account creation was also verified by a real HTTP login: employee-only role, exact employee link and the three existing saved sections retained. See [development account usage](development-account.md); credentials are not committed to the repository.
