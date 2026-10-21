CREATE TABLE paper_jobs (
    job_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kind ENUM('document', 'leave') NOT NULL,
    request_id BIGINT UNSIGNED NOT NULL,
    actor_user_id INT NOT NULL,
    employee_id INT NOT NULL,
    session_hash CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    encrypted_payload MEDIUMTEXT NOT NULL,
    status ENUM('queued', 'running', 'retrying', 'succeeded', 'failed') NOT NULL DEFAULT 'queued',
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    started_at DATETIME(3) NULL,
    completed_at DATETIME(3) NULL,
    worker_token CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    lease_until DATETIME(3) NULL,
    last_error_code VARCHAR(64) NULL,
    UNIQUE KEY uq_paper_jobs_kind_request (kind, request_id),
    KEY idx_paper_jobs_claim (status, available_at, created_at),
    KEY idx_paper_jobs_lease (status, lease_until),
    KEY idx_paper_jobs_actor (actor_user_id, created_at),
    CONSTRAINT fk_paper_jobs_actor FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
);

CREATE TABLE paper_job_queue_control (
    control_id TINYINT UNSIGNED PRIMARY KEY,
    converter_owner_token CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    converter_safe_after DATETIME(3) NULL,
    CONSTRAINT chk_paper_job_queue_control_singleton CHECK (control_id = 1)
);

INSERT INTO paper_job_queue_control (control_id) VALUES (1);
