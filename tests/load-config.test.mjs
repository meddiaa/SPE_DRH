import assert from "node:assert/strict";
import test from "node:test";

import { loadDatabaseConfig, workloadConfig, safeFixtureBase, summarizeSamples } from "../scripts/load/config.mjs";
const database = { TEST_DB_HOST: "127.0.0.1", TEST_DB_PORT: "13316", TEST_DB_USER: "synthetic", TEST_DB_PASSWORD: "" };

test("load database accepts explicit disposable loopback credentials without changing them", () => {
  const env = { ...database, TEST_DB_PASSWORD: "synthetic-password", DB_USER: "normal-user", DB_PASSWORD: "normal-password" };
  assert.deepEqual(loadDatabaseConfig(env), {
    host: "127.0.0.1", port: 13316, user: "synthetic", password: "synthetic-password"
  });
  assert.equal(loadDatabaseConfig(database).password, "");
  assert.equal(env.DB_USER, "normal-user");
});

test("load database requires explicit TEST credentials and never falls back to portal settings", () => {
  for (const key of Object.keys(database)) {
    const env = { ...database, DB_HOST: "127.0.0.1", DB_PORT: "13316", DB_USER: "normal-user", DB_PASSWORD: "normal-password" };
    delete env[key];
    assert.throws(() => loadDatabaseConfig(env), /TEST_DB/u, key);
  }
  for (const user of ["", "   ", null]) assert.throws(() => loadDatabaseConfig({ ...database, TEST_DB_USER: user }));
  assert.throws(() => loadDatabaseConfig({ ...database, TEST_DB_PASSWORD: null }));
});

test("load database rejects normal MySQL ports, remote hosts and malformed ports", () => {
  for (const host of ["localhost", "0.0.0.0", "192.0.2.1", "::1", "127.0.0.2"]) {
    assert.throws(() => loadDatabaseConfig({ ...database, TEST_DB_HOST: host }));
  }
  for (const port of ["3306", "1024", "65536", "", "13316.5", "1e4", " 13316 ", "not-a-port"]) {
    assert.throws(() => loadDatabaseConfig({ ...database, TEST_DB_PORT: port }), undefined, port);
  }
  assert.equal(loadDatabaseConfig({ ...database, TEST_DB_PORT: "1025" }).port, 1025);
  assert.equal(loadDatabaseConfig({ ...database, TEST_DB_PORT: "65535" }).port, 65535);
});

test("workload defaults provide a short bounded run", () => {
  assert.deepEqual(workloadConfig({}), { browseDurationSeconds: 15, soakDurationSeconds: 60, maxPdfJobs: 35,
    pdfWaitTimeoutSeconds: 420 });
});

test("workload accepts bounded durations with the fixed 35-job phase matrix", () => {
  assert.deepEqual(workloadConfig({ LOAD_BROWSE_SECONDS: "5", LOAD_SOAK_SECONDS: "30", LOAD_PDF_JOBS: "35" }),
    { browseDurationSeconds: 5, soakDurationSeconds: 30, maxPdfJobs: 35, pdfWaitTimeoutSeconds: 420 });
  assert.deepEqual(workloadConfig({ LOAD_BROWSE_SECONDS: "60", LOAD_SOAK_SECONDS: "300", LOAD_PDF_JOBS: "35" }),
    { browseDurationSeconds: 60, soakDurationSeconds: 300, maxPdfJobs: 35, pdfWaitTimeoutSeconds: 420 });
  assert.equal(workloadConfig({ LOAD_PDF_WAIT_SECONDS: "30" }).pdfWaitTimeoutSeconds, 30);
  assert.equal(workloadConfig({ LOAD_PDF_WAIT_SECONDS: "420" }).pdfWaitTimeoutSeconds, 420);
});

test("workload rejects unbounded or malformed options instead of silently defaulting", () => {
  for (const [key, invalid] of [
    ["LOAD_BROWSE_SECONDS", ["4", "61"]], ["LOAD_SOAK_SECONDS", ["29", "301"]],
    ["LOAD_PDF_JOBS", ["34", "36", "50", "51"]], ["LOAD_PDF_WAIT_SECONDS", ["29", "421"]]
  ]) {
    for (const value of [...invalid, "", "1.5", "Infinity", "1e2", " 30 ", null]) {
      assert.throws(() => workloadConfig({ [key]: value }), undefined, `${key}=${value}`);
    }
  }
});

test("fixture bases accept only an isolated loopback HTTP origin", () => {
  assert.equal(safeFixtureBase("http://127.0.0.1:49152"), "http://127.0.0.1:49152");
  assert.equal(safeFixtureBase("http://127.0.0.1:49152/"), "http://127.0.0.1:49152");
  for (const base of ["http://127.0.0.1:3000", "http://127.0.0.1:3001", "http://127.0.0.1:3306", "http://localhost:49152",
    "http://192.0.2.1:49152", "http://127.0.0.1", "https://127.0.0.1:49152", "http://127.0.0.1:80",
    "http://user:password@127.0.0.1:49152", "http://127.0.0.1:49152/api", "http://127.0.0.1:49152?x=1",
    "http://127.0.0.1:49152#x", "http://2130706433:49152", " http://127.0.0.1:49152", "http://127.0.0.1:65536", null]) {
    assert.throws(() => safeFixtureBase(base), undefined, String(base));
  }
});

test("sample summaries use nearest ranks, round milliseconds and preserve input order", () => {
  const samples = [10.04, 2.26, 1.11, 4.45, 3.36];
  assert.deepEqual(summarizeSamples(samples), { count: 5, minMs: 1.1, p50Ms: 3.4, p95Ms: 10, maxMs: 10 });
  assert.deepEqual(samples, [10.04, 2.26, 1.11, 4.45, 3.36]);
  assert.deepEqual(summarizeSamples([0]), { count: 1, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 });
  assert.deepEqual(summarizeSamples(Array.from({ length: 100 }, (_, i) => 100 - i)),
    { count: 100, minMs: 1, p50Ms: 50, p95Ms: 95, maxMs: 100 });
});

test("sample summaries distinguish absent samples and reject invalid measurements", () => {
  assert.deepEqual(summarizeSamples([]), { count: 0, minMs: null, p50Ms: null, p95Ms: null, maxMs: null });
  for (const samples of [null, {}, "1", [NaN], [Infinity], [-1], ["1"], [undefined], Array(1)]) {
    assert.throws(() => summarizeSamples(samples));
  }
});
