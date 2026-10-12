# Career form reliability implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement the independent validation, form audit, and save tasks in parallel. The orchestrator reviews and integrates their changes.

**Goal:** Preserve valid edits in all three career forms, clear and mark only rejected inputs, and reliably save and reopen records.

**Architecture:** Keep shared metadata, controller, validation, and field rendering. Capture mounted controls before changing steps; retain server authorization, encrypted storage, audit transactions, and optimistic version checks.

**Tech stack:** Existing JavaScript modules, Node.js, MySQL, Node test runner, Chrome browser regression checks.

**Spec:** User request of 2026-10-09; existing career rules in `docs/career-decisions.md`.

## Constraints and review focus

- Do not change official identifier rules, workbook formulas, reference source data, or database history.
- Preserve valid siblings and drafts on server errors or concurrent-edit conflicts.
- Reject future dates and unknown reference selections on client and server.
- Keep generic field messages, all three languages, and presentation save restrictions.
- Test only synthetic records in a disposable database; never print credentials or personnel data.

## Tasks

- [x] Validation worker: reproduce invalid inputs remaining after Next; add shared clearing, persistent error flags, DOM capture, and field-error application with regression tests.
- [x] Form audit worker: audit all metadata and date/reference dependencies; align administrative wrapper APIs and expose editable causes of lookup failures.
- [x] Save worker: reproduce server rejection handling; preserve valid fields and conflict drafts; test list refresh and single confirmation flow.
- [x] Orchestrator: wire authenticated and presentation entry points to captured form controls; preserve drafts through inspection and harmless redraws; make red invalid outlines clear.
- [x] Orchestrator: review worker diffs; run full test suite and real-browser create/correct/reopen checks against isolated MySQL; report verified behavior and limits.

## Verification and rulings

- Initial full run: 86 backend tests passed; presentation smoke exposed capture treating a non-form stub as an empty form. Fixed the guard and added a regression.
- Final UI run: 170 tests and all seven smoke scripts passed.
- Career database run: 51 checks passed with isolated MySQL, including restart durability, unauthorized access, optimistic conflicts, identity binding, and audit rollback.
- Final normalization/security run: 57 focused checks passed; independent re-review passed 33 targeted checks.
- Both real-browser scripts passed: translated red outlines and invalid-only clearing, Back capture, linked saves and reopen, and an audited correction.
- Ruling: retain the existing 120-character text limit, explicitly expose it in administrative metadata, and allow 180 characters for reference labels because the reference publisher already accepts that length.
- Ruling: normalize lookup keys with NFC and category case folding to match accepted reference publications. Preserve original source strings, fingerprints, numeric formulas, and history.
- The isolated MySQL process was shut down. Automatic approval review blocked recursive cleanup of its temporary data folder; the folder remains outside the repository. The live personnel database was not used for testing.
