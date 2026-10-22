CREATE TABLE ministry_letterhead_revisions (
    revision_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    version INT UNSIGNED NOT NULL UNIQUE,
    content JSON NOT NULL,
    source_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    content_sha256 BINARY(32) NOT NULL,
    correction_reason VARCHAR(500) NOT NULL,
    created_by_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (created_by_user_id) REFERENCES users(user_id),
    CHECK (version >= 1)
);

CREATE TABLE ministry_letterhead_state (
    state_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    active_revision_id BIGINT UNSIGNED NULL,
    FOREIGN KEY (active_revision_id) REFERENCES ministry_letterhead_revisions(revision_id),
    CHECK (state_id = 1)
);

INSERT INTO ministry_letterhead_state (state_id) VALUES (1);

CREATE TRIGGER prevent_ministry_letterhead_revision_update
BEFORE UPDATE ON ministry_letterhead_revisions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Letterhead revisions are immutable';

CREATE TRIGGER prevent_ministry_letterhead_revision_delete
BEFORE DELETE ON ministry_letterhead_revisions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Letterhead revisions are retained';
