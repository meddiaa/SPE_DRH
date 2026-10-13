# Ministry Word template inventory

Read-only inspection of the 13 supplied `.docx` files in `Desktop/etat de sortie drh 07.10.2026/Feddous`. The files were inspected as ZIP/XML packages; no macros, links, or document code were run. This inventory records template structure and field meaning, not employee identities.

For exact replacement positions, see [ministry-template-fields.json](ministry-template-fields.json). Version 3 records each placeholder's paragraph, UTF-16 text offsets, exact expected text, Word run indices and paragraph context in the annotation-cleaned runtime copy. It retains the original source SHA-256 separately from the cleaned runtime SHA-256. Red formatting notes, lines and arrows were removed at the user's request; the supplied Desktop originals remain unchanged. Runtime copies are private under `server/templates/ministry/`.

## Package findings

- All 13 files are editable Word templates. Fields are represented as dotted/blank text in the document body.
- No Word mail-merge fields, content-control tags, or data bookmarks were found. The only bookmark is Word's `_GoBack` editing bookmark.
- No `word/media` images or embedded objects were found, so no scanned signatures, photographs, or signature image files were present. The templates may have blank areas for later signature/stamp, but no signed image was detected.
- No sample employee personal data was detected; employee-specific locations are blank/dotted placeholders. Static authority text, legal references, and legacy numbering are template text.

## Documents and fields

| Source filename | Document title / category | Visible employee or workflow fields | Duration wording |
| --- | --- | --- | --- |
| `Attestation_fr_visa.docx` | French work certificate for visa; translation of original | Employee full name, grade, employment start date; outgoing number/year, issue date, issuing RH official. Purpose states visa formalities. | Since recruitment date “to this day”; no duration field. |
| `اقرار بالعمل.docx` | Arabic declaration of employment | Employee name, rank, employment start date; outgoing number/year, issue date, issuing official. | Since date “until today”; no duration field. |
| `شهادة عـمــل.docx` | Arabic work certificate for former employee | Employee name, position, employment start/end dates (including ministry departure date), issue/request purpose, issuing official. | Employment period from/to; no duration field. |
| `محضــــر تنصــــيب.docx` | Appointment/installation minutes | Installation date, employee name, rank, issuing official; document says it is prepared in three copies. | No leave duration. |
| `سند عطـلــة  صالح خارج التراب الوطني.docx` | Annual leave order valid outside national territory | Employee name, rank, appointment decision number/date, appointment effective date, leave request and hierarchy approval, leave duration, start/end dates, return-to-work date, remaining balance. The title indicates validity outside the country; no destination field was identified. | Variable duration blank; period start/end; remaining leave balance. |
| `سند عطلة.docx` | Annual leave order | Same employee, appointment, request/approval, period, return date, and balance fields as above. | Variable duration blank; period start/end; remaining leave balance. |
| `سند عطلة استثنائية _GABARIT.docx` | Generic exceptional leave order, unfinished blank template | Employee name/rank/appointment and request/approval details are not completed: body contains generic “beginning of text” and “text” placeholders, with only article headings after that. | Not specified; requires completion of template before use. |
| `سند عطلة استثنائية_ازدياد طفل.docx` | Exceptional leave for birth of a child | Employee name/rank, appointment decision number/date/effective date, request and hierarchy approval, leave start/end, return-to-work date. | Fixed 3 days in request recital and grant clause. |
| `سند عطلة استثنائية_ختان  طفل.docx` | Exceptional leave for child circumcision | Same employee, appointment, request/approval, period, and return fields. | Fixed 3 days in request recital and grant clause. |
| `سند عطلة استثنائية_زواج.docx` | Exceptional leave for marriage | Same employee, appointment, request/approval, period, and return fields. | Fixed 3 days in request recital and grant clause. |
| `سند عطلة استثنائية_وفاة.docx` | Exceptional leave for death | Same employee, appointment, request/approval, period, and return fields; deceased/person relationship or identifying text is blank. | Fixed 3 days in request recital and grant clause. |
| `سند عطلة مرضية.docx` | Sick leave order | Employee name; medical correspondence number/date and source; certificate date and issuing doctor; duration and start/end dates; return-to-work date. The grant clause describes leave without pay. | Variable duration in days and start/end dates; no-pay wording. Contains medical-document details. |
| `سنــد عطلــة امو مة.docx` | Maternity leave order | Employee name; correspondence number/date and originating directorate; medical certificate date and doctor; stated period and dates; return-to-work date. Grant clause says maternity leave without pay. | Internal mismatch: supporting-certificate recital says 98 days, while grant clause specifies 150 days. Preserve and flag for RH/legal review; do not infer or silently reconcile. |

## Recommended safe mapping to employee/RH workflows

- Resolve the subject employee through the existing employee record (`employee_number` and employee ID). Keep employee identity as the foreign key; do not create a second name-based identity source from these documents.
- Map name, grade/rank, and position text back to the employee dossier or dated career decision. The current personnel import explicitly leaves position and grade outside its imported employee fields, so avoid treating these forms as an authoritative grade import.
- Store each issued paper as a document request/issued artifact linked to the employee, with a template type and version, request date, issue number/date, issuer, approval/status events, and generated file. Retain the originating blank template and avoid committing filled forms or employee content to the repository.
- Map leave forms to the existing leave request flow: leave type/category, start date, end date, reason/category, requested duration, decision/approval, return date, and annual balance allocation. Keep fixed 3-day wording as a template default only; actual request and approved dates should remain explicit fields subject to RH policy.
- Store appointment-decision number/date and appointment effective date as references to career/appointment history when available; do not conflate them with leave request identifiers.
- Restrict sick/maternity certificates and medical correspondence to RH users with a need to process the leave. Prefer storing the decision/order separately from supporting medical evidence, with access audit and retention controls.
- Validate the date interval against the stated duration and flag mismatches, especially the maternity template's 98-day versus 150-day wording. Preserve the original template text/version for traceability.
