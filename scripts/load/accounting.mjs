const validKinds = new Set(["document", "leave"]);
const requestKey = value => `${value.kind}:${value.requestId ?? value.id}`;
const validJobId = value => (Number.isSafeInteger(value) && value > 0) ||
  (typeof value === "string" && /^[1-9]\d*$/u.test(value));
const exactSet = (values, expected) => values.length === expected.length &&
  new Set(values).size === values.length && expected.every(value => values.includes(value));

function expectedJobsValid(jobs) {
  return Array.isArray(jobs) && jobs.length === 35 && jobs.every(job => Number.isSafeInteger(job?.id) && job.id > 0 &&
    validKinds.has(job.kind)) && new Set(jobs.map(requestKey)).size === jobs.length;
}

export function pdfLoadAccounting({ expectedJobs, acceptedJobs, completedJobs, conversions, jobEvidence, integrity } = {}) {
  const failures = [];
  if (!expectedJobsValid(expectedJobs)) return ["expected-job-set"];
  const expectedIds = expectedJobs.map(requestKey);
  const acceptedValid = Array.isArray(acceptedJobs) && acceptedJobs.every(job => validJobId(job?.id) &&
    Number.isSafeInteger(job?.requestId) && validKinds.has(job.kind) && ["queued", "running", "retrying", "succeeded", "failed"].includes(job.status) &&
    expectedJobs.some(expected => expected.id === job.requestId && expected.kind === job.kind));
  const acceptedRequestIds = acceptedValid ? acceptedJobs.map(requestKey) : [];
  if (!acceptedValid || !exactSet(acceptedRequestIds, expectedIds) ||
      new Set(acceptedJobs.map(job => job.id)).size !== acceptedJobs.length) failures.push("accepted-job-set");

  const acceptedByRequest = new Map((Array.isArray(acceptedJobs) ? acceptedJobs : [])
    .filter(job => job && typeof job === "object").map(job => [requestKey(job), job]));
  const completedValid = Array.isArray(completedJobs) && completedJobs.every(job => {
    const accepted = job && acceptedByRequest.get(requestKey(job));
    return accepted && job.id === accepted.id && job.kind === accepted.kind && job.status === "succeeded" &&
      Number.isInteger(job.attempts) && job.attempts >= 1 && job.attempts <= 3;
  });
  const completedRequestIds = completedValid ? completedJobs.map(requestKey) : [];
  if (!completedValid || !exactSet(completedRequestIds, expectedIds) ||
      new Set(Array.isArray(completedJobs) ? completedJobs.map(job => job?.id) : []).size !== (completedJobs || []).length) {
    failures.push("completed-job-set");
  }

  const conversionsValid = Array.isArray(conversions) && conversions.every(sample => Number.isSafeInteger(sample?.requestId) &&
    expectedIds.includes(requestKey(sample)) && typeof sample.outcome === "string" && sample.outcome.length > 0);
  const samplesByRequest = new Map();
  for (const sample of Array.isArray(conversions) ? conversions : []) {
    const rows = samplesByRequest.get(requestKey(sample)) || [];
    rows.push(sample);
    samplesByRequest.set(requestKey(sample), rows);
  }
  const conversionsAccounted = conversionsValid && completedValid && completedJobs.every(job => {
    const samples = samplesByRequest.get(requestKey(job)) || [];
    return samples.length === job.attempts && samples.filter(sample => sample.outcome === "success").length === 1 &&
      samples.every(sample => sample.outcome === "success" || sample.outcome.startsWith("WORD_PDF_"));
  }) && [...samplesByRequest.keys()].every(requestId => completedRequestIds.includes(requestId));
  if (!conversionsAccounted) failures.push("conversion-attempts");

  const evidenceValid = Array.isArray(jobEvidence) && jobEvidence.length === expectedJobs.length &&
    jobEvidence.every(row => Number.isSafeInteger(row?.requestId) && expectedIds.includes(requestKey(row)) &&
      ["files", "issueEvents", "issueAudits", "notifications", "ownerNotifications"].every(key => row[key] === 1)) &&
    new Set(jobEvidence.map(requestKey)).size === expectedIds.length;
  if (!evidenceValid) failures.push("job-evidence");

  const totals = { issuedRequests: 35, files: 35, issueEvents: 35, issueAudits: 35, notifications: 35 };
  if (!integrity || Object.entries(totals).some(([key, expected]) => integrity[key] !== expected) ||
      !Number.isSafeInteger(integrity?.audits) || integrity.audits < integrity.issueAudits ||
      integrity.audits !== integrity.auditEvidence) failures.push("integrity-counts");
  return failures;
}
