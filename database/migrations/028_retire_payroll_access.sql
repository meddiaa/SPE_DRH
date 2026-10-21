-- Retire application access without deleting historical audit or populated data.
-- Empty legacy payroll tables are removed by the guarded db:cleanup command.
DELETE rp FROM role_permissions rp
JOIN permissions p ON p.permission_id = rp.permission_id
WHERE p.permission_code = 'payroll.view';

DELETE FROM permissions WHERE permission_code = 'payroll.view';

INSERT INTO audit_logs (action_type, entity_type, description, action_status)
VALUES ('OTHER', 'MODULE_RETIREMENT', 'Payroll and Help application modules retired; populated historical data retained', 'SUCCESS');
