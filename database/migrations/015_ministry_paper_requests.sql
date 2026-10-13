ALTER TABLE document_requests ADD COLUMN protected_details JSON NULL;
ALTER TABLE leave_requests ADD COLUMN protected_details JSON NULL;

-- Existing files remain readable. Newly issued ministry files use an AEAD
-- envelope bound to the employee and document ID. Hashes cover plaintext bytes.
ALTER TABLE document_files ADD COLUMN protected_content BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE leave_request_documents (
    leave_request_id BIGINT PRIMARY KEY,
    document_id BIGINT NOT NULL UNIQUE,
    template_key VARCHAR(100) NOT NULL,
    issued_by_user_id INT NOT NULL,
    issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_leave_paper_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests(leave_request_id),
    CONSTRAINT fk_leave_paper_document FOREIGN KEY (document_id) REFERENCES documents(document_id),
    CONSTRAINT fk_leave_paper_issuer FOREIGN KEY (issued_by_user_id) REFERENCES users(user_id)
);
