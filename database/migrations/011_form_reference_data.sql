CREATE TABLE form_reference_versions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    version INT UNSIGNED NOT NULL,
    source VARCHAR(80) NOT NULL,
    source_reference VARCHAR(500) NOT NULL,
    fingerprint CHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_form_reference_version (version),
    UNIQUE KEY uq_form_reference_fingerprint (fingerprint),
    CONSTRAINT chk_form_reference_version CHECK (version >= 1)
);

CREATE TABLE active_form_reference_version (
    singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    version_id BIGINT UNSIGNED NOT NULL,
    CONSTRAINT chk_active_form_reference_singleton CHECK (singleton_id = 1),
    CONSTRAINT fk_active_form_reference_version FOREIGN KEY (version_id) REFERENCES form_reference_versions(id)
);

CREATE TABLE form_reference_options (
    version_id BIGINT UNSIGNED NOT NULL,
    catalog_key VARCHAR(40) NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    value VARCHAR(500) NOT NULL,
    label_fr VARCHAR(500) NOT NULL,
    label_en VARCHAR(500) NOT NULL,
    label_ar VARCHAR(500) NOT NULL,
    PRIMARY KEY (version_id, catalog_key, position),
    UNIQUE KEY uq_form_reference_option_value (version_id, catalog_key, value),
    CONSTRAINT fk_form_reference_option_version FOREIGN KEY (version_id) REFERENCES form_reference_versions(id)
);

CREATE TABLE form_reference_wilayas (
    version_id BIGINT UNSIGNED NOT NULL,
    wilaya_code CHAR(2) NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    value VARCHAR(120) NOT NULL,
    label_fr VARCHAR(160) NOT NULL,
    label_en VARCHAR(160) NOT NULL,
    label_ar VARCHAR(120) NOT NULL,
    PRIMARY KEY (version_id, wilaya_code),
    UNIQUE KEY uq_form_reference_wilaya_position (version_id, position),
    UNIQUE KEY uq_form_reference_wilaya_value (version_id, value),
    CONSTRAINT fk_form_reference_wilaya_version FOREIGN KEY (version_id) REFERENCES form_reference_versions(id)
);

CREATE TABLE form_reference_dairas (
    version_id BIGINT UNSIGNED NOT NULL,
    wilaya_code CHAR(2) NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    value VARCHAR(160) NOT NULL,
    label_fr VARCHAR(200) NOT NULL,
    label_en VARCHAR(200) NOT NULL,
    label_ar VARCHAR(160) NOT NULL,
    PRIMARY KEY (version_id, wilaya_code, position),
    UNIQUE KEY uq_form_reference_daira_value (version_id, wilaya_code, value),
    CONSTRAINT fk_form_reference_daira_wilaya FOREIGN KEY (version_id, wilaya_code)
        REFERENCES form_reference_wilayas(version_id, wilaya_code)
);

CREATE TABLE form_reference_communes (
    version_id BIGINT UNSIGNED NOT NULL,
    wilaya_code CHAR(2) NOT NULL,
    daira_position SMALLINT UNSIGNED NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    value VARCHAR(180) NOT NULL,
    label_fr VARCHAR(220) NOT NULL,
    label_en VARCHAR(220) NOT NULL,
    label_ar VARCHAR(180) NOT NULL,
    PRIMARY KEY (version_id, wilaya_code, daira_position, position),
    UNIQUE KEY uq_form_reference_commune_value (version_id, wilaya_code, daira_position, value),
    CONSTRAINT fk_form_reference_commune_daira FOREIGN KEY (version_id, wilaya_code, daira_position)
        REFERENCES form_reference_dairas(version_id, wilaya_code, position)
);

ALTER TABLE employee_career_records
    ADD COLUMN form_reference_version_id BIGINT UNSIGNED NULL,
    ADD KEY idx_career_record_form_reference_version (form_reference_version_id),
    ADD CONSTRAINT fk_career_record_form_reference_version FOREIGN KEY (form_reference_version_id) REFERENCES form_reference_versions(id);

ALTER TABLE employee_career_record_revisions
    ADD COLUMN form_reference_version_id BIGINT UNSIGNED NULL,
    ADD KEY idx_career_revision_form_reference_version (form_reference_version_id),
    ADD CONSTRAINT fk_career_revision_form_reference_version FOREIGN KEY (form_reference_version_id) REFERENCES form_reference_versions(id);
