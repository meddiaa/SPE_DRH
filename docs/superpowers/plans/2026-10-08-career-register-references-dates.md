# Career register, references and dates implementation plan

**Goal:** complete initial recruitment register wiring and initial administrative status, persist versioned career reference data, and reject future career dates in both browser and server.

**Architecture:** preserve the existing Node/MySQL and plain JavaScript application. Add migrations rather than editing historical migrations. Use shared validation/calculation code, protected reference APIs and audited transactions. Keep presentation fixtures isolated from real personnel.

## Constraints

- Preserve all existing pending filter UI changes and employee records.
- No deletion endpoints, invented approvals, new frameworks, commits or pushes.
- Read references from the database for authoritative saves; pin each saved record to its reference version so historical values remain reproducible.
- Treat imported workbook data as provisional pending DRH approval.
- Use Africa/Algiers for the current day; reject invalid dates and dates after today, including forged API payloads.

## Parallel tasks

- [ ] Worker 1: map initial register fields to saved recruitment properties, add required initial administrative status, handle older records safely, and test save/list parity.
- [ ] Worker 2: create versioned reference migration/data layer and protected audited read/publish APIs, validate reference data and historical snapshots; test transaction rollback and permissions.
- [ ] Worker 3: implement shared career date validation and input constraints; test today/tomorrow, leap dates, Algiers midnight and browser bypass.
- [ ] Orchestrator: integrate DB references into shared calculations, authorized frontend options and reference maintenance; review changes, run integration/browser tests, document operation and remaining ministry approval.

## Review focus

- Initial recruitment columns must show saved values, including the new administrative status, without inventing values for old dossiers.
- Reference changes must not silently recalculate existing dossiers or allow unaudited/unauthorized writes.
- Deactivated references must remain available for historical dossiers while new records use the active reference version.
- Missing or corrupt reference data must fail closed without leaking private database errors.
- Future date rejection must work independently of browser input max attributes and at Algiers midnight.

**Execution:** parallel GPT-6-Luna workers at high reasoning; orchestrator reviews and verifies their work before accepting it.
