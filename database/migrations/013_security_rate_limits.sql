CREATE TABLE security_rate_limits (
    scope ENUM('LOGIN', 'LOGIN_ACCOUNT', 'REGISTRATION') NOT NULL,
    key_hash BINARY(32) NOT NULL,
    attempts INT UNSIGNED NOT NULL DEFAULT 0,
    expires_at DATETIME(3) NOT NULL,
    PRIMARY KEY (scope, key_hash),
    KEY idx_security_rate_limit_expiry (expires_at)
);
