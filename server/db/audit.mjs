import { requestId } from "../lib/request-context.mjs";

export async function appendAudit(db, {
  userId = null, action, entityType = null, entityId = null, ip = null,
  sessionHash = null, status = "SUCCESS", description = null,
  oldValues = null, newValues = null
}) {
  await db.execute(`INSERT INTO audit_logs
    (user_id, action_type, entity_type, entity_id, ip_address, session_id, action_status, description, old_values, new_values, request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [userId, action, entityType, entityId, ip, sessionHash, status, description,
    oldValues === null ? null : JSON.stringify(oldValues), newValues === null ? null : JSON.stringify(newValues), requestId()]);
}

export async function appendWorkflow(db, { entityType, entityId, userId, action, comments = null }) {
  await db.execute(`INSERT INTO workflow_actions
    (entity_type, entity_id, user_id, action, comments) VALUES (?, ?, ?, ?, ?)`,
  [entityType, entityId, userId, action, comments]);
}
