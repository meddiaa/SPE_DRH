# Durable PDF queue: implementation and load verification

**Date:** 21 October 2026
**Branch:** `feat/durable-pdf-generation`
**Real-PDF workload:** passed; see [machine-readable results](2026-10-21-durable-pdf-load-results.json).

## Changes

- Added migration 029 and encrypted persistent generation jobs for document and leave issuance. HTTP 202 separates acceptance from completion.
- Added bounded admission, duplicate-job reuse, live authority/source checks, recovery leases, a single converter owner, a durable lock-loss safety barrier and three total attempts per submission.
- Made job success atomic with encrypted file storage, issuance/link updates, workflow, audit and owner notification. Failed conversion/finalization does not expose a ready paper.
- Added RH progress/retry feedback in Arabic, French and English, bounded polling, navigation/authentication cancellation, retained form values and status recovery on revisit.
- Extended the Word conversion deadline from 15 to a bounded 60 seconds; an explicit setting permits 5–120 seconds. No supplied templates, wording, layouts or handwriting blanks changed.

## Review findings resolved

Parallel workers implemented backend, frontend and load tooling; a separate reviewer inspected the initial integrated changes. Review and regression checks identified and addressed:

1. **Advisory-lock loss during an active conversion:** database fencing alone prevented stale issuance but did not prevent another worker starting Word. A persisted 150-second converter barrier now protects replacement workers using the same portal database. The two-worker integration test kills the original lock connection, measures converter overlap and checks that its late result cannot commit.
2. **Shutdown intake:** closing now stops HTTP intake immediately and drains the worker before closing the owned database.
3. **Custom-template retry inputs:** an omitted review flag must remain absent; persisting `false` caused validation to reject otherwise valid custom jobs.
4. **Admission concurrency and lock order:** a singleton admission lock and current reads bound backlog across RH sessions. Job locks precede request/personnel locks to avoid opposing finalization order.
5. **Connection timezone:** queue availability/creation timestamps are written explicitly with UTC functions. Local-time connections previously put work one hour into the future; the ministry workflow regression exposed this.
6. **Browser module delivery:** the new shared poller was added to the explicit static allowlist after the module-crawl regression returned 404.
7. **Load-result collection:** k6 virtual-user state is separate from summary state. Safe metadata events now reach a strict parent parser. Both request kind and ID are used to reconcile independent document/leave sequences.

The independent reviewer inspected the initial implementation; the orchestrator reviewed subsequent fixes and ran verification. This is bounded engineering evidence, not a claim that no vulnerabilities remain.

## Real Word/k6 run

The approximately **6 minute 26 second** run used the full default workload: 100 synthetic employee accounts with linked civil/initial/current records, loopback disposable MySQL on port 64140, a random portal port, the installed Word adapter, all 12 usable original models plus custom Arabic/French/English text templates. No production personnel records or normal-portal load traffic were used.

| Check | Result |
| --- | --- |
| Accepted jobs / successful issued papers | **35 / 35** |
| Actual Word invocations / automatic retries | **35 / 0** |
| Rejected admissions / terminal failed jobs / explicit recovery | **0 / 0 / 0** |
| Sequential model sweep | **15 / 15** |
| Simultaneous issuance bursts | **2 / 2, 5 / 5, 10 / 10** |
| Mixed-load papers | **3 / 3** |
| Per-request file / issuance event / generation audit / owner-ready notice | Exactly **one each**, for all 35 requests |
| PDF extraction and expected identity checks | **35 / 35**; no other synthetic employee surname detected |
| Ownership / storage | All owner downloads succeeded; cross-employee downloads returned 404; all 35 stored checksums and encrypted-storage flags matched |
| Total audit rows / audit outbox evidence | **8,602 / 8,602** |
| Successful planned business writes | **120 / 120**: 40 submissions, 40 career corrections, 40 catalog/template creations |
| Cleanup | Temporary schema, bearer fixtures and generated test files removed |

### Measured latency

| Measurement | Result |
| --- | --- |
| Real converter duration, median / p95 / maximum | **6.16 / 8.38 / 9.63 seconds** |
| Ten-request burst admission, p95 / maximum | **51.5 / 54.3 milliseconds** |
| Ten-request burst queue wait, maximum | **54.95 seconds** |
| Ten-request burst end-to-end completion, maximum | **65.08 seconds** |
| Existing encrypted download, 100 requests at concurrency 10, p95 | **55.1 milliseconds** |
| API browsing p95: 10 / 25 / 50 / 100 virtual users | **37.2 / 24.0 / 25.1 / 38.1 milliseconds** |
| Mixed workload HTTP p95 | **85.9 milliseconds** |
| Short 25-VU, 60-second read stability phase HTTP p95 | **20.0 milliseconds** |

All planned phases and accounting gates passed. Word remained serial: the sampled peak was one new Word process. Approximate sampled peak working sets were portal 351.7 MiB, disposable MySQL 677.7 MiB and Word 210.9 MiB. The 250-ms sampler can miss peaks and final CPU increments; the database listener PID was verified in this run.

## Interpretation and limits

- The earlier [baseline](2026-10-21-real-pdf-load.md) ended at 31/35 papers with busy responses and timeouts. The corrected queue run delivered all 35 without retries. Different converter timings across runs are workstation observations; the queue does not prove a faster Word renderer.
- A queue prevents occupied-converter rejection while capacity is available. It does **not** make ten papers finish instantly: the last request in the measured ten-job burst waited about a minute.
- One run on a co-located development workstation is not ministry-server capacity certification. The browser cohort simulates authenticated API actors; sessions were pre-created. The native concurrency harness separately covers password/login load.
- Medical/maternity references remain provisional; the unfinished generic exceptional-leave template is excluded. Successful rendering is not official legal/template approval.
- Lock-loss barriers assume all workers for a shared Word installation use the same portal database. Separate deployments cannot share that barrier. Desktop Office still has [documented unattended-automation limitations](https://learn.microsoft.com/en-us/office/client-developer/integration/considerations-unattended-automation-office-microsoft-365-for-unattended-rpa).
- The queue retains the existing session policy. An expired/revoked issuing session prevents completion; RH must authenticate and explicitly retry.

## Final regression and activation evidence

- `npm.cmd test`: **729 passed, 0 failed, 0 skipped**, plus six smoke-test completion messages. Real MySQL, Word integration and gated browser checks were enabled. Earlier verification failures exposed the missing static-module entry, an old synchronous-response assertion and a two-worker fixture using an unintended converter; all were corrected before this complete green run.
- Native concurrency regression: **1,200/1,200 reads succeeded**, **100/100 concurrent submissions succeeded**, duplicate retry retained one request, cross-employee access returned 404, controlled overload returned 100 successful/80 busy responses and recovered, and **24/24 login attempts succeeded**. Its conversion uses a test adapter, not Word. The 1,445 audit rows matched 1,445 outbox events. See [native results](2026-10-21-durable-native-load-results.json).
- Five Python identity-scanner tests passed; all **249** HTML-documentation links resolved; syntax and diff checks passed. No assets or source-template files changed.
- Applied migration 029 to the configured local database, verified runtime read/update access to the queue tables, and restarted the local portal. Home, readiness and the shared browser queue module returned 200; an unauthenticated session check returned the expected 401. Stress traffic remained confined to disposable infrastructure.

See [verification summary](2026-10-21-durable-pdf-verification.json), [queue architecture and activation](../pdf-generation-queue.md) and [reproduction instructions](../load-testing.md).
