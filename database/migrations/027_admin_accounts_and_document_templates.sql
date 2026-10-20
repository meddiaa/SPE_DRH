INSERT INTO permissions (permission_code) VALUES ('users.manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM roles r CROSS JOIN permissions p
WHERE r.role_name = 'admin' AND p.permission_code = 'users.manage';

CREATE TABLE document_template_revisions (
    template_revision_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    type_id VARCHAR(100) NOT NULL,
    version INT UNSIGNED NOT NULL,
    language ENUM('ar', 'fr', 'en') NOT NULL,
    title VARCHAR(150) NOT NULL,
    body TEXT NOT NULL,
    content_sha256 BINARY(32) NOT NULL,
    correction_reason VARCHAR(500) NOT NULL,
    created_by_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_document_template_version (type_id, version),
    UNIQUE KEY uq_document_template_owner (template_revision_id, type_id),
    FOREIGN KEY (type_id) REFERENCES document_catalog_types(type_id),
    FOREIGN KEY (created_by_user_id) REFERENCES users(user_id),
    CHECK (version >= 1)
);

ALTER TABLE document_catalog_types
    ADD COLUMN active_template_revision_id BIGINT UNSIGNED NULL,
    ADD CONSTRAINT fk_catalog_active_template FOREIGN KEY (active_template_revision_id, type_id)
        REFERENCES document_template_revisions(template_revision_id, type_id);

ALTER TABLE document_requests
    ADD COLUMN template_revision_id BIGINT UNSIGNED NULL,
    ADD CONSTRAINT fk_request_document_template FOREIGN KEY (template_revision_id, document_type)
        REFERENCES document_template_revisions(template_revision_id, type_id);

CREATE TRIGGER prevent_document_template_revision_update
BEFORE UPDATE ON document_template_revisions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document template revisions are immutable';

CREATE TRIGGER prevent_document_template_revision_delete
BEFORE DELETE ON document_template_revisions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document template revisions are retained';
