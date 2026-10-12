# RH career decisions

## Career record forms

Civil status, initial recruitment status, and current administrative status share the same form controller and field validation. Next and save validation clear rejected editable inputs, mark them with a red outline and a generic translated message, and retain valid inputs. Dependent selections and calculated outputs are recalculated when their source changes; readonly outputs cannot be entered by the user.

Back, language changes, and sidebar toggles capture mounted form controls before redrawing, including changes that did not fire input events. Review Edit and leaving a changed form use a confirmation dialog; Cancel preserves the draft. An existing dossier shows a loading status before becoming editable. A failed load shows an error and a return action instead of a blank form attached to that employee.

Administrative text fields have a consistent 120-character limit in the UI and server; reference-backed rank and senior-function labels support the reference catalog's 180-character limit. Senior-position levels must exist in the record's allowance snapshot. Invalid levels point to the editable level field rather than its calculated index. Dates retain the Algiers current-day maximum and the linked birth-date minimum. Existing name-script, NIN, NSS, phone, and dependent birth-place checks remain enforced.

Reference option values use NFC Unicode normalization, and seniority category lookups follow the same case-insensitive comparison as reference publication checks. Published spelling and immutable source snapshots remain unchanged.

Saving requires review and confirmation. Corrections require a reason and current record/civil versions. Server field errors return to the affected step and keep valid input; version conflicts preserve the draft but require reopening the latest dossier. Authorization, CSRF checks, encrypted records, audit transactions, and encrypted revision history remain in the server data layer. Drafts are held only in memory and are not restored after a page refresh; presentation mode cannot persist them.

Regression checks: `npm run test:ui`, `npm run test:career` against a disposable test database, `node tests/ui/civil-status.browser.mjs`, and `node tests/ui/career-record.browser.mjs` with dedicated `TEST_DB_*` credentials. Never run database tests using the live personnel database.

## Recorded career decisions

The **Carrières** screen reads real `employees`, `directions`, `positions`, `grades`, and `career_events` rows from MySQL. It no longer uses fictional employee career records. Only an authenticated RH account with the existing `employees.manage` permission can record a decision; employee and administrator accounts cannot use the career endpoints.

RH selects an employee, reviews the current state and dated history, then enters an appointment, promotion, grade change, position change, or transfer. The form requires a decision reference, decision date, effective date, and a changed field matching the event type. Direction, position, and grade choices come from the database. Existing references cannot be silently cleared. The screen shows a confirmation before submission.

The server checks origin and CSRF token, validates every field and reference, locks the employee row, compares the latest career event version, and rejects stale forms, duplicate decision references for that employee, and effective dates before recruitment or the latest recorded event. Future decision and effective dates are rejected because this version updates the employee's current state immediately; future-dated decisions need a separate activation workflow. It inserts the new `career_events` row, updates the employee's current references, and inserts both event and state-change audit records in one transaction. The history is append-only through this API. RH list, dossier, and reference-list reads are audited as well.

The existing `positions` and `grades` tables must be populated from an approved ministry reference list before real decisions can use them. With `DB_SEED_DEMO=1`, fictional directions, positions, and grades are inserted for local testing only. This feature **does not assess legal eligibility**, validate vacant posts, model échelon advancement, classify statutory grades, issue a signed decision, or provide a correction/annulment workflow for an erroneous decision. Those rules and supporting documents require confirmation from the DRH before any official use.

The terminology and dated-decision approach were checked against Algerian public-sector sources: [the Algerian public service statute, Ordinance 06-03, on the Official Journal site](https://www.joradp.dz/hfr/Dgfp.htm) (notably administrative dossiers and decisions in articles 93–96, career progression in articles 106–111, and transfers in articles 156–159), the [Algerian Ministry of Finance budget directorate's expenditure-control manual](https://dgb.mf.gov.dz/wp-content/uploads/2020/03/Manuel%20de%20Controle%20des%20D%C3%A9penses%20Engagees.pdf), and the [Algerian Ministry of Justice description of its career-dossier application](https://www.mjustice.gov.dz/fr/realisations-et-perspectives-2-2-2/). These references informed labels and the need to retain a dated decision trail; this prototype does not implement their legal approval rules.
