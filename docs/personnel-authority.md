# Personnel sources and reconciliation boundary

This describes the implemented readers/writers, not a newly invented ministry policy.

| Information | Stored source and current behavior |
| --- | --- |
| Account ownership | users.employee_id and database uniqueness constraints; never a name, browser employee ID or free-text matching |
| Workbook civil identity | Encrypted civil career record and revisions, linked to the same employees primary key as all other career sections |
| Initial recruitment | Encrypted initial snapshot, retaining its civil/reference versions and controlled corrections |
| Current workbook status | Encrypted current snapshot with controlled corrections; historical rank/position/function entries do not silently overwrite it |
| Career history | Dated employee-linked entries and encrypted revisions; retrospective history is separate from the current snapshot |
| Legacy personnel directory and employee profile | employees, directions, grades, positions and career_events; legacy decisions update this projection transactionally |
| Ministry-paper prefill | Saved civil identity in the paper's language; current/initial administrative values take precedence for available rank/recruitment fields, with checked legacy fallbacks. Issuance revalidates source versions |
| Payroll | Existing payroll tables; no automatic recalculation from a workbook edit |

These representations can express different dates, names/languages or reference systems. A workbook label cannot safely be converted into an official grades/positions ID by guessing. Ministry SSO identity/account association, approved reference translations and which workflow activates the official current state remain decisions for DRH.

Before synchronizing, agree on the source and effective date for each field, prepare a read-only discrepancy report, and approve explicit reconciliation. Preserve historical snapshots and require authorization, expected versions, reasons and transactional audits for any correction. Never repair drift by copying every form value into plaintext employees columns or changing historical records automatically.
