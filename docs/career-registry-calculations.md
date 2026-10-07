# Career registry and workbook calculations

## Authorized scope

1. Career Management only toggles its sidebar submenu. Each of its three destinations opens its own workbook-shaped register; New opens that section’s worksheet preview. Closing returns to the same register.
2. Add name, internal-code and employment-status filters to the existing authorized, audited, paginated directory.
3. Split initial recruitment into three steps and current administrative status into five steps, using the same form engine as civil status.
4. Extract nonpersonal workbook reference tables and implement its data formulas without executing macros or importing sample personnel.
5. Make calculated fields read-only, recompute them from allowed inputs, and test navigation, calculations, access controls and responsive layouts.

## Boundaries

- The normal portal persists the three linked workbook forms with encrypted revisions; only presentation/inspection stay unsaved. Existing career-event transactions continue to work.
- Imported internal codes and matricules retain their existing values. New employees receive the same automatically generated 12-digit value in both fields, following the latest user clarification. Migration 008 provides the locked counter and encrypted records.
- The user confirmed on 2026-10-06 that new code assignment must wait for confirmed coding rules and a new database sequence. No browser-side `MAX + 1` assignment is authoritative.
- Workbook lookup defects must be reported and displayed as unresolved calculations, rather than silently replaced by invented rules.
- Presentation mode uses synthetic registry entries, remains local, and never reads the personnel database.
- Inspection mode is explicitly labeled, permits direct incomplete step navigation in all three previews, and never saves a record. Next and Review enforce field validation even in this mode. Turning it off restarts required validation at the first step. Navigation, closure and role changes erase previews and field error maps.
- On 2026-10-07 the user confirmed the code format: six-digit counter, last two birth-year digits, and the four NIN digits at positions 11–14 (one-based, counted left to right). These four digits are copied directly, preserving any existing zeroes. Presentation uses a fictional counter only. Normal mode allocates the counter in an audited database transaction. Existing imported matricules are preserved. See [career-record-persistence.md](career-record-persistence.md).
- Lists use the authorized personnel directory; the source workbook’s private rows are not bundled or imported. Worksheet fields absent from that directory remain unfilled, rather than being fabricated.

## Verification

Run the UI suite, calculation tests, mocked personnel API/SQL tests and import tests. Check the complete wizard flows in Chrome in French, English and Arabic, including mobile and RTL. Database migrations require a separate configured test database before claiming MySQL integration verification.
