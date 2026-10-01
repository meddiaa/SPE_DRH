CREATE INDEX idx_audit_entity_action
ON audit_logs(entity_type, entity_id, action_type, audit_id);

CREATE INDEX idx_career_employee_effective
ON career_events(employee_id, effective_date, career_event_id);
