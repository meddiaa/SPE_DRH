const iso = value => value instanceof Date ? value.toISOString() : value ? new Date(value).toISOString() : null;

export function paperJobDto(row) {
  if (!row) return null;
  return {
    id: String(row.job_id),
    status: row.status,
    requestId: Number(row.request_id),
    kind: row.kind,
    attempts: Number(row.attempts),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at)
  };
}
