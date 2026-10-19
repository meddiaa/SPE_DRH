-- Minimal export evidence, committed in the same transaction as each audit.
-- No decrypted values, comments, credentials or session tokens are copied.
CREATE TABLE audit_export_outbox (
  audit_id BIGINT PRIMARY KEY,
  event JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);

INSERT INTO audit_export_outbox (audit_id, event)
  SELECT audit_id, JSON_OBJECT('actorId', CAST(user_id AS CHAR), 'action', action_type,
    'entityType', entity_type, 'entityId', CAST(entity_id AS CHAR), 'outcome', action_status,
    'timestamp', action_timestamp, 'requestId', request_id) FROM audit_logs;

CREATE TRIGGER audit_export_after_insert AFTER INSERT ON audit_logs FOR EACH ROW
  INSERT INTO audit_export_outbox (audit_id, event) VALUES (NEW.audit_id,
    JSON_OBJECT('actorId', CAST(NEW.user_id AS CHAR), 'action', NEW.action_type,
      'entityType', NEW.entity_type, 'entityId', CAST(NEW.entity_id AS CHAR),
      'outcome', NEW.action_status, 'timestamp', NEW.action_timestamp, 'requestId', NEW.request_id));
