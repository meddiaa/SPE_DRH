CREATE TABLE document_files (
    document_id BIGINT PRIMARY KEY,
    mime_type VARCHAR(100) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    byte_length INT NOT NULL,
    sha256 BINARY(32) NOT NULL,
    content LONGBLOB NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_document_file_document FOREIGN KEY (document_id) REFERENCES documents(document_id),
    CONSTRAINT chk_document_file_length CHECK (byte_length > 0 AND byte_length <= 1048576)
);

CREATE INDEX idx_document_request_employee_date ON document_requests(employee_id, requested_at);

CREATE INDEX idx_workflow_entity_date ON workflow_actions(entity_type, entity_id, action_date);

ALTER TABLE document_requests
    ADD CONSTRAINT fk_document_request_catalog_type
    FOREIGN KEY (document_type) REFERENCES document_catalog_types(type_id);
