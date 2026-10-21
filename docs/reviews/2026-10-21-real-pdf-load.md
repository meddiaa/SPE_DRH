# Workflow and real PDF load report

This is the retained **pre-queue baseline**. The subsequent implementation and successful queued-generation run are documented in [durable PDF queue verification](2026-10-21-durable-pdf-queue.md).

**Date:** 21 October 2026
**Decision:** ordinary API activity passed the local targets. **Real PDF issuance did not pass the planned reliability gate.** The present converter should not be assumed to handle simultaneous RH issuance reliably.

The application, existing converter policy, source templates and normal personnel database were not modified. The normal portal on port 3000 remained separate. Tests used a disposable MySQL instance on port 64140 and an ephemeral test portal with 100 synthetic employee accounts and linked civil/initial/current records.

## 1. Main findings

1. **The bottleneck is generation, not downloading existing PDFs.** In the reviewed run, successful real conversions took a median **12.73 seconds**, p95 **15.02 seconds**, maximum **15.37 seconds**, including adapter overhead. Existing encrypted PDFs downloaded at p95 **135 ms** in a separate 100-download check.
2. **The converter accepts one job at a time per Node process and has no waiting queue.** A single burst of 2, 5 or 10 distinct issuance requests completed one immediately; respectively 1, 4 or 9 were rejected as busy. A larger server alone does not remove this configured limit.
3. **The 15-second conversion deadline is being reached.** Six conversion attempts timed out: two in the sequential model sweep and four during later recovery attempts. Adapter cleanup makes the observed failed HTTP/adapter duration around 16–17 seconds. These were timeouts, not queue-full events.
4. **Recovery remained incomplete:** 35 prepared requests were attempted; 19 were issued during the scheduled phases, and 12 more after controlled sequential retries. **31/35** ultimately had PDFs; four remained approved without an issued paper. They were not falsely marked ready.
5. **Normal API operations remained responsive:** all four browsing phases and the mixed browsing/write phase passed their provisional thresholds. Both write cohorts completed all planned operations: **40 submissions, 40 career corrections and 40 admin document/template creations**, 120 writes total.

These are workstation measurements, not ministry server capacity or an absence-of-vulnerabilities claim. The failed PDF gate is retained in the raw report; retries are not counted as successful immediate burst capacity.

## 2. Environment and workload

| Item | Measured setup |
| --- | --- |
| Host | Windows; Intel Core i7-1165G7 @ 2.80 GHz; 8 logical CPUs; 15.8 GiB RAM |
| Runtime | Node v24.22.0 |
| Load generator | Local k6 v2.3.0, official Windows release; archive SHA-256 verified |
| Data | 100 synthetic employees, each with civil/initial/current records; pre-created employee/RH/admin sessions |
| Database | Dedicated loopback MySQL port 64140, random temporary schema, pool limit 10 |
| Real conversion | Existing Microsoft Word adapter; one active conversion, zero waiting jobs, existing 15-second conversion timeout |
| PDF inspection | Python 3.13.1, pypdf 6.21.1 |
| Reads | 10/25/50/100 VUs for 15 seconds each, one API operation then a 0.5–1-second pause |
| Writes | 20 iterations/10 workers before PDFs; 20 further iterations during mixed load, each with three different authorized writes |
| Sequential PDF sweep | 15 models: all 12 usable supplied models plus custom AR/FR/EN templates |
| PDF bursts | One burst each of 2, 5 and 10 distinct approved requests |
| Mixed | 20 browsing VUs + 20 three-write iterations + 3 sequential real PDFs, 30-second browsing duration |
| Stability | 25 browsing VUs for 60 seconds; this is a short read check, not a long mixed-workload soak |
| Recovery | One controlled sequential retry for each still-unissued request |

The generic exceptional-leave model was deliberately excluded because its source is unfinished. Maternity/medical models used synthetic provisional reference data; their successful generation does not establish legal or layout approval.

## 3. Ordinary traffic and writes

The following p95 values are aggregate HTTP timings for each phase. The mixed aggregate includes PDFs and writes; use tagged operations in the JSON for individual endpoints. Empty tagged metric series are not real zero-latency measurements.

| Phase | HTTP requests | p95 HTTP time | Phase result |
| --- | ---: | ---: | --- |
| 10 browsing VUs | 198 | 97 ms | Passed |
| 25 browsing VUs | 495 | 61 ms | Passed |
| 50 browsing VUs | 986 | 97 ms | Passed |
| 100 browsing VUs | 1,753 | 388 ms | Passed |
| Write cohort | 60 writes | See operation tags in raw JSON | All 20 three-write iterations completed |
| Mixed reads/writes/PDFs | 844 | 168 ms | Browsing and 20 three-write iterations passed; all 3 scheduled PDFs issued |
| 25-VU read stability | 1,937 | 64 ms | Passed |
| Existing-PDF downloads, concurrency 10 | 100 | 135 ms | All owner downloads succeeded |

The ordinary endpoint targets were p95 below 2 seconds, normal-operation error rate below 1%, and successful functional checks. These are provisional test criteria, not agreed ministry service levels. API VUs are not full browser sessions loading every asset and executing every page script.

## 4. PDF concurrency and timeout results

| Phase | Planned attempts | Issued immediately | HTTP 503 | Interpretation |
| --- | ---: | ---: | ---: | --- |
| Sequential 15-model sweep | 15 | 13 | 2 | Both 503 responses were real converter timeouts |
| Burst of 2 | 2 | 1 | 1 | One real queue-full rejection |
| Burst of 5 | 5 | 1 | 4 | Four real queue-full rejections |
| Burst of 10 | 10 | 1 | 9 | Nine real queue-full rejections |
| Mixed, sequential PDF worker | 3 | 3 | 0 | Issuance continued while other users read/wrote |
| Later sequential recovery | 16 | 12 | 4 | Four further converter timeouts |

**Total converter outcomes:** 31 successes, 14 queue-full rejections, 6 timeouts across 51 attempts. HTTP 503 alone cannot distinguish saturation from a failing converter; the instrumented outcomes do. The added accounting guard rejects a phase that labels timeout-generated 503s as queue saturation. Applying it to this run correctly identifies the sequential sweep as failed.

The four requests still unissued after the single recovery pass used maternity, sick-leave, employment-declaration and work-certificate templates. Those model types had successful instances elsewhere in the sweep; this run does not show that any one model is permanently impossible to generate. It shows deadline/reliability variability.

The raw k6 process exited zero for the sequential phase because its HTTP classifier allowed controlled 503 responses. The launcher's stronger completion gate still failed that phase: 13 successful PDFs is not 15. Do not interpret the individual k6 exit code as a pass for the whole PDF workflow.

## 5. Persistence, ownership and audit checks

For all 31 issued outputs:

- The owner downloaded actual PDF bytes with a valid PDF header and successful parsing.
- A different employee received HTTP 404 for the download.
- The saved file belonged to the intended employee, was stored encrypted, and its stored SHA-256 matched the downloaded bytes.
- Exactly one request-specific issuance event, generation audit and correctly addressed ready notification existed. Generation audit actor and checksum matched the issuance.
- Before each retry, the unissued request had no issuance event/audit/notification. Aggregate file/event counts also remained consistent, so busy/failed attempts did not leave orphan issued artifacts.
- Final totals were **31 documents, 31 files, 31 issuance events, 31 issuance audits and 31 ready notifications**.
- **6,954 audit entries matched 6,954 export-outbox events**, after the final download checks.
- The test portal's readiness probe returned 200 after the workload.

### PDF text-inspection qualification

Expected first/family name values were found in all 31 issued PDFs. Each converter input also contained exactly one of the fixture's distinct synthetic family identities.

An additional “other employee name” scan produced **14 flags from a flawed scan**. Its original normalizer removed all word boundaries. A false-positive mechanism was reproduced using an independently generated annual-leave PDF: it joined the grade word `تجريبي` to the beginning of the next label `ابتداء` and mistook the resulting prefix for the synthetic family `تجريبي اب`. The retained boolean flags alone do not establish that every flagged output had this same cause.

The inspector now preserves word boundaries, explicitly decodes Node's UTF-8 input on Windows, and has five focused phrase tests. The same actual annual-leave PDF then passed with both intended name fields and no other-identity match. **The complete 31-output batch was not re-extracted after this inspector correction**, because the private outputs had already been destroyed. The old scan is therefore unreliable evidence of a content mix-up; equally, these 14 flags are not all conclusively cleared. This report does not claim a completed whole-batch absence-of-other-text certification. Independent owner/recipient/storage checks above did run for every issued output. All identities in these checks were synthetic.

## 6. Resource and variability observations

- The Windows sampler observed at most **one new Word process concurrently**, with peak sampled Word working set around **215 MiB** and portal working set around **302 MiB**. Short-lived peaks/final CPU increments can be missed by its 250 ms interval.
- At 100 browsing VUs, Node used approximately **91.5% of one logical CPU** during that phase; event-loop p99 was about **47 ms**. That is not 91.5% of the whole eight-logical-CPU host.
- The reported database working-set value in the original JSON sampled MySQL's launcher process, not the process owning the test listener. **Do not use that value as a MySQL memory peak.** The sampler was corrected to resolve/verify the listener process for future runs.
- Load generator, server, database and Word shared the same workstation. Background activity, thermal/power policy and antivirus were not controlled. These figures cannot select ministry hardware on their own.

### Follow-up identical-document comparison

A separate ABBA diagnostic generated the same synthetic employment declaration without API traffic:

| Order | Resource sampler | Outcome | Adapter time |
| --- | --- | --- | ---: |
| 1 | Off | Success | 14.64 s |
| 2 | On | Timeout | 16.85 s |
| 3 | On | Success | 15.77 s |
| 4 | Off | Success | 15.81 s |

Earlier calibration conversions ranged approximately 5.2–7.1 seconds, while later runs were much slower. Four ABBA observations do not establish the sampler as the sole cause: near-deadline behavior persisted without it. These measurements show local variability and a narrow timeout margin, not a precise universal per-document duration.

## 7. Recommended next work

1. **Add a durable issuance job queue**, with request-scoped idempotency, bounded admission and an auditable queued/running/failed/ready lifecycle. Keep existing requests authorized and snapshots pinned. Show progress and notify the employee only after the final file transaction commits.
2. **Evaluate an approved on-premises conversion service/worker strategy.** The current desktop Word dependency is serial and variable. Any alternative must be checked against the actual supplied Arabic/French models, fonts, letterhead and handwriting blanks; do not silently replace their layouts.
3. **Measure and choose deadlines from representative deployment data.** A longer timeout might reduce failures, but does not create more throughput or solve queue-full rejections. No timeout or production setting was changed in this task.
4. **Repeat on ministry-equivalent approved test infrastructure**, using representative dossier counts, storage and document sizes. Run the generator separately when approved network/deployment controls permit it; include repeated bursts and a much longer mixed-workload soak.
5. **Agree expected demand and acceptable wait time:** active employees/RH agents, average and peak PDF jobs per minute, and how long a queued paper may take. Set capacity targets from that demand rather than the total number of employee accounts.

The tests do not justify enabling multiple uncontrolled Word jobs or bypassing authorization/audit checks to improve speed. No converter replacement, queue or product bug fix was implemented here.

## 8. Evidence and rerunning

- [Raw reviewed workload results](2026-10-21-real-pdf-load-results.json), including the failed completion flag and pre-correction inspection flags.
- [Identical-document ABBA results](2026-10-21-converter-observation-ab.json).
- [Reusable load instructions](../load-testing.md), [launcher](../../scripts/load/run.mjs), [k6 scenarios](../../scripts/load/portal.k6.js), [isolation helpers](../../scripts/load/config.mjs) and [HTTP/converter accounting](../../scripts/load/accounting.mjs).
- Local logs: `%TEMP%\drh-real-pdf-load-final.log`; the earlier calibration is retained only in the workstation's temporary folder.

The first calibration also caught a bad test payload: a future optional birth-event date that the application correctly rejected. The workload now omits that optional value. This was a fixture correction, not a change to application validation.

The synthetic schema, sessions and temporary PDFs were removed. Follow-up gate/inspector/sampler corrections are covered by focused checks; the full k6 workload was not rerun merely to obtain a green result. The real PDF reliability failure remains open.

The preceding cleanup statement covers the main benchmark fixture/batch. **Two separately generated synthetic diagnostic PDFs remain:** automatic approval review rejected both recursive cleanup and a narrower attempt to remove only these individual files, with the stated reason “blocked by policy.” No further deletion workaround was attempted. They contain synthetic test names and blank-template wording only, not ministry personnel data:

- `%TEMP%\drh-pdf-inspect-calibration-3Qj5DA\synthetic.pdf`
- `%TEMP%\drh-pdf-phrase-probe-Zn3MLW\synthetic.pdf`

A generated Python cache is ignored by Git. These artifacts are outside the repository report outputs and are not part of the website's public static files.

### Final regression verification

The full `npm.cmd test` command passed **697 tests, zero failures, zero skips and zero cancellations**, plus six smoke messages. Real disposable MySQL, all gated browser checks and Word/PDF integration were enabled. Separate tooling checks passed **13 Node safety/accounting tests** and **5 Python phrase tests**. The configuration/accounting tests are included in the 697 total; the Python checks are separate.

The existing native concurrency harness also passed: 1,200 authenticated reads across concurrency 10/50/100; 100 successful concurrent submissions; one result for a duplicate retry; HTTP 404 across employee ownership; 24/24 successful concurrent logins; 100 successful/80 controlled-503 responses under forced overload followed by recovery; and 1,440 audits matched by 1,440 outbox events. Its converter was intentionally substituted, so this does **not** clear the real Word/PDF capacity failure.

[Machine-readable regression/native summary](2026-10-21-pdf-load-verification.json) records these separate outcomes and the raw load report checksum. Local logs are `%TEMP%\drh-pdf-load-regression.log` and `%TEMP%\drh-pdf-load-native-load.log`. Passing functional regressions alongside a failed load gate means that correctness examples can work while capacity/deadline behavior remains unacceptable.
