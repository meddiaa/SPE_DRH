import { appendAudit } from "./audit.mjs";

const PAGE_SIZE = 25;

const hrEntityTypes = Object.freeze([
  "EMPLOYEE", "EMPLOYEE_LIST", "EMPLOYEE_PROFILE",
  "CAREER_EVENT", "EMPLOYEE_CAREER", "CAREER_OPTIONS", "CAREER_RECORD", "CAREER_RECORD_LIST",
  "CAREER_RECORDS", "CAREER_RECORD_HISTORY", "CAREER_REFERENCE_SNAPSHOTS", "CAREER_REFERENCE_SNAPSHOT", "CAREER_REGISTER_EXPORT", "CAREER_DOSSIER_PRINT",
  "CAREER_HISTORY", "CAREER_HISTORY_REVISIONS",
  "CAREER_SUPPLEMENT", "CAREER_SUPPLEMENT_LIST", "CAREER_SUPPLEMENT_REVISIONS", "CAREER_SUPPLEMENT_REFERENCES",
  "DOCUMENT", "DOCUMENT_REQUEST", "DOCUMENT_REQUEST_LIST", "LEAVE_REQUEST", "LEAVE_REQUEST_LIST", "LEAVE_BALANCE"
]);

function algiersMidnightUtc(date, followingDay = false) {
  const localDateOffset = followingDay ? 86_400_000 : 0;
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + localDateOffset - 3_600_000)
    .toISOString().slice(0, 19).replace("T", " ");
}

function activityWhere(role, filters) {
  // The admin feed retains account and authentication lifecycle records; HR is scoped below.
  const clauses = ["a.entity_type IS NOT NULL", "a.entity_type <> 'ACTIVITY_FEED'"];
  const params = [];
  if (role === "hr") {
    clauses.push(`a.entity_type IN (${hrEntityTypes.map(() => "?").join(", ")})`);
    params.push(...hrEntityTypes);
    clauses.push("a.action_type NOT IN ('LOGIN', 'LOGOUT')");
  }
  if (filters.q) {
    const term = `%${filters.q.replace(/[!%_]/gu, char => `!${char}`)}%`;
    const actorClause = role === "admin" ? " OR u.username LIKE ? ESCAPE '!'" : "";
    clauses.push(`(a.action_type LIKE ? ESCAPE '!' OR a.entity_type LIKE ? ESCAPE '!' OR CAST(a.entity_id AS CHAR) LIKE ? ESCAPE '!' OR p.display_name LIKE ? ESCAPE '!'${actorClause})`);
    params.push(term, term, term, term);
    if (role === "admin") params.push(term);
  }
  if (filters.action) { clauses.push("a.action_type = ?"); params.push(filters.action); }
  if (filters.status) { clauses.push("a.action_status = ?"); params.push(filters.status); }
  if (filters.from) { clauses.push("a.action_timestamp >= ?"); params.push(algiersMidnightUtc(filters.from)); }
  if (filters.to) { clauses.push("a.action_timestamp < ?"); params.push(algiersMidnightUtc(filters.to, true)); }
  return { sql: clauses.join(" AND "), params };
}

export async function listActivity(db, { role, userId, ip, page, filters = {} }) {
  if (role !== "hr" && role !== "admin") throw new TypeError("Unsupported activity viewer role");
  const where = activityWhere(role, filters);
  const offset = (page - 1) * PAGE_SIZE;
  const userJoin = role === "admin" ? "LEFT JOIN users u ON u.user_id = a.user_id" : "";
  const [countRows] = await db.execute(`SELECT COUNT(*) AS total FROM audit_logs a
    LEFT JOIN user_profiles p ON p.user_id = a.user_id ${userJoin}
    WHERE ${where.sql}`, where.params);
  const [rows] = await db.execute(`SELECT a.action_type, a.entity_type, a.entity_id, a.action_timestamp,
      a.action_status, a.user_id AS actor_id, COALESCE(p.display_name, 'System / unavailable') AS actor_display,
      ${role === "admin" ? "u.username AS actor_username" : "NULL AS actor_username"}
    FROM audit_logs a LEFT JOIN user_profiles p ON p.user_id = a.user_id ${userJoin}
    WHERE ${where.sql}
    ORDER BY a.action_timestamp DESC, a.audit_id DESC LIMIT ? OFFSET ?`, [...where.params, PAGE_SIZE, offset]);
  const total = Number(countRows[0]?.total) || 0;
  const activity = rows.map(row => ({
    action: row.action_type,
    entityType: row.entity_type,
    entityId: row.entity_id === null ? null : String(row.entity_id),
    timestamp: row.action_timestamp instanceof Date ? row.action_timestamp.toISOString() : row.action_timestamp,
    actor: row.actor_display,
    actorId: row.actor_id === null ? null : String(row.actor_id),
    ...(role === "admin" && row.actor_username ? { actorUsername: row.actor_username } : {}),
    outcome: row.action_status || "SUCCESS"
  }));
  await appendAudit(db, { userId, action: "READ", entityType: "ACTIVITY_FEED", ip,
    description: "Activity feed read", newValues: { page, results: activity.length } });
  return { activity, page, pageSize: PAGE_SIZE, total, pageCount: Math.ceil(total / PAGE_SIZE) };
}
