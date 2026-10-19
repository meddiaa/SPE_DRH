CREATE INDEX idx_doc_employee_status_page ON document_requests (employee_id, status, document_request_id);
CREATE INDEX idx_doc_status_page ON document_requests (status, document_request_id);
CREATE INDEX idx_leave_employee_status_page ON leave_requests (employee_id, status, leave_request_id);
CREATE INDEX idx_leave_status_page ON leave_requests (status, leave_request_id);
