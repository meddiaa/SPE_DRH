# Career workbook formula reference

The workbook formulas and reference data are mirrored in
`src/features/hr/career-workbook-data.js`. Only the reference tables below were
copied. Employee table rows, cached formula results, and macros were not read
into the application.

**Rule update, 19 October 2026:** senior-function titles are now free text.
RH selects a category from the saved seniority scale; category plus seniority
determines the index in both administrative forms. The title-to-category source
formula is retained in the extraction inventory for provenance and is no longer
executed by the application. This change also makes the existing history title
free text and its category a dropdown; history keeps the workbook's 15 fields.

## Calculated fields

| Page field | Workbook cell | Formula behavior | Application status |
| --- | --- | --- | --- |
| Civil `internalCode` | Civil status `B24` | Source formula: `YEAR(B10)` concatenated with `MAX(bas_don_eta_siv[N])+1`. This formula remains in the source inventory, but new-code previews use the confirmed 12-digit rule: six-digit next counter, last two birth-year digits, four birth-act digits taken directly from NIN positions 11 through 14 (one-based, left to right). | **Confirmed-format preview.** Requires a caller-supplied sequence maximum, valid date, and numeric NIN. It does not allocate or save an official code; missing inputs or an exhausted six-digit counter return `INTERNAL_CODE_PENDING`. |
| Civil `birthActNumber` | Derived from NIN; no workbook formula | The four NIN digits at one-based positions 11 through 14, counted left to right. No digit is inserted or dropped. | **Confirmed-format preview.** Exposed beside `internalCode`; only an NIN of exactly 18 ASCII digits yields a derived value. Leading zeroes are preserved. No extraction explanation is shown beneath the field. |
| Current `internalCode` | Current situation `B2` | Inherits civil status `B24`. | **Copied/inherited.** Uses verified context or an existing civil-status preview; a draft-supplied code is ignored. |
| Current `gradeCategory` | Current situation `B20` | Exact `XLOOKUP` of grade in `liste_déroulante!AB:AB`; its default result is `1`. | **Copied.** Exact normalized match against the exported grade map. |
| Current `gradeIndex` | Current situation `B24` | Approximate `LOOKUP` for the category minimum, then exact `MATCH` for category and step header followed by `INDEX`. Supported numeric category values are represented in ascending order in `Tableau2`. | **Copied.** Uses the exported reference table and exact category/step headers. |
| Current `indexAllowance` | Current situation `F32` | Exact `XLOOKUP` of level in `Tableau13`; its default result is `1`. | **Copied.** Exact level match against the exported allowance table. |
| Current `seniorFunctionCategory` | Current situation `B43` | Approximate `LOOKUP` against `liste_déroulante!AD2:AD63`. The source order is unsorted. | **Replaced by confirmed user input.** Required category dropdown from the pinned seniority index scale; no title matching. Original formula retained in the inventory. |
| Current `seniorFunctionIndex` | Current situation `F45` | Exact row and header `MATCH` into `Tableau7`. | **Implemented with source spelling reconciliation.** Uses the selected category and exact seniority header; the server ignores a submitted index. |
| Initial `internalCode` | Initial situation `B2` | Inherits civil status `B24`. | **Copied/inherited.** Uses verified context or the existing civil-status preview; a draft-supplied code is ignored. |
| Initial `category` | Initial situation `B22` | The same unsorted approximate lookup noted above. | **Replaced by confirmed user input.** Shares the category dropdown with the current-situation form. |
| Initial `seniorFunctionIndex` | Initial situation `F24` | Exact row and header `MATCH` into `Tableau7`. | **Implemented with source spelling reconciliation.** Shares the seniority index lookup with the current-situation form. |

The exact source formulas for these fields and every formula cell on sheets 5,
7, and 9 are exported as `careerFormulaMetadata` and
`careerWorkbookFormulaInventory`. The inventory excludes cached formula values. A read-only comparison against the source package matched all 28, 48, and 27 formulas on those sheets by cell and formula text.

The read-only package audit found
10 sheets and 195 formula cells in total; the civil, current, and initial
sheets contain 28, 48, and 27 formula cells. No workbook external references,
external-link parts, data connections, or external workbook formula references
were present. Defined names point to internal sheets/tables and dropdown ranges.
The package contains VBA, which was not executed or inspected. Table definitions
were checked for names, ranges, and headers only; employee-table body cells were
not read.

## Category/index debugging (2026-10-07)

This section records the earlier title-matching implementation and extraction
audit. Its title-to-category behavior was superseded on 19 October 2026 as
described above; the source spelling aliases still apply to category/index lookup.

The source extraction was rechecked directly against the workbook ZIP/XML:
all 103 form formulas and all six reference exports (including the seniority
headers) match the workbook. There is no external workbook link in this file.
The blank senior-function category/index was caused by the application's
`SOURCE_LOOKUP_UNSORTED` guard, followed by inconsistent category keys in the
source tables, rather than a missing extracted formula.

The correction uses the category on the **exact matching function row**, without
sorting the workbook or attempting approximate name matching. All 62 normalized
function names are unique. Microsoft's [LOOKUP documentation](https://support.microsoft.com/en-au/excel/functions/lookup-function)
requires the lookup vector to be sorted; that requirement is not satisfied by
the source AD vector.

For the subsequent index lookup, the two verified spelling differences are:

- AD/AE uses `هـ/1` and `هـ/2`, while Tableau7 uses `ه/1` and `ه/2`.
  Removing the decorative Arabic tatweel reconciles them.
- AD/AE uses `ج/2`, while Tableau7 uses `ج2`. This specific missing-slash alias
  is reconciled for lookup only; other undocumented category spellings are rejected.

Source arrays and displayed function categories retain the workbook text.
Unknown function names or seniority headers produce `REFERENCE_NOT_FOUND`,
without a guessed index. Missing inputs clear computed outputs. Draft-supplied
categories and indices are ignored and recomputed from the selected function.

Examples checked against Tableau7: `هـ/1` at zero years → **5021**; at two years
→ **5272**; `ج/2` at two years → **4694**. Tests cover all 62 functions × 13
seniority headers in both administrative forms, readonly input tampering, and
clearing stale results after changing the selection. These forms remain
pure calculation previews; the normal authenticated portal now persists administrative records through migration 008 and the protected HR API.

## Completion and validation helpers

The civil, current, and initial forms also contain helper formulas that return
`"p"` when a nearby input is filled and an empty string when it is blank.
Column `C` helpers check the left input in their row; column `G` helpers check
the right input. The workbook then counts those markers to populate section
checks, and counts the string `"vrai"` in
the section checks to set the final completion cell. These cells are workbook
validation indicators, not calculated field values. The count formulas test
for a localized string even though the section formulas yield booleans, so the
aggregate may not match the apparent intent. Application validation should
use required field definitions instead of treating these markers as field
values.

## Reference table locations

- `Tableau2`: grade category, minimum index, and steps at
  `liste_déroulante!A1:P25`.
- `Tableau7`: seniority index by category and the exact headers exported as
  `seniorityHeaders` at `liste_déroulante!A54:N67`.
- `Tableau13`: senior position level allowances at
  `liste_déroulante!R1:S14`.
- Grade to category dropdown map: `liste_déroulante!AB1:AC92`.
- Senior function to category map: `liste_déroulante!AD1:AE63`.
