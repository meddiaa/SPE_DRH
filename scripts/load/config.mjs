import assert from "node:assert/strict";

function integerOption(value, name, minimum, maximum) {
  assert.ok(typeof value === "string" && /^\d+$/u.test(value), `${name} must be an explicit integer`);
  const parsed = Number(value);
  assert.ok(Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum,
    `${name} must be between ${minimum} and ${maximum}`);
  return parsed;
}

// Deliberately accepts only the supplied TEST_DB_* values and never reads .env.
export function loadDatabaseConfig(env = {}) {
  assert.equal(env.TEST_DB_HOST, "127.0.0.1", "TEST_DB_HOST must explicitly be 127.0.0.1");
  const port = integerOption(env.TEST_DB_PORT, "TEST_DB_PORT", 1025, 65535);
  assert.notEqual(port, 3306, "TEST_DB_PORT must not target normal MySQL port 3306");
  assert.ok(typeof env.TEST_DB_USER === "string" && env.TEST_DB_USER.trim(), "TEST_DB_USER is required");
  assert.equal(typeof env.TEST_DB_PASSWORD, "string", "TEST_DB_PASSWORD must be explicitly supplied");
  return { host: "127.0.0.1", port, user: env.TEST_DB_USER, password: env.TEST_DB_PASSWORD };
}

export function workloadConfig(env = {}) {
  return {
    browseDurationSeconds: integerOption(env.LOAD_BROWSE_SECONDS === undefined ? "15" : env.LOAD_BROWSE_SECONDS,
      "LOAD_BROWSE_SECONDS", 5, 60),
    soakDurationSeconds: integerOption(env.LOAD_SOAK_SECONDS === undefined ? "60" : env.LOAD_SOAK_SECONDS,
      "LOAD_SOAK_SECONDS", 30, 300),
    // The fixed phase matrix issues exactly 35 distinct PDF jobs.
    maxPdfJobs: integerOption(env.LOAD_PDF_JOBS === undefined ? "35" : env.LOAD_PDF_JOBS, "LOAD_PDF_JOBS", 35, 35),
    pdfWaitTimeoutSeconds: integerOption(env.LOAD_PDF_WAIT_SECONDS === undefined ? "420" : env.LOAD_PDF_WAIT_SECONDS,
      "LOAD_PDF_WAIT_SECONDS", 30, 420)
  };
}

export function safeFixtureBase(baseUrl) {
  const match = typeof baseUrl === "string" && /^http:\/\/127\.0\.0\.1:(\d+)\/?$/u.exec(baseUrl);
  assert.ok(match, "Fixture URL must be an explicit loopback HTTP origin without credentials or a path");
  const port = integerOption(match[1], "Fixture port", 1025, 65535);
  assert.ok(![3000, 3001, 3306].includes(port), "Fixture port must be isolated from normal portal and MySQL ports");
  return `http://127.0.0.1:${port}`;
}

export function summarizeSamples(samples) {
  assert.ok(Array.isArray(samples), "Latency samples must be an array");
  for (const value of samples) {
    assert.ok(typeof value === "number" && Number.isFinite(value) && value >= 0,
      "Latency samples must be finite nonnegative numbers");
  }
  const count = samples.length;
  if (!count) return { count: 0, minMs: null, p50Ms: null, p95Ms: null, maxMs: null };
  const sorted = [...samples].sort((a, b) => a - b);
  const round = value => Number(value.toFixed(1));
  // Nearest ranks keep observed latencies and avoid interpolation across outliers.
  return { count, minMs: round(sorted[0]), p50Ms: round(sorted[Math.ceil(count * 0.5) - 1]),
    p95Ms: round(sorted[Math.ceil(count * 0.95) - 1]), maxMs: round(sorted[count - 1]) };
}
