ALTER TABLE audit_logs
  ADD COLUMN request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD KEY idx_audit_request_id (request_id);
