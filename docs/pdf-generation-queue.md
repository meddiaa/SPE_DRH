# PDF generation queue

## Why it changed

The original load run issued 31 of 35 papers. Its converter rejected 14 overlapping attempts and six attempts exceeded the 15-second conversion limit. Issuance now persists work before returning to RH, rather than holding an HTTP connection open while Word runs.

## Request lifecycle

1. RH confirms issuance. The server validates permission, CSRF, approved state and paper fields, then captures the request/personnel/template fingerprint.
2. One transaction reserves bounded queue capacity, encrypts the inputs with the existing personnel key and records acceptance. The API returns HTTP 202 and a job identifier. Active duplicate submissions reuse that job without replacing its input.
3. A worker claims pending or interrupted work. A dedicated MySQL advisory lock coordinates the converter, while job tokens/leases fence database commits.
4. Conversion runs outside personnel transactions. The worker rechecks the original issuing session, live role/permission and pinned snapshot before execution/finalization.
5. One transaction stores the encrypted PDF and checksum, issued request/link, workflow, generation audit, ready notification and successful job state. A failure anywhere rolls back the whole issuance.
6. RH sees queued/running/retrying/failure feedback in Arabic, French or English. Polling stops when navigating away or changing authentication. Returning to the request recovers its status. Only an issued request is presented as ready to download.

The queue uses three total attempts per submission: initial plus two automatic retries for temporary service failures. Terminal failure retains an unissued approved request. An explicit confirmed retry validates fresh input and starts a new attempt budget with an audit event.

## Configuration and activation

Stop the old portal, run `npm.cmd run db:migrate`, then `npm.cmd start`. Migration 029 adds `paper_jobs` and its singleton `paper_job_queue_control`. Preserve the existing personnel encryption key; changing it makes saved encrypted jobs unreadable, just like protected personnel records.

For a restricted runtime user, have the DBA review the generated grants for the new tables using `npm.cmd run db:runtime-grants -- runtime_user`. Migration privileges remain separate. No grant is applied automatically.

| Setting | Default | Meaning |
| --- | --- | --- |
| `PAPER_JOB_QUEUE_LIMIT` | 100 | Active queued/running/retrying jobs; over-capacity submissions receive 503 |
| `WORD_PDF_TIMEOUT_MS` | 60000 | Conversion deadline, permitted range 5000–120000 milliseconds |

The converter remains serial. Increasing backlog does not increase throughput. Waiting does not bypass session expiry: revoked/expired issuing authority prevents delivery, and RH must authenticate and explicitly retry. The normal portal/database were not used as load-test targets.

## Recovery boundaries

MySQL releases an advisory lock when its connection terminates. A durable converter safety barrier therefore reserves 150 seconds before a replacement using the **same portal database** may begin conversion after an abnormal lock loss. This covers the adapter's maximum conversion/preparation/cleanup deadlines. Successful, healthy conversion clears its own barrier immediately. Late results cannot finalize without their original lock, job token, live lease and authority.

All workers sharing this Word installation must use the same portal database. Separate databases have separate persisted barriers; running unrelated deployments against one Word desktop is unsupported. This is not a distributed conversion service across database servers. See [MySQL locking semantics](https://dev.mysql.com/doc/refman/8.0/en/locking-functions.html).

Shutdown stops HTTP intake immediately, drains the current worker and only then closes the owned database. Queued jobs remain durable for restart. Abrupt termination recovers through expiring leases and the safety barrier.

Original ministry templates, wording, fonts, mappings and handwritten reference/date blanks are unchanged by queuing. No document content is sent to a cloud converter. Desktop Word remains a prototype dependency with [Microsoft's documented unattended-automation limitations](https://learn.microsoft.com/en-us/office/client-developer/integration/considerations-unattended-automation-office-microsoft-365-for-unattended-rpa); queue reliability does not establish that this adapter is suitable for a ministry server.

## Verification

Run `npm.cmd run test:paper-jobs` against explicitly configured disposable `TEST_DB_*` credentials on an isolated nondefault loopback MySQL port. It covers bounded admission, duplicate reuse, multiple queue instances, lease recovery, three-attempt exhaustion, custom text-template conversion, revocation, transactional rollback and lock-loss fencing. The complete project suite also exercises normal document/leave issuance, audited ownership checks and UI navigation/authentication isolation.

See [load-testing.md](load-testing.md) for the real Word/k6 workload. Its result must account for all 35 accepted jobs, actual converter invocations, downloads, owner isolation and exact per-request file/audit/workflow/notification evidence. Read the measured report before drawing capacity conclusions.
