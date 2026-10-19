-- Retain absolute expiry and add independent persisted workstation inactivity.
ALTER TABLE portal_sessions
  ADD COLUMN last_activity_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ADD KEY idx_portal_session_activity (last_activity_at);
