CREATE TABLE employee_internal_code_sequence (
    sequence_id TINYINT UNSIGNED PRIMARY KEY,
    last_counter INT UNSIGNED NOT NULL,
    CONSTRAINT chk_internal_code_sequence_singleton CHECK (sequence_id = 1),
    CONSTRAINT chk_internal_code_sequence_limit CHECK (last_counter <= 999999)
);

INSERT INTO employee_internal_code_sequence (sequence_id, last_counter)
SELECT 1, COALESCE(MAX(code_prefix), 0)
FROM (
    SELECT CAST(LEFT(internal_code, 6) AS UNSIGNED) AS code_prefix
    FROM employees
    WHERE internal_code REGEXP '^[0-9]{12}$'
    UNION ALL
    SELECT CAST(LEFT(employee_number, 6) AS UNSIGNED) AS code_prefix
    FROM employees
    WHERE employee_number REGEXP '^[0-9]{12}$'
) AS existing_codes;

CREATE TABLE employee_career_records (
    employee_id INT NOT NULL,
    section ENUM('civil', 'initial', 'current') NOT NULL,
    version INT UNSIGNED NOT NULL,
    encrypted_payload MEDIUMTEXT NOT NULL,
    nin_hmac BINARY(32) NULL,
    social_security_hmac BINARY(32) NULL,
    code_counter INT UNSIGNED NULL,
    updated_by_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (employee_id, section),
    KEY idx_career_records_section_employee (section, employee_id),
    UNIQUE KEY uq_career_record_nin_hmac (nin_hmac),
    UNIQUE KEY uq_career_record_social_security_hmac (social_security_hmac),
    UNIQUE KEY uq_career_record_code_counter (code_counter),
    CONSTRAINT chk_career_record_version CHECK (version >= 1),
    CONSTRAINT chk_career_record_counter CHECK (code_counter IS NULL OR code_counter BETWEEN 1 AND 999999),
    CONSTRAINT chk_career_record_civil_indexes CHECK (
        section = 'civil' OR (nin_hmac IS NULL AND social_security_hmac IS NULL AND code_counter IS NULL)
    ),
    CONSTRAINT fk_career_record_employee FOREIGN KEY (employee_id) REFERENCES employees(employee_id),
    CONSTRAINT fk_career_record_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users(user_id)
);

CREATE TABLE employee_career_record_revisions (
    employee_id INT NOT NULL,
    section ENUM('civil', 'initial', 'current') NOT NULL,
    version INT UNSIGNED NOT NULL,
    encrypted_payload MEDIUMTEXT NOT NULL,
    encrypted_reason TEXT NULL,
    actor_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (employee_id, section, version),
    KEY idx_career_revision_history (employee_id, created_at, section, version),
    CONSTRAINT chk_career_revision_version CHECK (version >= 1),
    CONSTRAINT fk_career_revision_record FOREIGN KEY (employee_id, section)
        REFERENCES employee_career_records(employee_id, section),
    CONSTRAINT fk_career_revision_actor FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
);
