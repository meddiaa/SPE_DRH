import { paperJobDto } from "../lib/paper-job-contract.mjs";

export async function paperJobsForRequests(db, kind, requestIds) {
  if (!requestIds.length) return new Map();
  const placeholders = requestIds.map(() => "?").join(",");
  const [rows] = await db.execute(`SELECT job_id, kind, request_id, status, attempts, created_at, updated_at,
    started_at, completed_at FROM paper_jobs WHERE kind = ? AND request_id IN (${placeholders})`,
  [kind, ...requestIds]);
  return new Map(rows.map(row => [Number(row.request_id), paperJobDto(row)]));
}
