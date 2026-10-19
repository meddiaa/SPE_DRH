# Career registry and workbook calculations

## Authorized scope

1. Career Management only toggles its sidebar submenu. Each of its three destinations opens its own workbook-shaped register; New opens that section’s worksheet preview. Closing returns to the same register.
2. Add name, internal-code and employment-status filters to the existing authorized, audited, paginated directory.
3. Split initial recruitment into three steps and current administrative status into five steps, using the same form engine as civil status.
4. Extract nonpersonal workbook reference tables and implement its data formulas without executing macros or importing sample personnel.
5. Make calculated fields read-only, recompute them from allowed inputs, and test navigation, calculations, access controls and responsive layouts.

## Boundaries

- The normal portal persists the three linked workbook forms with encrypted revisions; only presentation stays unsaved. Existing career-event transactions continue to work.
- Imported internal codes and matricules retain their existing values. New employees receive the same automatically generated 12-digit value in both fields, following the latest user clarification. Migration 008 provides the locked counter and encrypted records.
- The user confirmed on 2026-10-06 that new code assignment must wait for confirmed coding rules and a new database sequence. No browser-side `MAX + 1` assignment is authoritative.
- Workbook lookup defects must be reported and displayed as unresolved calculations, rather than silently replaced by invented rules.
- Presentation mode uses synthetic registry entries, remains local, and never reads the personnel database.
- All three forms use validated step navigation. Editing from review or discarding unsaved changes requires confirmation. Session changes erase drafts and field error maps.
- On 2026-10-07 the user confirmed the code format: six-digit counter, last two birth-year digits, and the four NIN digits at positions 11–14 (one-based, counted left to right). These four digits are copied directly, preserving any existing zeroes. Presentation uses a fictional counter only. Normal mode allocates the counter in an audited database transaction. Existing imported matricules are preserved. See [career-record-persistence.md](career-record-persistence.md).
- Lists use the authorized personnel directory; the source workbook’s private rows are not bundled or imported. Worksheet fields absent from that directory remain unfilled, rather than being fabricated.

## Senior-function classification update — 19 October 2026

In both initial and current administrative status, **Intitulé de la fonction
supérieure / Senior function title / تسمية الوظيفة العليا** is required free
text (maximum 180 characters). RH explicitly selects the category from the
record's pinned database seniority scale, then selects seniority. The index
is read-only and recalculated from that category/column on both client and
server. A function's title never chooses or changes its category. Missing or
unknown categories/seniority block saving rather than producing a guessed index.

The documented spelling aliases `هـ/1`, `هـ/2` and `ج2` remain supported;
dropdowns use normalized keys. This replaces the workbook's title-to-category
formula in the application; the extracted source formulas remain unchanged.
The same free-title/selected-category rule applies to senior-function history,
whose original 15 columns do not include a seniority/index calculation.

No migration is required: the existing encrypted payloads already contain these
fields. Saved titles/categories and new server-computed indices continue through
the existing transactional revisions and audit workflow; historical data is
not silently recalculated. Reference administration and scale approval remain
unchanged.

## Verification commands

Run the UI suite, calculation tests, mocked personnel API/SQL tests and import tests. Check the complete wizard flows in Chrome in French, English and Arabic, including mobile and RTL. Database migrations require a separate configured test database before claiming MySQL integration verification.

Verified for the 19 October classification update: 238 UI tests and six smoke
scripts passed, plus 47 targeted validation/persistence/export tests against a
separate disposable MySQL instance. Real Chrome checks passed for both
administrative wizards and all three persisted history forms, including
category changes, index updates, corrections, confirmation, translations and
reopening. MySQL tests verified title/category/index persistence across restart,
authorization, encrypted revisions and audit rollback. The normal local portal
was restarted after testing; no migration or personnel-data rewrite was needed.
