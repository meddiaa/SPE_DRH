-- Retire the application permission without rewriting historical migrations.
-- Historic account applications/audit events are retained for traceability.
DELETE rp FROM role_permissions rp
JOIN permissions p ON p.permission_id = rp.permission_id
WHERE p.permission_code = 'accounts.review';

DELETE FROM permissions WHERE permission_code = 'accounts.review';
