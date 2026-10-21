# Local workflow and real PDF load tests

## What these commands measure

- `npm.cmd run test:load`: the existing native Node workload. It checks concurrent reads/writes, overload/recovery, retries, login bursts and audit evidence. **It substitutes a converter and does not benchmark Word.**
- `npm.cmd run test:load:pdf`: local k6 traffic against a newly created synthetic portal, using the **real installed Microsoft Word converter**, protected storage and actual authenticated APIs.
- `npm.cmd run test:load:config`: pure tests for target isolation, bounded configuration, percentile summaries and HTTP/converter accounting. These also run before the normal project suite; they need no database, k6 or Word.

Results from the 21 October run are explained in [the performance report](reviews/2026-10-21-real-pdf-load.md). They describe this workstation, not an approved ministry capacity rating.

The later [durable queue verification](reviews/2026-10-21-durable-pdf-queue.md) records the queue-enabled run: 35/35 papers issued, all burst admissions accepted and every generated PDF inspected.

## Safety boundaries

The launcher never reads `.env`. It requires explicit `TEST_DB_*` values for **127.0.0.1 on a nondefault MySQL port**; port 3306 and remote hosts are rejected. It creates a random `spe_drh_pdf_load_<random>` schema, applies existing migrations to that schema, creates synthetic identities, and removes the schema afterward. It never connects to the normal website or its personnel schema.

The test portal binds a random loopback port. k6 refuses ports 3000/3001/3306 and any other host. The child process receives a restricted environment and an empty controlled k6 configuration; cloud output, inherited proxies/debug/output settings and usage reporting are not enabled. Sessions/temporary PDFs are kept under a private temporary directory (restricted Windows ACL or mode 0600) and removed after the run. Reports contain metrics/counts, not credentials or personnel payloads. Original templates and application queue settings remain unchanged.

Use a separately initialized disposable MySQL instance with an account permitted to create/drop its test schemas and create the migration triggers. The launcher does **not** start MySQL, grant privileges or modify normal database permissions. Do not point it at a ministry personnel database even if that database listens on a different port.

## Prerequisites

1. Project Node dependencies installed and the supported Node runtime available.
2. A local k6 executable; pass its path using `K6_PATH` or install it on `PATH`. The measured run used the official Windows k6 v2.3.0 release with its published SHA-256 verified. [Official local execution documentation](https://grafana.com/docs/k6/latest/get-started/running-k6/).
3. Windows with the existing Microsoft Word installation, local document fonts and current runtime templates. The load test uses the same adapter as the portal.
4. Python with `pypdf`, used only by the load tooling to parse generated PDFs and verify synthetic name fields. Set `LOAD_PYTHON` if its executable is not named `python`. It is not an application runtime dependency. The inspector explicitly decodes its input as UTF-8 so Windows pipe encodings cannot invalidate Arabic checks.
5. The dedicated disposable MySQL server described above. Keep the ordinary portal and all real records separate.

## Run

From the repository directory, configure the dedicated test connection locally. The following credential prompt avoids putting the password directly in a command/history entry:

```powershell
$env:TEST_DB_HOST = '127.0.0.1'
$env:TEST_DB_PORT = '64140' # only if this is your dedicated disposable instance
$loadDbCredential = Get-Credential -Message 'Disposable MySQL test account'
$env:TEST_DB_USER = $loadDbCredential.UserName
$env:TEST_DB_PASSWORD = $loadDbCredential.GetNetworkCredential().Password
$env:K6_PATH = 'C:\Tools\k6\k6.exe'
$env:LOAD_REPORT = Join-Path $PWD ('docs\reviews\local-pdf-load-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')

try {
  npm.cmd run test:load:config
  npm.cmd run test:load:pdf
} finally {
  Remove-Item Env:\TEST_DB_PASSWORD -ErrorAction SilentlyContinue
  $loadDbCredential = $null
}
```

An existing report file is never overwritten. The default output is a uniquely named JSON file under `docs/reviews`. Do not commit arbitrary local exports/PDF samples. Reports should be reviewed for their intended synthetic scope before sharing.

Optional settings:

| Setting | Meaning |
| --- | --- |
| `LOAD_BROWSE_SECONDS` | Duration of each 10/25/50/100-VU phase: default 15 seconds, permitted 5–60 |
| `LOAD_SOAK_SECONDS` | Final 25-VU read stability phase: default 60 seconds, permitted 30–300 |
| `LOAD_PDF_JOBS` | Must be 35 if set; the fixed model/burst/mixed matrix uses 35 distinct approved requests |
| `LOAD_MYSQL_PID` | Optional disposable MySQL process ID for read-only Windows resource sampling; never used to stop MySQL |
| `LOAD_PYTHON` | Python executable for PDF inspection |
| `LOAD_REPORT` | New JSON report path |

Increasing the durations is a workload change and produces new measurements. The default run takes several minutes because the real converter processes files serially. Do not run the full Word integration suite at the same time as this benchmark.

## Workload matrix

The fixture contains 100 synthetic employee accounts with linked civil, initial and current career records, plus admin/RH sessions. Sessions are pre-created; this command does not time password verification. The separate native load command covers login bursts.

1. **Normal reads:** 10, 25, 50 and 100 virtual users, each reading an endpoint then pausing 0.5–1 second. Endpoints rotate through own profile, document/leave lists, notifications, RH directory/register/dossier, and admin activity. These VUs are API actors, not 100 full browser tabs.
2. **Writes:** 20 iterations with 10 workers. Each iteration submits one document/leave request, corrects one distinct current career record and creates an admin document type with text: 60 writes total. Version checks and mutation authorization remain server-enforced; k6 sends the action payloads with permissions/CSRF. It does not click browser confirmation dialogs.
3. **Sequential PDFs:** 15 different models: the 12 usable supplied Word models and custom Arabic/French/English text templates. Generic exceptional leave is deliberately excluded because its source is unfinished. Medical/provisional references are synthetic, not approved legal values.
4. **Bursts:** one burst each of 2, 5 and 10 **different** approved requests. Each POST must promptly return a durable 202 job, then authenticated polling must observe successful completion. Word runs one conversion at a time; queued requests must not be rejected merely because it is occupied.
5. **Mixed load:** 20 browsing VUs, 20 additional three-write iterations and three sequential real PDF jobs run concurrently. Career edits target separate employees so they do not deliberately invalidate a PDF snapshot.
6. **Stability:** 25 browsing VUs for 60 seconds by default. This is a short read stability check, not a day-long mixed-workload soak.
7. **Reconciliation:** verify all 35 accepted jobs, including their identity, total attempts and final states. Any explicit recovery is recorded and leaves the workload failed; it cannot conceal missing or rejected admission. Automatic worker retries remain bounded at three total attempts.
8. **Output checks:** owner and wrong-employee downloads, protected storage/checksum/recipient/request-specific audit checks, PDF parsing and synthetic identity extraction. Then time 100 downloads at concurrency 10, independently from conversion.

## Gates and interpretation

- Normal reads/career saves/catalog creation use a provisional p95 target below 2 seconds, with functional checks and a normal-operation error rate below 1%. These are test targets, not DRH-approved service levels.
- All planned PDF attempts and write iterations must complete. Missing/dropped work cannot be repaired silently by the reconciliation phase.
- Every planned issuance must be admitted with 202 and reach success. HTTP admission failures, terminal generation failures, incorrect bytes/identity, wrong ownership or inconsistent persistence fail verification. Real converter invocations reconcile with the job's attempt count using both request kind and ID, since leave/document ID sequences may overlap.
- The report separates enqueue latency, queue wait, real conversion duration and end-to-end completion. Safe metadata events emitted by k6 virtual users are parsed in the parent process; VU-local arrays cannot be used to collect a global result. Malformed, missing, duplicate or unexpected events fail the workload gate.
- Stored file checksum and owner, per-request issuance audit/event, notification recipient and audit outbox are checked. Before retry, an unissued request must have no issued evidence; aggregate file/event counts also reject orphan artifacts.
- `complete` is true only after execution, workload gates, converter/identity checks and resource cleanup succeed. Inspect individual phase success/busy counts even when the whole run completes.
- Node event-loop/CPU/RSS measurements are per phase. The optional Windows sampler measures portal/database/new Word working sets every 250 ms, excluding Word processes already open at sampler startup. It can miss short-lived processes or final CPU increments and cannot distinguish a new unrelated Word process.
- JSON metrics include empty tagged series for operations not exercised in a phase. Their zero p95 is not a measured zero-latency operation.

## Follow-up

Repeat on approved test infrastructure resembling the ministry server, using representative record counts, storage, fonts, document sizes and expected request rates. Measure longer stability periods and repeated issuance bursts. The current harness intentionally remains loopback-only; it does not authorize opening the development portal to a network or uploading ministry data to an external test service.

Desktop Word automation remains a prototype conversion dependency. Microsoft documents unattended server automation limitations; increasing Node or database capacity alone does not establish greater PDF throughput. [Microsoft guidance](https://support.microsoft.com/en-gb/visio/considerations-for-server-side-automation-of-office).
