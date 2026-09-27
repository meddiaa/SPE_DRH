CREATE DATABASE IF NOT EXISTS DRH
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE DRH;

CREATE TABLE directions (
    direction_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    direction_type ENUM(
        'DIRECTION_GENERALE',
        'DIRECTION_NORMALE',
        'SOUS_DIRECTION'
    ) NOT NULL,
    parent_direction_id INT NULL,
    parent_direction_type ENUM(
        'DIRECTION_GENERALE',
        'DIRECTION_NORMALE',
        'SOUS_DIRECTION'
    ) NULL,
    description VARCHAR(255),

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_direction_id_type (direction_id, direction_type),

    CONSTRAINT fk_direction_parent
        FOREIGN KEY (parent_direction_id, parent_direction_type)
        REFERENCES directions(direction_id, direction_type),

    CONSTRAINT chk_direction_hierarchy CHECK (
        (
            parent_direction_id IS NULL
            AND parent_direction_type IS NULL
            AND direction_type IN ('DIRECTION_GENERALE', 'DIRECTION_NORMALE')
        )
        OR
        (
            parent_direction_id IS NOT NULL
            AND parent_direction_type IS NOT NULL
            AND (
                (direction_type = 'DIRECTION_NORMALE' AND parent_direction_type = 'DIRECTION_GENERALE')
                OR
                (direction_type = 'SOUS_DIRECTION' AND parent_direction_type IN ('DIRECTION_NORMALE', 'SOUS_DIRECTION'))
            )
        )
    )
);


CREATE TABLE positions (
    position_id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    description VARCHAR(255)
);


CREATE TABLE grades (
    grade_id INT AUTO_INCREMENT PRIMARY KEY,
    grade_name VARCHAR(100) NOT NULL,
    grade_level INT,
    description VARCHAR(255)
);


CREATE TABLE employees (
    employee_id INT AUTO_INCREMENT PRIMARY KEY,

    employee_number VARCHAR(50) NOT NULL UNIQUE,

    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,

    date_of_birth DATE,
    place_of_birth VARCHAR(150),

    email VARCHAR(150),
    phone VARCHAR(50),

    recruitment_date DATE,

    direction_id INT,
    position_id INT,
    grade_id INT,

    employment_status ENUM(
        'ACTIVE',
        'SUSPENDED',
        'ON_LEAVE',
        'RETIRED',
        'TERMINATED'
    ) DEFAULT 'ACTIVE',

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_employee_direction
        FOREIGN KEY (direction_id)
        REFERENCES directions(direction_id),

    CONSTRAINT fk_employee_position
        FOREIGN KEY (position_id)
        REFERENCES positions(position_id),

    CONSTRAINT fk_employee_grade
        FOREIGN KEY (grade_id)
        REFERENCES grades(grade_id)
);



CREATE TABLE career_events (
    career_event_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT NOT NULL,

    event_type ENUM(
        'RECRUITMENT',
        'APPOINTMENT',
        'PROMOTION',
        'GRADE_CHANGE',
        'POSITION_CHANGE',
        'TRANSFER',
        'SUSPENSION',
        'REINTEGRATION',
        'RETIREMENT',
        'OTHER'
    ) NOT NULL,

    previous_direction_id INT,
    new_direction_id INT,

    previous_position_id INT,
    new_position_id INT,

    previous_grade_id INT,
    new_grade_id INT,

    effective_date DATE NOT NULL,

    decision_number VARCHAR(100),
    decision_date DATE,

    description TEXT,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_career_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id),

    CONSTRAINT fk_career_previous_direction
        FOREIGN KEY (previous_direction_id)
        REFERENCES directions(direction_id),

    CONSTRAINT fk_career_new_direction
        FOREIGN KEY (new_direction_id)
        REFERENCES directions(direction_id),

    CONSTRAINT fk_career_previous_position
        FOREIGN KEY (previous_position_id)
        REFERENCES positions(position_id),

    CONSTRAINT fk_career_new_position
        FOREIGN KEY (new_position_id)
        REFERENCES positions(position_id),

    CONSTRAINT fk_career_previous_grade
        FOREIGN KEY (previous_grade_id)
        REFERENCES grades(grade_id),

    CONSTRAINT fk_career_new_grade
        FOREIGN KEY (new_grade_id)
        REFERENCES grades(grade_id)
);


CREATE TABLE leave_types (
    leave_type_id INT AUTO_INCREMENT PRIMARY KEY,

    name VARCHAR(100) NOT NULL,

    default_days INT,

    description VARCHAR(255)
);


CREATE TABLE leave_balances (
    leave_balance_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT NOT NULL,
    leave_type_id INT NOT NULL,

    year INT NOT NULL,

    allocated_days DECIMAL(6,2) DEFAULT 0,
    used_days DECIMAL(6,2) DEFAULT 0,

    CONSTRAINT fk_balance_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id),

    CONSTRAINT fk_balance_leave_type
        FOREIGN KEY (leave_type_id)
        REFERENCES leave_types(leave_type_id),

    UNIQUE(employee_id, leave_type_id, year)
);


CREATE TABLE leave_requests (
    leave_request_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT NOT NULL,
    leave_type_id INT NOT NULL,

    start_date DATE NOT NULL,
    end_date DATE NOT NULL,

    reason TEXT,

    status ENUM(
        'DRAFT',
        'SUBMITTED',
        'APPROVED',
        'REJECTED',
        'CANCELLED'
    ) DEFAULT 'DRAFT',

    submitted_at DATETIME,
    approved_at DATETIME,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_leave_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id),

    CONSTRAINT fk_leave_type
        FOREIGN KEY (leave_type_id)
        REFERENCES leave_types(leave_type_id)
);


CREATE TABLE payroll_periods (
    payroll_period_id INT AUTO_INCREMENT PRIMARY KEY,

    year INT NOT NULL,
    month INT NOT NULL,

    status ENUM(
        'OPEN',
        'PROCESSING',
        'VALIDATED',
        'CLOSED'
    ) DEFAULT 'OPEN',

    UNIQUE(year, month)
);


CREATE TABLE payroll_records (
    payroll_record_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT NOT NULL,
    payroll_period_id INT NOT NULL,

    base_salary DECIMAL(15,2) DEFAULT 0,

    total_allowances DECIMAL(15,2) DEFAULT 0,
    total_deductions DECIMAL(15,2) DEFAULT 0,

    gross_salary DECIMAL(15,2) DEFAULT 0,
    net_salary DECIMAL(15,2) DEFAULT 0,

    status ENUM(
        'DRAFT',
        'CALCULATED',
        'VALIDATED',
        'PAID'
    ) DEFAULT 'DRAFT',

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_payroll_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id),

    CONSTRAINT fk_payroll_period
        FOREIGN KEY (payroll_period_id)
        REFERENCES payroll_periods(payroll_period_id),

    UNIQUE(employee_id, payroll_period_id)
);


CREATE TABLE payroll_elements (
    payroll_element_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    payroll_record_id BIGINT NOT NULL,

    element_name VARCHAR(150) NOT NULL,

    element_type ENUM(
        'ALLOWANCE',
        'BONUS',
        'DEDUCTION',
        'OTHER'
    ) NOT NULL,

    amount DECIMAL(15,2) NOT NULL,

    description VARCHAR(255),

    CONSTRAINT fk_element_payroll
        FOREIGN KEY (payroll_record_id)
        REFERENCES payroll_records(payroll_record_id)
);



CREATE TABLE payslips (
    payslip_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    payroll_record_id BIGINT NOT NULL,

    reference_number VARCHAR(100) UNIQUE,

    generated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    file_path VARCHAR(500),

    version INT DEFAULT 1,

    CONSTRAINT fk_payslip_payroll
        FOREIGN KEY (payroll_record_id)
        REFERENCES payroll_records(payroll_record_id)
);


CREATE TABLE documents (
    document_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT,

    document_type VARCHAR(100) NOT NULL,

    document_name VARCHAR(255),

    reference_number VARCHAR(100),

    file_path VARCHAR(500),

    confidentiality_level ENUM(
        'INTERNAL',
        'CONFIDENTIAL',
        'HIGHLY_CONFIDENTIAL',
        'RESTRICTED'
    ) DEFAULT 'CONFIDENTIAL',

    version INT DEFAULT 1,

    uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_document_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id)
);


CREATE TABLE attestations (
    attestation_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT NOT NULL,

    attestation_type ENUM(
        'EMPLOYMENT_ATTESTATION',
        'WORK_ATTESTATION',
        'SALARY_ATTESTATION',
        'OTHER'
    ) NOT NULL,

    reference_number VARCHAR(100) UNIQUE,

    issue_date DATE,

    document_id BIGINT,

    status ENUM(
        'DRAFT',
        'GENERATED',
        'VALIDATED',
        'CANCELLED'
    ) DEFAULT 'DRAFT',

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_attestation_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id),

    CONSTRAINT fk_attestation_document
        FOREIGN KEY (document_id)
        REFERENCES documents(document_id)
);



CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,

    username VARCHAR(100) NOT NULL UNIQUE,

    password_hash VARCHAR(255) NOT NULL,

    employee_id INT,

    account_status ENUM(
        'ACTIVE',
        'DISABLED',
        'LOCKED'
    ) DEFAULT 'ACTIVE',

    last_login DATETIME,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_user_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id)
);


CREATE TABLE document_requests (
    document_request_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    employee_id INT NOT NULL,
    requested_by_user_id INT NOT NULL,
    document_type VARCHAR(100) NOT NULL,

    status ENUM(
        'SUBMITTED',
        'IN_REVIEW',
        'APPROVED',
        'REJECTED',
        'ISSUED',
        'CANCELLED'
    ) NOT NULL DEFAULT 'SUBMITTED',

    handled_by_user_id INT,
    issued_document_id BIGINT,

    requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_document_request_employee
        FOREIGN KEY (employee_id)
        REFERENCES employees(employee_id),

    CONSTRAINT fk_document_request_requester
        FOREIGN KEY (requested_by_user_id)
        REFERENCES users(user_id),

    CONSTRAINT fk_document_request_handler
        FOREIGN KEY (handled_by_user_id)
        REFERENCES users(user_id),

    CONSTRAINT fk_document_request_document
        FOREIGN KEY (issued_document_id)
        REFERENCES documents(document_id),

    CONSTRAINT chk_document_request_issue CHECK (
        status <> 'ISSUED' OR issued_document_id IS NOT NULL
    )
);


CREATE TABLE roles (
    role_id INT AUTO_INCREMENT PRIMARY KEY,

    role_name VARCHAR(100) NOT NULL UNIQUE,

    description VARCHAR(255)
);


CREATE TABLE permissions (
    permission_id INT AUTO_INCREMENT PRIMARY KEY,

    permission_code VARCHAR(100) NOT NULL UNIQUE,

    description VARCHAR(255)
);


CREATE TABLE user_roles (
    user_id INT NOT NULL,
    role_id INT NOT NULL,

    PRIMARY KEY(user_id, role_id),

    CONSTRAINT fk_user_role_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id),

    CONSTRAINT fk_user_role_role
        FOREIGN KEY (role_id)
        REFERENCES roles(role_id)
);


CREATE TABLE role_permissions (
    role_id INT NOT NULL,
    permission_id INT NOT NULL,

    PRIMARY KEY(role_id, permission_id),

    CONSTRAINT fk_role_permission_role
        FOREIGN KEY (role_id)
        REFERENCES roles(role_id),

    CONSTRAINT fk_role_permission_permission
        FOREIGN KEY (permission_id)
        REFERENCES permissions(permission_id)
);



CREATE TABLE workflow_actions (
    workflow_action_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    entity_type VARCHAR(100) NOT NULL,

    entity_id BIGINT NOT NULL,

    user_id INT NOT NULL,

    action ENUM(
        'SUBMITTED',
        'IN_REVIEW',
        'APPROVED',
        'REJECTED',
        'RETURNED',
        'ISSUED',
        'CANCELLED'
    ) NOT NULL,

    comments TEXT,

    action_date DATETIME DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_workflow_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
);



CREATE TABLE audit_logs (
    audit_id BIGINT AUTO_INCREMENT PRIMARY KEY,

    user_id INT,

    action_type ENUM(
        'LOGIN',
        'LOGOUT',
        'CREATE',
        'READ',
        'UPDATE',
        'DELETE',
        'APPROVE',
        'REJECT',
        'GENERATE_DOCUMENT',
        'OTHER'
    ) NOT NULL,

    entity_type VARCHAR(100),

    entity_id BIGINT,

    old_values JSON,
    new_values JSON,

    ip_address VARCHAR(45),

    session_id VARCHAR(255),

    action_status ENUM(
        'SUCCESS',
        'FAILED'
    ) DEFAULT 'SUCCESS',

    description TEXT,

    action_timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_audit_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
);


CREATE INDEX idx_employee_direction
ON employees(direction_id);

CREATE INDEX idx_employee_status
ON employees(employment_status);

CREATE INDEX idx_career_employee
ON career_events(employee_id);

CREATE INDEX idx_leave_employee
ON leave_requests(employee_id);

CREATE INDEX idx_payroll_employee
ON payroll_records(employee_id);

CREATE INDEX idx_document_employee
ON documents(employee_id);

CREATE INDEX idx_document_request_status
ON document_requests(status, requested_at);

CREATE INDEX idx_audit_user
ON audit_logs(user_id);

CREATE INDEX idx_audit_entity
ON audit_logs(entity_type, entity_id);

CREATE INDEX idx_audit_timestamp
ON audit_logs(action_timestamp);
