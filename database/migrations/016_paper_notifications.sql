CREATE TABLE paper_notifications (
    notification_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    employee_id INT NOT NULL,
    kind ENUM('PAPER_READY') NOT NULL,
    entity_type ENUM('DOCUMENT_REQUEST', 'LEAVE_REQUEST') NOT NULL,
    entity_id BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    read_at DATETIME(3) NULL,
    UNIQUE KEY uq_paper_notification_entity (entity_type, entity_id, kind),
    KEY idx_paper_notification_inbox (employee_id, read_at, created_at, notification_id),
    CONSTRAINT fk_paper_notification_employee FOREIGN KEY (employee_id) REFERENCES employees(employee_id)
);

ALTER TABLE documents
    ADD COLUMN manual_signed_at DATETIME(3) NULL,
    ADD COLUMN manual_signed_by_user_id INT NULL,
    ADD CONSTRAINT fk_document_manual_signer FOREIGN KEY (manual_signed_by_user_id) REFERENCES users(user_id);

ALTER TABLE workflow_actions MODIFY COLUMN action
    ENUM('SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'RETURNED', 'ISSUED', 'CANCELLED', 'MANUAL_SIGNED') NOT NULL;
