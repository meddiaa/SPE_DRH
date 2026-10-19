# Career history workbook inventory

Audited on 2026-10-19 from `../cours excel.xlsm`, using Python's ZIP reader and
XML parser only. The workbook was not opened in Excel. No macros, VBA, embedded
code, drawings, or printer binaries were executed or inspected. Workbook text
was treated as source data. No employee records are included in this inventory.

Source SHA-256:
`971785f0973f534c4f3fb9b4dcd79f96f54e3e344d1aa974eb5de6b16d094be6`.

This is the supplied 20-sheet workbook. Earlier documentation about a ten-sheet
workbook describes a different package; its sheet numbers must not be used to
identify these three forms.

## Sheets, tables, and cells

All worksheet cells, table definitions, sheet relationships, defined names, and
data validation XML for the following three sheets were inspected, including
the styled but empty rows below each table. The worksheet part number is not
the workbook's internal `sheetId`.

| Kind | Tab / worksheet part | Internal sheetId | Used dimension | XML cells | Table part / display name | Table range |
| --- | --- | --- | --- | --- | --- | --- |
| `rank` | المسار المهني في الرتب / `sheet9.xml` | 13 | A1:G19 | 93 | `table14.xml` / `Tableau8` | A10:G11 |
| `senior-position` | المناصب العليا / `sheet10.xml` | 23 | A1:G18 | 86 | `table15.xml` / `Tableau81123` | A9:G10 |
| `senior-function` | الوظائف العليا / `sheet11.xml` | 24 | A1:O19 | 115 | `table16.xml` / `Tableau8111331` | A10:O11 |

Each table has one template body row and no totals row. No table column contains
a calculated column formula or totals formula. A stray noncatalog text value in
the function template row A11 is not an application option or default.

The forms share these identity and action cells:

| Cell | Meaning |
| --- | --- |
| A1 | Form heading; the position/function headings add المسار المهني في to the tab name |
| A2 / B2:C2 | الرقم التعريفي الداخلي / internal employee code |
| A4 / B4:C4 | الاسم / first name |
| A6 / B6:C6 | اللقب / family name |
| F2 | الحفظ / save |
| F4 | التسجيل التالي / next record |
| F6 | غلق / close |

Identity is represented by the selected civil-status employee's foreign key.
The application displays the stored code and names; clients cannot submit
independent names, employee codes, or employee IDs inside history data.

### Rank history: A10:G10

| Column | Exact Arabic source header | Application field | Type |
| --- | --- | --- | --- |
| A | الرتبة | `rank` | Reference selection |
| B | الصنف | `category` | Derived, readonly |
| C | تاريخ التعيين | `appointmentDate` | Date |
| D | رقم القرار أو المقرر | `decisionNo` | Text reference |
| E | تاريخ القرار أو المقرر | `decisionDate` | Date |
| F | رقم تأشيرة المراقب المالي | `financialVisaNo` | Text reference |
| G | تاريخ تأشيرة المراقب المالي | `financialVisaDate` | Date |

The D/E source headers end in one space, preserved in the shared Arabic labels.

### Senior positions: A9:G9

| Column | Exact Arabic source header | Application field | Type |
| --- | --- | --- | --- |
| A | المنصب العالي | `title` | Free text |
| B | المستوى | `level` | Reference selection |
| C | الزيادة الاستدلالية | `indexAllowance` | Derived, readonly |
| D | رقم القرار أو المقرر | `decisionNo` | Text reference |
| E | تاريخ القرار أو المقرر | `decisionDate` | Date |
| F | رقم تأشيرة المراقب المالي | `financialVisaNo` | Text reference |
| G | تاريخ تأشيرة المراقب المالي | `financialVisaDate` | Date |

There is no appointment date column and no position-title catalog. The source
has neither an attached title dropdown nor a title-to-level mapping. Position
titles therefore remain bounded free text. The D/E headers end in one space.

### Senior functions: A10:O10

| Column | Exact Arabic source header | Application field | Type |
| --- | --- | --- | --- |
| A | الوظيفة العليا | `title` | Reference selection |
| B | الصنف | `category` | Derived, readonly |
| C | رقم قرار أو مقرر  التعيين بالنيابة | `interimDecisionNo` | Text reference |
| D | تاريخ قرار أو مقرر  التعيين بالنيابة | `interimDecisionDate` | Date |
| E | رقم تأشيرة المراقب المالي | `financialVisaNo` | Text reference |
| F | تاريخ تأشيرة المراقب المالي | `financialVisaDate` | Date |
| G | مرجع التعيين بمرسوم | `appointmentDecreeRef` | Source enum selection |
| H | تاريخ مرسوم التعيين | `appointmentDecreeDate` | Date |
| I | رقم قرار أو مقرر  إنهاء المهاء | `endDecisionNo` | Optional text reference |
| J | تاريخ قرار أو مقرر  إنهاء المهاء | `endDecisionDate` | Optional date |
| K | رقم تأشيرة المراقب المالي (إنهاء المهاء) | `endFinancialVisaNo` | Optional text reference |
| L | تاريخ تأشيرة المراقب المالي إنهاء المهاء | `endFinancialVisaDate` | Optional date |
| M | مرجع إنهاء المهاء بمرسوم | `endDecreeRef` | Optional text reference |
| N | تاريخ مرسوم إنهاء المهاء | `endDecreeDate` | Optional date |
| O | أسباب إنهاء المهام | `endReason` | Optional source enum selection |

The source typo المهاء in I:N and the repeated spaces in C/D/I/J are retained
in Arabic labels. There is no extra seniority, step, index, or appointment-date
column in this table. A formal decree date and an interim decision date are
separate source fields.

## Exact formulas and named ranges

Each of the three worksheets has exactly the same three formula cells:

| Cell | Formula |
| --- | --- |
| D2 | `IF(B2="","","p")` |
| D4 | `IF(B4="","","p")` |
| D6 | `IF(B6="","","p")` |

These are identity completion markers. There are **no history row formulas**,
lookup formulas, completion totals, or date ordering formulas on these sheets.
No application calculation is described as a copied history-table formula.

The workbook defines these aliases locally for each target sheet:

| Defined name | Meaning |
| --- | --- |
| `base_eta_siv` | `bas_don_eta_siv[#All]`, employee identity table alias |
| `validation` | G16 for rank, G15 for positions, G16 for functions; these referenced cells contain no formula |
| `أ` / `ب` | Existing `Tableau3[أ]` / `Tableau4[ب]` aliases, not referenced by a formula in these history sheets |
| `الدرجة` | `Tableau2[[#Headers],[0]:[12]]`, unused on these history sheets |
| `الصنف` | `Tableau2[الصنف]`, unused by a history-sheet formula or validation |

Global names relevant to interpretation of these columns are:

| Defined name | Source |
| --- | --- |
| `الرتبة` | `liste_déroulante!$AB$2:$AB$331` |
| `الوظيفة_العليا` | `liste_déroulante!$AD$2:$AD$64` |
| `المسنتوى` | `Tableau13[المستوي]` (source spelling) |
| `الزيادة_الاستدلالية` | `Tableau13[الزيادة الاستدلالية]` |
| `مرسوم_أمر` | `liste_déroulante!$AW$2:$AW$7` |
| `أسباب_إنهاء_المهام` | `liste_déroulante!$AX$2:$AX$8` |

The only attached list validations are on function G11 and O11. Both permit
blanks, show input/error messages, and reference the last two names above. Rank
and position sheets contain no `dataValidations` element. Function column M
does not have a decree dropdown. No hidden extension validation was found.

### Appointment decree values: G11

| Source cell | Source value | Normalized application value |
| --- | --- | --- |
| AW2 | مرسوم  تنفيذي | مرسوم تنفيذي |
| AW3 | مرسوم رئاسي | مرسوم رئاسي |
| AW4 | مرسوم تشريعي | مرسوم تشريعي |
| AW5 | أمر (one trailing space) | أمر |
| AW6:AW7 | Blank | No additional option |

Despite the reference label, the source validation selects a decree type. No
invented decree-number column is added. Labels retain the source whitespace;
values use the application's established NFC, tatweel, and whitespace
normalization.

### Termination reasons: O11

AX2:AX7 contain, in order: الوفاة, لإلغاء الهيكل, لتكليفه بوظيفة أخر,
بدون إشارة, لإحالته على التقاعد, بطلب منه. AX8 is blank and does not supply a
seventh option. Source spelling is preserved.

## Reference dependencies and differences from the existing catalog

The application already derives rank categories, function categories, and
position allowances in the administrative forms. History forms reuse those
exact mappings with the server-approved snapshot attached to each saved row:

| Output | Mapping | Source inspected |
| --- | --- | --- |
| Rank `category` | Exact normalized rank match | `liste_déroulante!AB2:AC331` |
| Position `indexAllowance` | Exact numeric level match | `Tableau13`, `liste_déroulante!R1:S14` |
| Function `category` | Existing exact normalized function lookup | `liste_déroulante!AD2:AE64` |

These calculations are application behavior reused from existing forms, rather
than formulas present in the three source history tables. No approximate lookup
on an unsorted text list is introduced. Missing, unknown, or ambiguously mapped
references produce errors and clear derived outputs. Client-supplied calculated
values are ignored and recomputed by the server.

Tableau13 has levels 1–13 with allowances, respectively:
115, 125, 135, 145, 165, 195, 235, 285, 345, 415, 495, 585, 685. These 13 values
match the existing baseline. The 62 nonblank function names and their categories
also match the existing baseline after established spelling normalization.
AD64 is blank.

The supplied rank catalog differs materially from the existing baseline:

| Measure | Count |
| --- | --- |
| Source nonblank rank rows AB2:AB330 | 329 |
| Source unique normalized rank names | 321 |
| Existing baseline rank rows | 91 |
| Source names absent from the baseline | 242 |
| Baseline names absent from the source | 12 |
| Conflicting categories among shared names | 0 |

AB331 is blank. The source also contains higher grade category labels such as
`ق ف 7`, while the existing approved rank snapshot validator currently supports
integer rank categories. The history work does not silently rewrite existing
snapshots, introduce source ranks into saved records, or expand that validator.
Publishing a reviewed catalog migration is required to expose all supplied
workbook ranks in authenticated selection controls.

Pending user approval: retain the currently approved database catalog for this
delivery. A future catalog import must resolve the six conflicting name groups,
support higher grade categories, and explicitly decide how to retain the 12
baseline-only ranks before publishing a new immutable snapshot.

The following normalized source names occur more than once. Row numbers refer
to `liste_déroulante`; conflicting categories require a reviewed correction
before import. The application does not guess which source row is intended.

| Normalized rank | Source rows | Categories |
| --- | --- | --- |
| مساعد المصالح الإقتصادية | 190, 191 | 7, 7 |
| مساعد تقني متخصص في المكتبات والوثائق والمحفوظات | 193, 194 | 8, 5 |
| مطبب قدم النفسية للصحة العمومية | 226, 227 | 13, 12 |
| مقتصد | 248, 249 | 13, 12 |
| مقتصد رئيسي | 250, 251 | 14, 13 |
| مقوم الحركة النفسية للصحة العمومية | 258, 259, 260 | 13, 12, 11 |
| نائب مقتصد | 298, 299 | 10, 9 |

## Validation and shared contract

`src/shared/career-history.js` exports the three kinds, source metadata and
hash, ordered translated field definitions, labels, dropdown options, pure
calculations, event dates, and shared validation. No schema field stores
independent employee identity.

`validateCareerHistory(kind, input, { references, today, now, birthDate })`
returns `{ valid, errors, data }`. Errors are a field-to-code object; invalid
input returns `data: null`. `references` is the snapshot's plain `.data` object,
not the snapshot envelope. Explicitly unavailable references never fall back to
bundled values. Omitting the property supports the existing isolated
presentation baseline only. Backend callers supply their verified snapshot.

The following application validation policies are additional to the workbook,
which supplies no required-field flags or relational date formulas:

- Require rank and appointment date; require position title, level, and decision
  number/date; require function title and either an interim decision pair or a
  formal appointment decree pair.
- Every supplied document reference needs its associated date and vice versa.
  Financial visas and all termination fields may remain blank.
- Ongoing functions retain blank termination fields. No fabricated termination
  reason, zero date, or placeholder reference is inserted.
- Dates must be real calendar dates, no later than today in Africa/Algiers, and
  no earlier than the selected employee's stored birth date when available.
- Termination document dates may not precede the appointment anchor. If both
  appointment methods exist, the interim appointment date is the anchor.
- Visa dates may precede decision dates. Effective rank appointment dates may
  precede decision dates. No further hierarchy between administrative documents
  is imposed.
- Text references preserve leading zeroes, permit ordinary punctuation, and
  reject controls, bidi format controls, markup delimiters, and excess length.
  Unknown fields, arrays, identity overrides, and malformed values are rejected.

`historyEventDate` selects rank appointment date, position decision date, or
function interim decision date falling back to formal decree date. This anchor
supports chronological display and does not invent another workbook column.

Each persisted row must retain its reference snapshot/version and source
metadata. Editing an old row uses that row's original snapshot; publishing a
new catalog must not recalculate prior history.

Validation coverage is in `tests/career-history-validation.test.mjs`, including
all source field sets, actual decree/reason options, snapshot derivation,
tampering, unresolved and ambiguous references, all date fields, paired
documents, ongoing functions, identity rejection, and retroactive appointments.
