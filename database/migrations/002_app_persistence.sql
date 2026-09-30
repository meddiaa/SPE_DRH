CREATE UNIQUE INDEX uq_users_employee_id ON users(employee_id);

CREATE TABLE user_profiles (
    user_id INT PRIMARY KEY,
    public_id VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(201) NOT NULL,
    CONSTRAINT fk_profile_user FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE account_applications (
    application_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    employee_number VARCHAR(50) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    date_of_birth DATE NOT NULL,
    email VARCHAR(100) NOT NULL,
    phone VARCHAR(50),
    password_hash VARCHAR(255),
    status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    rejection_reason VARCHAR(500),
    employee_id INT,
    role_id INT,
    reviewed_by_user_id INT,
    submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    reviewed_at DATETIME(3),
    pending_email VARCHAR(100) GENERATED ALWAYS AS
        (CASE WHEN status = 'PENDING' THEN email ELSE NULL END) STORED,
    pending_employee_number VARCHAR(50) GENERATED ALWAYS AS
        (CASE WHEN status = 'PENDING' THEN employee_number ELSE NULL END) STORED,
    UNIQUE KEY uq_application_pending_email (pending_email),
    UNIQUE KEY uq_application_pending_employee (pending_employee_number),
    INDEX idx_application_status_date (status, submitted_at),
    INDEX idx_application_email_date (email, submitted_at),
    CONSTRAINT fk_application_employee FOREIGN KEY (employee_id) REFERENCES employees(employee_id),
    CONSTRAINT fk_application_role FOREIGN KEY (role_id) REFERENCES roles(role_id),
    CONSTRAINT fk_application_reviewer FOREIGN KEY (reviewed_by_user_id) REFERENCES users(user_id),
    CONSTRAINT chk_application_decision CHECK (
        (status = 'PENDING' AND reviewed_at IS NULL)
        OR (status = 'REJECTED' AND reviewed_by_user_id IS NOT NULL AND rejection_reason IS NOT NULL)
        OR (status = 'APPROVED' AND reviewed_by_user_id IS NOT NULL AND employee_id IS NOT NULL AND role_id IS NOT NULL)
    )
);

CREATE TABLE portal_sessions (
    token_hash CHAR(43) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    user_id INT NOT NULL,
    csrf_token CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_session_user (user_id),
    INDEX idx_session_expiry (expires_at),
    CONSTRAINT fk_portal_session_user FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE document_catalog_types (
    type_id VARCHAR(100) PRIMARY KEY,
    kind ENUM('attestation', 'certificat', 'autre') NOT NULL,
    name_fr VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_user_id INT,
    retired_by_user_id INT,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    retired_at DATETIME(3),
    CONSTRAINT fk_document_type_creator FOREIGN KEY (created_by_user_id) REFERENCES users(user_id),
    CONSTRAINT fk_document_type_retirer FOREIGN KEY (retired_by_user_id) REFERENCES users(user_id)
);

CREATE TABLE leave_type_catalog (
    type_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    leave_type_id INT NOT NULL UNIQUE,
    name_en VARCHAR(120) NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_user_id INT,
    retired_by_user_id INT,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    retired_at DATETIME(3),
    CONSTRAINT fk_leave_catalog_type FOREIGN KEY (leave_type_id) REFERENCES leave_types(leave_type_id),
    CONSTRAINT fk_leave_type_creator FOREIGN KEY (created_by_user_id) REFERENCES users(user_id),
    CONSTRAINT fk_leave_type_retirer FOREIGN KEY (retired_by_user_id) REFERENCES users(user_id)
);

INSERT INTO roles (role_name, description) VALUES
    ('employee', 'Employee workspace'),
    ('hr', 'Human resources workspace'),
    ('admin', 'Administration workspace')
ON DUPLICATE KEY UPDATE role_name = VALUES(role_name);

INSERT INTO permissions (permission_code) VALUES
    ('requests.create'), ('requests.view_own'), ('documents.view_own'),
    ('requests.view'), ('requests.process'), ('documents.issue'),
    ('employees.view'), ('employees.manage'), ('payroll.view'), ('history.view'),
    ('accounts.review'), ('users.view'), ('audit.view'),
    ('catalog.manage'), ('leave_types.manage')
ON DUPLICATE KEY UPDATE permission_code = VALUES(permission_code);

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM roles r JOIN permissions p
WHERE (r.role_name = 'employee' AND p.permission_code IN ('requests.create', 'requests.view_own', 'documents.view_own'))
   OR (r.role_name = 'hr' AND p.permission_code IN ('requests.view', 'requests.process', 'documents.issue', 'employees.view', 'employees.manage', 'payroll.view', 'history.view'))
   OR (r.role_name = 'admin' AND p.permission_code IN ('accounts.review', 'users.view', 'audit.view', 'catalog.manage', 'leave_types.manage'));

INSERT INTO document_catalog_types (type_id, kind, name_fr, name_en, name_ar) VALUES
    ('workCertificate', 'attestation', 'Attestation de travail', 'Employment certificate', 'شهادة عمل'),
    ('salaryCertificate', 'attestation', 'Attestation de salaire', 'Salary certificate', 'شهادة راتب'),
    ('employmentCertificate', 'certificat', 'Certificat d''emploi', 'Employment record', 'إثبات التوظيف')
ON DUPLICATE KEY UPDATE type_id = VALUES(type_id);
