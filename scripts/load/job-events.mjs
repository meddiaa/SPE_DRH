export const PDF_JOB_EVENT_PREFIX = "PDF_LOAD_JOB_EVENT:";

const validKinds = new Set(["document", "leave"]);
const validStatuses = new Set(["queued", "running", "retrying", "succeeded", "failed"]);
const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/u.test(value);
const requestKey = value => `${value.kind}:${value.requestId ?? value.id}`;
const validTime = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const exactKeys = (value, expected) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));

function validAccepted(value) {
  return exactKeys(value, ["event", "id", "requestId", "kind", "status", "attempts"]) &&
    value.event === "accepted" && validId(value.id) && Number.isSafeInteger(value.requestId) && value.requestId > 0 &&
    validKinds.has(value.kind) && validStatuses.has(value.status) && Number.isInteger(value.attempts) &&
    value.attempts >= 0 && value.attempts <= 3 &&
    (value.status === "queued" ? value.attempts === 0 : value.attempts >= 1);
}

function validTerminal(value) {
  return exactKeys(value, ["event", "id", "requestId", "kind", "status", "attempts", "startedAt", "completedAt"]) &&
    value.event === "terminal" && validId(value.id) && Number.isSafeInteger(value.requestId) && value.requestId > 0 &&
    validKinds.has(value.kind) && ["succeeded", "failed"].includes(value.status) && Number.isInteger(value.attempts) &&
    value.attempts >= 1 && value.attempts <= 3 && validTime(value.startedAt) && validTime(value.completedAt);
}

export function parsePdfJobEvents(output, expectedJobs) {
  const failures = new Set();
  const acceptedPdfJobs = [], terminalPdfJobs = [];
  const acceptedByRequest = new Map(), terminalByRequest = new Map();
  const seenIds = new Map();
  const expected = new Map();
  if (typeof output !== "string" || !Array.isArray(expectedJobs) || !expectedJobs.length ||
      expectedJobs.some(job => !Number.isSafeInteger(job?.id) || job.id < 1 || !validKinds.has(job.kind)) ||
      expectedJobs.some(job => expected.has(requestKey(job)))) {
    return { valid: false, failures: ["expected-job-set"], acceptedPdfJobs, terminalPdfJobs };
  }
  for (const job of expectedJobs) expected.set(requestKey(job), job);

  for (const line of output.split(/\r?\n/u)) {
    const marker = line.indexOf(PDF_JOB_EVENT_PREFIX);
    if (marker < 0) continue;
    const json = line.slice(marker + PDF_JOB_EVENT_PREFIX.length).trim();
    let value;
    try { value = JSON.parse(json); }
    catch { failures.add("event-json"); continue; }
    const shapeValid = value?.event === "accepted" ? validAccepted(value) :
      value?.event === "terminal" ? validTerminal(value) : false;
    if (!shapeValid) { failures.add("event-shape"); continue; }
    const key = requestKey(value);
    if (!expected.has(key)) { failures.add("unexpected-request"); continue; }
    if (seenIds.has(value.id) && seenIds.get(value.id) !== key) {
      failures.add("event-identity");
      continue;
    }
    if (acceptedByRequest.has(key) && value.event === "accepted" ||
        terminalByRequest.has(key) && value.event === "terminal") {
      failures.add("duplicate-event");
      continue;
    }
    seenIds.set(value.id, key);
    const { event, ...job } = value;
    if (event === "accepted") {
      acceptedByRequest.set(key, job);
      acceptedPdfJobs.push(job);
    } else {
      terminalByRequest.set(key, job);
      terminalPdfJobs.push(job);
    }
  }

  for (const key of expected.keys()) {
    const accepted = acceptedByRequest.get(key), terminal = terminalByRequest.get(key);
    if (!accepted || !terminal) failures.add("missing-event");
    if (accepted && terminal && (accepted.id !== terminal.id || accepted.kind !== terminal.kind ||
        accepted.requestId !== terminal.requestId)) failures.add("event-identity");
  }
  return { valid: failures.size === 0, failures: [...failures], acceptedPdfJobs, terminalPdfJobs };
}
