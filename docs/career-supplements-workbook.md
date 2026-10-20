# Career supplements workbook inventory

Source: `../cours excel.xlsm` (SHA-256 `971785f0973f534c4f3fb9b4dcd79f96f54e3e344d1aa974eb5de6b16d094be6`). The workbook was inspected as a read-only ZIP/XML package. VBA was not executed. This inventory records worksheet headings and workbook reference data; it does not include employee body rows.

The four numbered sheets below are employee records attached to the existing civil employee. The termination reason list is reference-only and has no employee record of its own.

| Kind | Worksheet | Table/range | Classification |
| --- | --- | --- | --- |
| `qualification` | `المؤهلات العلمية` (15) | `Tableau25`, `A10:E11` | Employee record |
| `training` | `التكوين والرسكلة` (16) | `Tableau2512`, `A10:G11` | Employee record |
| `special-case` | `الحالات_الخاصة` (17) | `Tableau251217`, `A10:K11` | Employee record |
| `termination` | `إنهاء علاقة العمل` (19) | `Tableau25121742`, `A10:G11` | Employee record |
| `termination-reasons` | Named range `إنهاء_علاقة_العمل` on `liste_déroulante` (3), `AZ2:AZ8` | — | Reference-only list used by `termination.reason` |

## Employee record columns

| Kind | Column headings in worksheet order |
| --- | --- |
| `termination` | السبب; رقم القرار أو المقرر; تاريخ القرار أو المقرر; رقم تأشيرة المراقب المالي; تاريخ تأشيرة المراقب المالي; إبتداء من; الملاحظات |
| `special-case` | الموضوع; من; إلى; المدة; السبب; رقم القرار أو المقرر; تاريخ القرار أو المقرر; رقم تأشيرة المراقب المالي; تاريخ تأشيرة المراقب المالي; تاريخ إنتهاء  الوضعية الخاصة; الملاحظات |
| `training` | الموضوع; من; إلى; المدة; الطبيعة; المؤسسة المشرفة على التكوين; الدولة |
| `qualification` | المستوى الدراسي; الشهادة; الشعبة; تاريخ الحصول على الشهادة; المؤسسة - الدولة |

The record sheet controls show an internal employee code, name, and surname above the table. These are identity display fields, not supplement data. Persist these records against the existing employee link; do not copy those identity fields into a supplement record.

## Workbook formulas and validation

There are no formulas in the employee record table bodies. The only formulas on the four sheets are the identity-presence markers in rows 2, 4, and 6: `IF(Bx="","","p")` (in column C on sheet 15 and column D on sheets 16, 17, and 19). There is no workbook duration formula.

Every listed Excel validation allows blank input. The actual ranges and source names are:

| Worksheet/range | Workbook named source | Source range | Nonblank values | Notes |
| --- | --- | --- | ---: | --- |
| `المؤهلات العلمية` A11 | `المستوى_الدراسي` | `liste_déroulante!AM2:AM32` | 30 | Matches the level heading |
| `المؤهلات العلمية` B11 | `الشهادات` | `liste_déroulante!AN2:AN32` | 30 | Matches the certificate heading |
| `التكوين والرسكلة` A11 | `طبيعة_الدوات_التكوينية` | `liste_déroulante!AO2:AO6` | 4 | The workbook attaches this list to the `الموضوع` column; the `الطبيعة` column has no validation |
| `التكوين والرسكلة` B11:C11 | `الشهادات` | `liste_déroulante!AN2:AN32` | 30 | Workbook validation is attached to the `من` / `إلى` date columns; it is recorded as a source anomaly and is not presented as date input options |
| `الحالات_الخاصة` A11 | `الحالات_الخاصة` | `liste_déroulante!AL3:AL8` | 5 | Matches the topic heading; last cell in range is blank |
| `الحالات_الخاصة` B11:C11 | `الشهادات` | `liste_déroulante!AN2:AN32` | 30 | Workbook validation is attached to the `من` / `إلى` date columns; it is recorded as a source anomaly and is not presented as date input options |
| `إنهاء علاقة العمل` A11 | `إنهاء_علاقة_العمل` | `liste_déroulante!AZ2:AZ8` | 7 | Termination reason selector |

The range tails at `AL8`, `AO6`, `AM32`, and `AN32` are blank in the source. The application preserves the nonblank options. The workbook also defines `أسباب_إنهاء_المهام` at `AX2:AX8` for the existing senior-function termination reason selector; it is a separate reference and is not substituted for employment termination reasons.

The termination worksheet tab is `إنهاء علاقة العمل`, while its title cell A1 still says `الحالات الخاصة`. The sheet title mismatch is retained in workbook metadata for traceability; the UI label follows the worksheet tab.

## Termination reason reference values

The seven nonblank values from `إنهاء_علاقة_العمل` are:

| Source value (Arabic) | French label | English label |
| --- | --- | --- |
| الوفاة | Décès | Death |
| النقل | Mutation | Transfer |
| التقاعد | Retraite | Retirement |
| التسريح | Licenciement | Dismissal |
| العزل | Révocation | Revocation |
| فسخ عقد | Résiliation du contrat | Contract termination |
| الاستقالة | Démission | Resignation |

The other validated reference data is extracted in `src/shared/career-supplements.js`: five special-case topics, four training natures, 30 education levels, and 30 certificates. Source strings are retained in `sourceValue`; matching trims outer whitespace and normalizes Unicode consistently with existing career workbook options.

## Validation boundaries

The Excel dropdowns allow blanks, so the workbook itself does not declare required fields. The application requires the minimum fields needed to identify each record: termination reason and effective date; special-case topic and start date; training topic and both dates; qualification level, certificate, and obtained date. Decision and financial-visa fields, notes, and the special-case end date remain optional.

As application safeguards, date fields must be valid calendar dates no later than today and cannot precede the employee's saved birth date. Training and special-case end dates cannot precede their start dates when both are present. These checks are not workbook formulas or calculated values. Duration stays an editable source field; no automatic duration is derived. Text fields retain the shared career-history length and unsafe-character checks. Each dropdown option has French and English labels while its exact Arabic source value remains unchanged. Reference-only `termination-reasons` cannot be saved as an employee supplement record.

## Verification and activation

On 20 October 2026, the complete suite passed 590 tests with no failures or skips, plus six smoke commands, against a separate disposable MySQL server. Optional real-browser career-history/supplement/pagination flows and Word/PDF integration were enabled. Supplement checks include all four create/view/correct flows, separate business and correction reasons, persistence across a server restart, concurrent-edit conflicts, employee/kind binding, CSRF/role denial, encrypted revisions, audit-outage rollback and deletion/retention protections. Both sidebar menus also passed the separate scrolling test in Arabic, French and English.

To activate on the local personnel database, stop the portal, run `npm.cmd run db:migrate` with the project's authorized migration identity, then restart with `npm.cmd start`. Migration 026 creates the additional tables and retention triggers, and initializes the workbook option snapshot. Keep trigger-creation privileges separate from the runtime account; when using table-specific runtime grants, have the DBA apply the reviewed grants for the four new tables. Tests did not migrate or modify the running personnel database.
