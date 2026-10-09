CREATE TABLE career_reference_snapshots (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    version INT UNSIGNED NOT NULL,
    source ENUM('supplied-workbook', 'hr-correction', 'official-document') NOT NULL,
    status ENUM('PROVISIONAL') NOT NULL DEFAULT 'PROVISIONAL',
    effective_from DATE NOT NULL,
    fingerprint CHAR(64) NOT NULL,
    actor_user_id INT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_career_reference_version (version),
    KEY idx_career_reference_fingerprint (fingerprint),
    CONSTRAINT chk_career_reference_version CHECK (version >= 1),
    CONSTRAINT fk_career_reference_actor FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
);

CREATE TABLE active_career_reference_snapshot (
    singleton_id TINYINT UNSIGNED PRIMARY KEY,
    snapshot_id BIGINT UNSIGNED NOT NULL,
    CONSTRAINT chk_active_career_reference_singleton CHECK (singleton_id = 1),
    CONSTRAINT fk_active_career_reference_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id)
);

CREATE TABLE career_reference_grade_categories (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    category_key VARCHAR(16) NOT NULL,
    numeric_category TINYINT UNSIGNED NULL,
    group_name VARCHAR(8) NOT NULL,
    category_label VARCHAR(16) NOT NULL,
    PRIMARY KEY (snapshot_id, category_key),
    UNIQUE KEY uq_career_reference_grade_label (snapshot_id, group_name, category_label),
    UNIQUE KEY uq_career_reference_grade_numeric_category (snapshot_id, numeric_category),
    CONSTRAINT fk_career_reference_grade_category_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id)
);

CREATE TABLE career_reference_grade_index_rows (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    row_index SMALLINT UNSIGNED NOT NULL,
    category_key VARCHAR(16) NOT NULL,
    minimum_index INT UNSIGNED NOT NULL,
    step_0 INT UNSIGNED NOT NULL, step_1 INT UNSIGNED NOT NULL, step_2 INT UNSIGNED NOT NULL,
    step_3 INT UNSIGNED NOT NULL, step_4 INT UNSIGNED NOT NULL, step_5 INT UNSIGNED NOT NULL,
    step_6 INT UNSIGNED NOT NULL, step_7 INT UNSIGNED NOT NULL, step_8 INT UNSIGNED NOT NULL,
    step_9 INT UNSIGNED NOT NULL, step_10 INT UNSIGNED NOT NULL, step_11 INT UNSIGNED NOT NULL, step_12 INT UNSIGNED NOT NULL,
    PRIMARY KEY (snapshot_id, row_index),
    CONSTRAINT chk_career_reference_grade_row CHECK (row_index >= 1),
    CONSTRAINT fk_career_reference_grade_row_category FOREIGN KEY (snapshot_id, category_key)
        REFERENCES career_reference_grade_categories(snapshot_id, category_key)
);

CREATE TABLE career_reference_seniority_headers (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    label VARCHAR(40) NOT NULL,
    PRIMARY KEY (snapshot_id, position),
    CONSTRAINT chk_career_reference_header_position CHECK (position BETWEEN 1 AND 13),
    CONSTRAINT fk_career_reference_header_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id)
);

CREATE TABLE career_reference_seniority_index_rows (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    row_index SMALLINT UNSIGNED NOT NULL,
    category VARCHAR(24) NOT NULL,
    value_0 INT UNSIGNED NOT NULL, value_1 INT UNSIGNED NOT NULL, value_2 INT UNSIGNED NOT NULL,
    value_3 INT UNSIGNED NOT NULL, value_4 INT UNSIGNED NOT NULL, value_5 INT UNSIGNED NOT NULL,
    value_6 INT UNSIGNED NOT NULL, value_7 INT UNSIGNED NOT NULL, value_8 INT UNSIGNED NOT NULL,
    value_9 INT UNSIGNED NOT NULL, value_10 INT UNSIGNED NOT NULL, value_11 INT UNSIGNED NOT NULL, value_12 INT UNSIGNED NOT NULL,
    PRIMARY KEY (snapshot_id, row_index),
    UNIQUE KEY uq_career_reference_seniority_category (snapshot_id, category),
    CONSTRAINT fk_career_reference_seniority_row_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id)
);

CREATE TABLE career_reference_senior_position_allowances (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    level SMALLINT UNSIGNED NOT NULL,
    allowance INT UNSIGNED NOT NULL,
    PRIMARY KEY (snapshot_id, level),
    CONSTRAINT fk_career_reference_allowance_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id)
);

CREATE TABLE career_reference_rank_categories (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    row_index SMALLINT UNSIGNED NOT NULL,
    rank_name VARCHAR(180) NOT NULL,
    category TINYINT UNSIGNED NOT NULL,
    PRIMARY KEY (snapshot_id, row_index),
    UNIQUE KEY uq_career_reference_rank_name (snapshot_id, rank_name),
    CONSTRAINT fk_career_reference_rank_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id),
    CONSTRAINT fk_career_reference_rank_category FOREIGN KEY (snapshot_id, category)
        REFERENCES career_reference_grade_categories(snapshot_id, numeric_category)
);

CREATE TABLE career_reference_senior_function_categories (
    snapshot_id BIGINT UNSIGNED NOT NULL,
    row_index SMALLINT UNSIGNED NOT NULL,
    function_name VARCHAR(180) NOT NULL,
    category VARCHAR(24) NOT NULL,
    PRIMARY KEY (snapshot_id, row_index),
    UNIQUE KEY uq_career_reference_function_name (snapshot_id, function_name),
    CONSTRAINT fk_career_reference_function_snapshot FOREIGN KEY (snapshot_id) REFERENCES career_reference_snapshots(id),
    CONSTRAINT fk_career_reference_function_category FOREIGN KEY (snapshot_id, category)
        REFERENCES career_reference_seniority_index_rows(snapshot_id, category)
);

ALTER TABLE employee_career_records
    ADD COLUMN reference_version_id BIGINT UNSIGNED NULL,
    ADD KEY idx_career_record_reference_version (reference_version_id),
    ADD CONSTRAINT fk_career_record_reference_version FOREIGN KEY (reference_version_id) REFERENCES career_reference_snapshots(id);

ALTER TABLE employee_career_record_revisions
    ADD COLUMN reference_version_id BIGINT UNSIGNED NULL,
    ADD KEY idx_career_revision_reference_version (reference_version_id),
    ADD CONSTRAINT fk_career_revision_reference_version FOREIGN KEY (reference_version_id) REFERENCES career_reference_snapshots(id);
