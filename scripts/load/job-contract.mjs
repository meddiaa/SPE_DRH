const statuses = new Set(["queued", "running", "retrying", "succeeded", "failed"]);
const validJobId = value => (Number.isSafeInteger(value) && value > 0) ||
  (typeof value === "string" && /^[1-9]\d*$/u.test(value));

function validTimestamp(value) {
  return value === null || value === undefined ||
    (typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value)));
}

export function validPaperJobResponse(httpStatus, body, expected = {}) {
  const job = body?.job;
  const expectedHttpStatus = expected.admission === true ? 202 : 200;
  if (httpStatus !== expectedHttpStatus || !job || !validJobId(job.id) ||
      !Number.isSafeInteger(job.requestId) || job.requestId < 1 || !["document", "leave"].includes(job.kind) ||
      !statuses.has(job.status) || !Number.isInteger(job.attempts) || job.attempts < 0 || job.attempts > 3 ||
      !validTimestamp(job.createdAt) || !validTimestamp(job.updatedAt) || !job.createdAt || !job.updatedAt ||
      !validTimestamp(job.startedAt) || !validTimestamp(job.completedAt)) return false;
  if (expected.requestId !== undefined && job.requestId !== expected.requestId) return false;
  if (expected.kind !== undefined && job.kind !== expected.kind) return false;
  if (expected.id !== undefined && job.id !== expected.id) return false;
  if (job.status === "queued" && job.attempts !== 0) return false;
  if (["running", "retrying", "succeeded", "failed"].includes(job.status) && job.attempts < 1) return false;
  if (["succeeded", "failed"].includes(job.status) && !job.completedAt) return false;
  return true;
}
