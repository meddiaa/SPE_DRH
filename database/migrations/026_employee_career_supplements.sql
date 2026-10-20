CREATE TABLE career_supplement_reference_snapshots (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    version INT UNSIGNED NOT NULL,
    source_sha256 CHAR(64) NOT NULL,
    options_json JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_career_supplement_reference_version (version),
    UNIQUE KEY uq_career_supplement_reference_source (source_sha256),
    CONSTRAINT chk_career_supplement_reference_version CHECK (version >= 1)
);

CREATE TABLE active_career_supplement_reference_snapshot (
    singleton_id TINYINT UNSIGNED PRIMARY KEY,
    snapshot_id BIGINT UNSIGNED NOT NULL,
    CONSTRAINT chk_active_career_supplement_reference_singleton CHECK (singleton_id = 1),
    CONSTRAINT fk_active_career_supplement_reference_snapshot FOREIGN KEY (snapshot_id)
        REFERENCES career_supplement_reference_snapshots(id)
);

CREATE TABLE employee_career_supplement_entries (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    employee_id INT NOT NULL,
    kind ENUM('termination', 'special-case', 'training', 'qualification') NOT NULL,
    version INT UNSIGNED NOT NULL,
    event_date DATE NULL,
    encrypted_payload MEDIUMTEXT NOT NULL,
    event_fingerprint BINARY(32) NOT NULL,
    reference_version_id BIGINT UNSIGNED NOT NULL,
    civil_version INT UNSIGNED NOT NULL,
    created_by_user_id INT NOT NULL,
    updated_by_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_career_supplement_owner (id, employee_id, kind),
    UNIQUE KEY uq_career_supplement_event (employee_id, kind, event_fingerprint),
    KEY idx_career_supplement_chronology (employee_id, kind, event_date, id),
    CONSTRAINT chk_career_supplement_version CHECK (version >= 1),
    CONSTRAINT chk_career_supplement_civil_version CHECK (civil_version >= 1),
    CONSTRAINT fk_career_supplement_employee FOREIGN KEY (employee_id) REFERENCES employees(employee_id),
    CONSTRAINT fk_career_supplement_reference FOREIGN KEY (reference_version_id)
        REFERENCES career_supplement_reference_snapshots(id),
    CONSTRAINT fk_career_supplement_creator FOREIGN KEY (created_by_user_id) REFERENCES users(user_id),
    CONSTRAINT fk_career_supplement_updater FOREIGN KEY (updated_by_user_id) REFERENCES users(user_id)
);

CREATE TABLE employee_career_supplement_revisions (
    entry_id INT UNSIGNED NOT NULL,
    employee_id INT NOT NULL,
    kind ENUM('termination', 'special-case', 'training', 'qualification') NOT NULL,
    version INT UNSIGNED NOT NULL,
    event_date DATE NULL,
    encrypted_payload MEDIUMTEXT NOT NULL,
    encrypted_reason TEXT NULL,
    reference_version_id BIGINT UNSIGNED NOT NULL,
    civil_version INT UNSIGNED NOT NULL,
    actor_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (entry_id, version),
    KEY idx_career_supplement_revisions_owner (employee_id, kind, entry_id, version),
    CONSTRAINT chk_career_supplement_revision_version CHECK (version >= 1),
    CONSTRAINT chk_career_supplement_revision_civil_version CHECK (civil_version >= 1),
    CONSTRAINT chk_career_supplement_revision_reason CHECK (version = 1 OR encrypted_reason IS NOT NULL),
    CONSTRAINT fk_career_supplement_revision_entry FOREIGN KEY (entry_id, employee_id, kind)
        REFERENCES employee_career_supplement_entries(id, employee_id, kind),
    CONSTRAINT fk_career_supplement_revision_reference FOREIGN KEY (reference_version_id)
        REFERENCES career_supplement_reference_snapshots(id),
    CONSTRAINT fk_career_supplement_revision_actor FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
);

CREATE TRIGGER prevent_career_supplement_entry_delete
BEFORE DELETE ON employee_career_supplement_entries FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Career supplement records are retained';

CREATE TRIGGER prevent_career_supplement_revision_update
BEFORE UPDATE ON employee_career_supplement_revisions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Career supplement revisions are immutable';

CREATE TRIGGER prevent_career_supplement_revision_delete
BEFORE DELETE ON employee_career_supplement_revisions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Career supplement revisions are retained';

CREATE TRIGGER prevent_career_supplement_reference_update
BEFORE UPDATE ON career_supplement_reference_snapshots FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Career supplement references are immutable';

CREATE TRIGGER prevent_career_supplement_reference_delete
BEFORE DELETE ON career_supplement_reference_snapshots FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Career supplement references are retained';
