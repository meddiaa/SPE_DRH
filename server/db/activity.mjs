import { appendAudit } from "./audit.mjs";

const PAGE_SIZE = 25;

const hrEntityTypes = Object.freeze([
  "EMPLOYEE", "EMPLOYEE_LIST", "EMPLOYEE_PROFILE",
  "CAREER_EVENT", "EMPLOYEE_CAREER", "CAREER_OPTIONS", "CAREER_RECORD", "CAREER_RECORD_LIST",
  "CAREER_RECORDS", "CAREER_RECORD_HISTORY", "CAREER_REFERENCE_SNAPSHOTS", "CAREER_REFERENCE_SNAPSHOT", "CAREER_REGISTER_EXPORT", "CAREER_DOSSIER_PRINT",
  "DOCUMENT", "DOCUMENT_REQUEST", "DOCUMENT_REQUEST_LIST", "LEAVE_REQUEST", "LEAVE_REQUEST_LIST", "LEAVE_BALANCE"
]);

export async function listActivity(db, { role, userId, ip, page }) {
  if (role !== "hr" && role !== "admin") throw new TypeError("Unsupported activity viewer role");
  const types = role === "hr" ? hrEntityTypes : null;
  const typeFilter = types ? `AND a.entity_type IN (${types.map(() => "?").join(", ")})` : "";
  const params = types ? [...types] : [];
  const offset = (page - 1) * PAGE_SIZE;
  const [countRows] = await db.execute(`SELECT COUNT(*) AS total FROM audit_logs a
    WHERE a.entity_type IS NOT NULL AND a.entity_type NOT IN ('ACTIVITY_FEED', 'USER', 'ACCOUNT_APPLICATION')
      AND a.action_type NOT IN ('LOGIN', 'LOGOUT') ${typeFilter}`, params);
  const [rows] = await db.execute(`SELECT a.action_type, a.entity_type, a.entity_id, a.action_timestamp,
      COALESCE(p.display_name, '—') AS actor_display
    FROM audit_logs a LEFT JOIN user_profiles p ON p.user_id = a.user_id
    WHERE a.entity_type IS NOT NULL AND a.entity_type NOT IN ('ACTIVITY_FEED', 'USER', 'ACCOUNT_APPLICATION')
      AND a.action_type NOT IN ('LOGIN', 'LOGOUT') ${typeFilter}
    ORDER BY a.action_timestamp DESC, a.audit_id DESC LIMIT ${PAGE_SIZE} OFFSET ?`, [...params, offset]);
  const total = Number(countRows[0]?.total) || 0;
  const activity = rows.map(row => ({
    action: row.action_type,
    entityType: row.entity_type,
    entityId: row.entity_id === null ? null : String(row.entity_id),
    timestamp: row.action_timestamp instanceof Date ? row.action_timestamp.toISOString() : row.action_timestamp,
    actor: row.actor_display
  }));
  await appendAudit(db, { userId, action: "READ", entityType: "ACTIVITY_FEED", ip,
    description: "Activity feed read", newValues: { page, results: activity.length } });
  return { activity, page, pageSize: PAGE_SIZE, total, pageCount: Math.ceil(total / PAGE_SIZE) };
}
