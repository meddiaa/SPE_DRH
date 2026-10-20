import { appendAudit } from "./audit.mjs";

export async function notifyPaperReady(db, { employeeId, entityType, entityId, userId, ip }) {
  if (!["DOCUMENT_REQUEST", "LEAVE_REQUEST"].includes(entityType)) {
    throw new TypeError("Paper notification entity type is invalid");
  }
  const [existing] = await db.execute(`SELECT notification_id FROM paper_notifications
    WHERE entity_type = ? AND entity_id = ? AND kind = 'PAPER_READY' FOR UPDATE`, [entityType, entityId]);
  if (existing.length) return { id: Number(existing[0].notification_id), created: false };
  const [inserted] = await db.execute(`INSERT INTO paper_notifications
    (employee_id, kind, entity_type, entity_id) VALUES (?, 'PAPER_READY', ?, ?)`, [employeeId, entityType, entityId]);
  await appendAudit(db, { userId, action: "CREATE", entityType: "PAPER_NOTIFICATION",
    entityId: inserted.insertId, ip, description: "Paper-ready notification created",
    newValues: { kind: "PAPER_READY", entityType, entityId } });
  return { id: Number(inserted.insertId), created: true };
}

export async function listPaperNotifications(db, employeeId) {
  const [notifications] = await db.execute(`SELECT notification_id, kind, entity_type, entity_id, created_at, read_at
    FROM paper_notifications WHERE employee_id = ?
    ORDER BY created_at DESC, notification_id DESC LIMIT 100`, [employeeId]);
  const [counts] = await db.execute(`SELECT COUNT(*) AS unread_count FROM paper_notifications
    WHERE employee_id = ? AND read_at IS NULL`, [employeeId]);
  return { notifications: notifications.map(mapNotification),
  unreadCount: Number(counts[0].unread_count) };
}

export async function markPaperNotificationRead(db, { id, employeeId, userId, ip, authorize }) {
  if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
  const [rows] = await db.execute(`SELECT notification_id, kind, entity_type, entity_id, created_at, read_at
    FROM paper_notifications WHERE notification_id = ? AND employee_id = ? FOR UPDATE`, [id, employeeId]);
  const row = rows[0];
  if (!row) return null;
  if (!row.read_at) {
    await db.execute("UPDATE paper_notifications SET read_at = UTC_TIMESTAMP(3) WHERE notification_id = ?", [id]);
    await appendAudit(db, { userId, action: "UPDATE", entityType: "PAPER_NOTIFICATION", entityId: id, ip,
      description: "Paper-ready notification marked read", oldValues: { read: false }, newValues: { read: true } });
    const [updated] = await db.execute(`SELECT notification_id, kind, entity_type, entity_id, created_at, read_at
      FROM paper_notifications WHERE notification_id = ? AND employee_id = ?`, [id, employeeId]);
    return mapNotification(updated[0]);
  }
  return mapNotification(row);
}

function mapNotification(row) {
  return { id: Number(row.notification_id), kind: row.kind, entityType: row.entity_type,
    entityId: Number(row.entity_id), createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    readAt: row.read_at ? (row.read_at instanceof Date ? row.read_at.toISOString() : row.read_at) : null };
}
