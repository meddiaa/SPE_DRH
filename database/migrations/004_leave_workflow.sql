ALTER TABLE leave_type_catalog
  ADD COLUMN requires_balance BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE leave_requests
  ADD COLUMN requested_by_user_id INT,
  ADD COLUMN handled_by_user_id INT,
  ADD COLUMN requested_days INT,
  ADD COLUMN decision_reason VARCHAR(1000),
  ADD COLUMN balance_override BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN balance_override_reason VARCHAR(1000),
  ADD CONSTRAINT fk_leave_request_requester FOREIGN KEY (requested_by_user_id) REFERENCES users(user_id),
  ADD CONSTRAINT fk_leave_request_handler FOREIGN KEY (handled_by_user_id) REFERENCES users(user_id),
  ADD CONSTRAINT chk_leave_request_days CHECK (requested_days IS NULL OR requested_days BETWEEN 1 AND 3650);

CREATE TABLE leave_request_charges (
  leave_request_id BIGINT NOT NULL,
  year INT NOT NULL,
  days INT NOT NULL,
  PRIMARY KEY (leave_request_id, year),
  CONSTRAINT fk_leave_charge_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests(leave_request_id),
  CONSTRAINT chk_leave_charge_days CHECK (days BETWEEN 1 AND 366)
);

ALTER TABLE leave_balances
  ADD CONSTRAINT chk_leave_balance_nonnegative CHECK (allocated_days >= 0 AND used_days >= 0);

CREATE INDEX idx_leave_request_employee_date ON leave_requests(employee_id, submitted_at);
CREATE INDEX idx_leave_request_status_date ON leave_requests(status, submitted_at);
