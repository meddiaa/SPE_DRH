# Administrator account wizard implementation plan

**Goal:** Make account provisioning easier without weakening employee association, password rules, authorization or audit transactions.

**Architecture:** Keep the existing account endpoints and transactional MySQL store. Add a three-stage dialog to the existing admin management controller and views. Passwords remain private controller variables and are restored only into mounted password inputs; no browser persistence or global-state secrets.

**Constraints:** Native browser modules and Node HTTP; Arabic/French/English and RTL; preserve unrelated work and existing database records; confirmation before creation and discard; no automatic official identity generation.

## Tasks

- [x] Add failing controller/view tests for explicit employee selection, suggested editable username, role explanations, secure generation, draft preservation, review and cancellation.
- [x] Implement searchable employee cards, access/credential fields and review using the existing dialog and button conventions. Guard step actions and preserve credentials across safe redraws/back navigation.
- [x] Update the real browser provisioning test to exercise the wizard, translations and mobile sizing. Run UI, account API/MySQL and registered suite gates using synthetic records.
- [x] Update the HTML guide and workflow documentation with exact steps, security guarantees and remaining password lifecycle limitations.
- [x] Request focused code review, resolve substantive findings, restart the local portal if needed and verify readiness.

## Verification

- Regression tests failed before implementation; eleven focused controller/view tests now pass.
- Full registered suite: 605 passed, zero failed/skipped, plus six smoke commands. Disposable MySQL, administrator/career/pagination browser checks and Word/PDF integration enabled.
- Focused reviewer found no substantive implementation defects; suggested failure/mobile/draft coverage was added and passed.
- Running portal readiness is 200 and served JavaScript/CSS hashes match the updated files. Static files are read per request, so no restart or migration was required.

## Review focus

- Employee selection cannot be forged with an ID absent from the loaded eligible list.
- Selection and credentials survive pagination, review/back and language changes without leaking passwords into global state or confirmation markup.
- Only an explicitly reviewed employee/role can be submitted; stale versions and duplicate accounts remain server-enforced.
- Failed writes retain the form, and stale responses cannot resurrect a dismissed session/dialog.
- Mobile and RTL render coherent steps and readable actions without horizontal overflow.

No schema change or new authentication method is part of this UX change. No commit is requested.
