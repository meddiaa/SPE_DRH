# Real PDF and workflow load test plan

**Goal:** measure real ministry Word/PDF issuance under competing employee/RH traffic without touching normal records or changing application behavior.

**Architecture:** a native Node launcher creates a uniquely named schema on an explicit disposable nondefault-port loopback MySQL server. It seeds synthetic identities, starts the unchanged portal on a random loopback port, passes short-lived test sessions to local k6 through a private temporary file, and destroys test resources afterward. k6 exercises authenticated workflows; a wrapper measures the real existing Word converter without changing its single-worker/no-queue policy.

**Constraints:** no `.env`, normal portal/port 3000, database port 3306, real personnel, cloud execution, modified template bytes, converter stubs, migration changes or application fixes. Report busy responses honestly. Keep every issued file attached to its owner, and verify storage, audit and notification consistency. No commit/push requested.

## Steps

- [x] Add tested fail-closed load configuration and metric helpers.
- [x] Add reusable k6 scenarios: 10/25/50/100 browsing users; submissions; sequential real PDFs; 2/5/10 issuance bursts; mixed PDF/browsing; sustained activity.
- [x] Add isolated Node fixture/launcher, private session-file cleanup, per-phase metrics, real converter timings and post-run integrity/recovery checks.
- [x] Verify the harness, run all phases locally with installed Word, inspect failures and preserve results without modifying the product.
- [x] Independently review safety/results; run project tests and produce a Markdown report with timings, bottlenecks, limitations and rerun instructions.

## Review focus

- Extra conversions must receive controlled busy responses, never be counted as completed PDFs.
- Burst jobs must be distinct so duplicate issuance guards do not hide converter contention.
- Download uses the correct employee; another employee's download must fail.
- A busy conversion must leave request, issued-file, audit and notification state consistent; retry only unissued requests after contention clears.
- No unbounded traffic, exported test credentials, left-running test server, overwritten report or unrelated Word process termination.

## Results

The reviewed load run failed the real-PDF reliability gate: 31/35 outputs after sequential recovery, six converter timeouts and fourteen queue-full rejections. All 120 planned writes and ordinary load phases passed. The full regression suite passed 697 tests with zero failures/skips, plus six smoke messages; the separate native concurrency harness passed. See [the measured report](../../reviews/2026-10-21-real-pdf-load.md) and [rerun instructions](../../load-testing.md).

Independent review led to stricter isolation, phase completion/converter accounting, per-request/recipient evidence checks and unconditional fixture cleanup. Focused verification passed thirteen Node checks and five Python phrase checks. The retained workload predates the final inspection/accounting refinements; the report explicitly records the flawed whole-batch text scan and separately reproduced correction. No full rerun was used to hide the Word timeout failure. Application conversion settings and original models were preserved.
