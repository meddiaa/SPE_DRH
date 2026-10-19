INSERT INTO permissions (permission_code, description)
  VALUES ('employees.export', 'Export personnel registers and print saved career dossiers')
  ON DUPLICATE KEY UPDATE permission_code = VALUES(permission_code);

-- Preserve the existing fixed HR role's access. Deployments can revoke this
-- grant independently of ordinary dossier consultation. Do not grant to employees.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.role_id, p.permission_id FROM roles r JOIN permissions p
    ON p.permission_code = 'employees.export' WHERE r.role_name = 'hr';
