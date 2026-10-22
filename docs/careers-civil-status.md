# Careers: linked civil and administrative forms

## Scope

The Career Management parent only expands/collapses three translated sidebar sections. Each section opens its own workbook-shaped register, followed by a New button to open its form. Civil status has five steps (identity, birth, parents, family, contact) followed by review. Initial recruitment has three steps and current administrative status has five. Existing audited employee dossiers and career decisions remain accessible from register rows.

Normal authenticated RH users can now save and modify all three sections in MySQL, linked by employee ID. Matricules are generated automatically. Encrypted payloads, version checks and audited revisions are described in [career-record-persistence.md](career-record-persistence.md). Presentation remains unsaved.

## Consulting a person from Employees

Opening an Employees directory row now reads the same employee's encrypted civil, initial-recruitment and current snapshots. The relationship already exists through `employee_id`; the missing connection was the directory detail projection, which previously queried only legacy `employees` columns. The fixed detail view displays the three sections read only, using shared form definitions and pinned reference labels. Saved civil/contact values, recruitment date and current grade/position populate the overview; employees without a saved section retain legacy fallback values and an explicit missing-section message.

The server revalidates HR authority and reads all sections inside the transaction that commits the dossier-read audit. It decrypts with employee/section/version context, excludes payloads from audits and blocks delivery when protection, decryption or the required audit fails. Directory lists remain limited; no plaintext synchronization, new tables, migration or name-based matching is needed. Returning preserves the search/page and removes the protected detail from view and working state.

The Employees dossier also consults the saved grade, senior-position and senior-function histories for that same employee. These show dated, expandable records using the existing history field definitions and read-only field renderer. Each kind starts with up to 50 entries plus an explicit total; previous/next controls read subsequent audited pages. All civil/administrative/history sections in Employees have no Add, Edit, Save or Delete actions, including for RH users who can manage records in the dedicated modules. Legacy career decisions are shown separately only when present.

## Workbook mapping

Source: sheet `الحالة المدنية`. Only cell labels, validation choices, and the internal-code formula were read; macros were not executed. Workbook samples are not included in the application.

| Group | Editable fields | Source cells |
| --- | --- | --- |
| Identity | Arabic first and family names; Latin family and first names; NIN | B2, B4, B6, B8, B22 |
| Birth | Date, wilaya, daïra, commune, locality, estimated date flag | B10, F2, F4, F6, F8, F10 |
| Parents | Father's Arabic and Latin first names; mother's Arabic and Latin first and family names | B12, F12, B14, F14, B16, F16 |
| Family | Gender, marital status, number of children | B18, B20, F20 |
| Contact | Social security number, address, phone | F22, F24, F26 |
| Derived field | Birth-act number (read-only, four NIN digits at positions 11–14, counted left to right) | Confirmed user-specified rule; no source formula |
| Deferred generated field | Internal code (read-only, six counter digits + two birth-year digits + four birth-act digits) | B24 source formula retained for reference; new user rule supersedes its preview |

All editable inputs are required except number of children when marital status is single: the form disables it and records zero. Gender, marital status and yes/no choices preserve source values while displaying translated labels. Birth wilaya, daïra and commune now use linked dropdowns from the maintained 2026 reference, replacing workbook/free-text birth-location choices. See [geography sources and maintenance](../database/reference/geography/README.md). Parent changes clear their descendants; both browser and server validate membership. Existing saved records remain unchanged until an audited correction.

Administrative-status metadata records the source sheet and cell for each input. Dropdown values normalize spacing and Arabic tatweel for validation; `sourceValue` retains the original workbook text. French and English job-title labels display the Arabic source title alongside the translation. Terminology was checked against Algerian Journal officiel grade and nomenclature lists: [2025 issue 7](https://www.joradp.dz/FTP/jo-francais/2025/F2025007.pdf) and [2024 issue 30](https://www.joradp.dz/FTP/jo-francais/2024/F2024030.pdf). Workbook category and index formulas now use copied reference tables; these do not determine legal eligibility. See [career-workbook-formulas.md](career-workbook-formulas.md) for exact formulas and source defects.

## Code organization

- `src/features/hr/civil-status-fields.js`: reusable field metadata, translated labels and choices, source mapping and groups.
- `src/features/hr/civil-status-views.js`: one active section per step, progress indicator and escaped review, with RH permission checks.
- `src/features/hr/civil-status-controller.js`: configures the five-step workflow.
- `src/features/hr/career-form-controller.js`: shared allowlisted step validation, draft merging, Back/Next, review/edit state, and cleanup for all three forms.
- `src/features/hr/career-field-validation.js`: pure field validation; civil-status metadata selects script and identifier checks. Errors store field names and generic message keys, never copies of personal values.
- `src/features/hr/career-form-components.js`: shared field, review and progress rendering; progress reuses the same component as employee requests.
- `src/features/hr/administrative-status-fields.js`, `administrative-status-views.js`, `administrative-status-controller.js`: workbook metadata and three-step/five-step previews for initial recruitment (21 fields) and current administrative status (39 fields). Formula fields are read-only; other fields are required. New identifier assignment is performed by the server transaction.
- `src/features/hr/career-workbook-data.js`, `career-workbook-logic.js`: employee-free reference tables, complete formula inventory and pure tested calculations.
- `src/features/hr/career-calculations.js`: shared calculation integration and targeted readonly-control updates without redrawing the active form.
- `src/features/hr/career-registry-filters.js`: reusable guarded filter state; actual searches remain authorized, parameterized and audited on the server.
- `src/features/hr/career-register-fields.js`, `career-register-views.js`: exact workbook table columns with translated labels, a shared filtered/paginated register, and separate directory name/matricule columns. Missing worksheet data remains blank. Private workbook rows are not bundled.
- `src/features/hr/career-section-controller.js`: shared register/form transitions and draft cleanup for the normal portal and isolated presentation.
- `src/ui/navigation.js`: shared sidebar definition and expanded submenu.

Drafts are kept only in JavaScript memory. They are cleared on page exit, session cleanup, presentation role switch and page hide. No browser storage, URL parameters or client logs receive civil-status values. In the normal authenticated portal, explicit reads/saves use the protected HR API; presentation never sends these drafts to an API. This reduces retention; it is not a guarantee against a compromised browser or device.

## Civil-status field controls

The user-specified controls apply to all Arabic/Latin employee and parent name
fields. Arabic fields require Arabic-script letters; Latin fields require
Latin-script letters. Diacritics, spaces, hyphens and apostrophes are permitted
for names. Mixed scripts, digits, markup and directional control characters
are rejected. Unicode NFC is used for validation only; draft spelling is preserved.

NIN is exactly 18 ASCII digits. Social security number is exactly 14 ASCII digits
and starts with the last two birth-year digits (1975 → `75`, 2004 → `04`). Phone
is exactly 10 ASCII digits, starting with `05`, `06` or `07`. These values
remain strings. Whitespace is rejected rather than silently stripped from identifiers or phone numbers.
An overlong value retains an invalid extra character in the bounded draft so
retrying cannot accept a truncated number. No birth-act extraction explanation
is displayed beneath that field or in review.

Next validates the current step against the full draft. Review validates every
editable field and opens the first invalid step. Each offending field receives
an accessible, translated generic message; the user is not shown the exact
failed rule. Correcting a field clears its message without redrawing or losing
focus. Next and Review always enforce validation. Closing or changing session clears the error map with the draft.

Verification: `npm.cmd run test:ui` includes the field controls regression suite;
`node tests/ui/civil-status.browser.mjs` checks actual Next/review blocking and
generic feedback in French, English and Arabic with fictional data. The new
validation module is explicitly allowlisted for public loading; server files
and private files remain inaccessible through the static handler.

## Persistence and remaining ministry decisions

Migration 008 and the protected API implement identifier allocation, linked records, encrypted revisions, RH authorization and field controls. See [career-record-persistence.md](career-record-persistence.md) for setup and verified boundaries. Ministry confirmation is still needed for permitted unknown/non-applicable values, births abroad, address reference data and production identity integration.

## Register structure and initial language

All three registers use their workbook columns in their original order in both normal and presentation modes: 24 civil-status, 23 initial-recruitment and 41 current-status columns, followed by the Open action. The saved employee counter populates N; ID2 is represented by the application record ID. Administrative Arabic names and the Latin surname are read from the linked civil record, avoiding stale or unrelated identities. The authenticated list returns only these register fields and minimal employee context, remains paginated and audited, and shows complete NIN/NSS strings only in the authorized civil-status register. Administrative lists exclude those identifiers, and audit logs never contain their values. Address, phone and other non-register fields stay in the explicit dossier view.

Desktop registers have a horizontally scrollable, keyboard-focusable table, sticky headings and a persistent pale green Open button. Only the button is visible in the action cell; its accessible label identifies the employee. Columns fit their contents and NIN/NSS remain on one line. Mobile registers use labeled cards in the same field order, with identifier labels above their values. Filters, New and paging remain above/below the same reusable list. The initial language is Arabic/RTL; language choices are Arabic, French, English. An explicit selection is retained during navigation and presentation role switches.
