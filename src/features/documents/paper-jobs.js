import { apiRequest } from "../../api/request.js";
import { button, h } from "../../ui/components.js";
import { t } from "../../shared/i18n.js";

const statuses = new Set(["queued", "running", "retrying", "succeeded", "failed"]);
const activeStatuses = new Set(["queued", "running", "retrying"]);
const terminalStatuses = new Set(["succeeded", "failed"]);

export const paperJobKey = (kind, requestId) => `${kind}:${requestId}`;
export const isPaperJobActive = job => activeStatuses.has(job?.status);

export function safePaperJob(job, kind, requestId) {
  if (!job || !["document", "leave"].includes(kind) || !statuses.has(job.status) ||
      String(job.requestId) !== String(requestId) || job.kind !== kind ||
      !["string", "number"].includes(typeof job.id) || String(job.id).length === 0) return null;
  const safeTimestamp = value => typeof value === "string" ? value : null;
  return {
    id: String(job.id), requestId, kind, status: job.status,
    attempts: Number.isSafeInteger(job.attempts) && job.attempts >= 0 ? job.attempts : 0,
    createdAt: safeTimestamp(job.createdAt), updatedAt: safeTimestamp(job.updatedAt),
    startedAt: safeTimestamp(job.startedAt), completedAt: safeTimestamp(job.completedAt)
  };
}

function pause(milliseconds, signal) {
  return new Promise(resolve => {
    let timer;
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    if (signal?.aborted) { finish(); return; }
    timer = setTimeout(finish, milliseconds);
    signal?.addEventListener("abort", finish, { once: true });
  });
}

export async function pollPaperJob(initialJob, { signal, isCurrent, onUpdate, delay = pause,
  intervalMs = 1500, maxPolls = 80, request = apiRequest } = {}) {
  let currentJob = initialJob;
  for (let poll = 0; poll < maxPolls && isPaperJobActive(currentJob); poll += 1) {
    await delay(intervalMs, signal);
    if (signal?.aborted || !isCurrent()) return null;
    let result;
    try {
      result = await request(`/api/paper-jobs/${encodeURIComponent(currentJob.id)}`, { signal });
    } catch {
      currentJob = { ...currentJob, pollError: true };
      onUpdate(currentJob);
      continue;
    }
    if (signal?.aborted || !isCurrent()) return null;
    const nextJob = safePaperJob(result?.body?.job, currentJob.kind, currentJob.requestId);
    if (!result?.ok || !nextJob || nextJob.id !== currentJob.id) {
      currentJob = { ...currentJob, pollError: true };
      onUpdate(currentJob);
      continue;
    }
    currentJob = { ...nextJob, pollError: false };
    onUpdate(currentJob);
    if (terminalStatuses.has(currentJob.status)) return currentJob;
  }
  if (isPaperJobActive(currentJob) && !signal?.aborted && isCurrent()) {
    currentJob = { ...currentJob, pollingTimedOut: true };
    onUpdate(currentJob);
  }
  return currentJob;
}

export function paperJobMessage(state, kind, request, complete) {
  const job = state.paperJobs?.[paperJobKey(kind, request.id)] ||
    safePaperJob(request.generationJob, kind, request.id);
  if (!job) return "";
  const messageKey = job.pollError ? "paperJobStatusUnavailable" : job.detailUnavailable ? "paperJobDetailUnavailable" :
    job.pollingTimedOut ? "paperJobStillProcessing" : job.status === "queued" ? "paperJobQueued" : job.status === "running" ? "paperJobRunning" :
      job.status === "retrying" ? "paperJobRetrying" : job.status === "failed" ? "paperJobFailed" :
        complete ? "paperJobSucceeded" : "paperJobSucceededRefreshing";
  const alert = job.status === "failed" || job.pollError;
  const needsCheck = job.pollingTimedOut || job.detailUnavailable;
  return `<p class="${alert ? "form-error" : "notice"}" role="${alert ? "alert" : "status"}">${t(state.lang, messageKey)}${needsCheck ? ` ${button(t(state.lang, "paperJobCheckStatus"), "check-paper-job", "secondary", `data-kind="${kind}" data-id="${h(request.id)}"`)}` : ""}</p>`;
}
