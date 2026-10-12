START TRANSACTION;

INSERT INTO permissions (permission_code, description)
VALUES ('career_references.manage', 'Manage versioned career reference tables')
ON DUPLICATE KEY UPDATE permission_code = VALUES(permission_code);

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r JOIN permissions p ON p.permission_code = 'career_references.manage'
WHERE r.role_name = 'admin';

DELETE rp FROM role_permissions rp
JOIN roles r ON r.role_id = rp.role_id
JOIN permissions p ON p.permission_id = rp.permission_id
WHERE p.permission_code = 'career_references.manage' AND r.role_name <> 'admin';

COMMIT;
