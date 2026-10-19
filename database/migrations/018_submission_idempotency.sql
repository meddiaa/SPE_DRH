CREATE TABLE request_idempotency (
    user_id INT NOT NULL,
    scope VARCHAR(40) NOT NULL,
    idempotency_key VARCHAR(100) NOT NULL,
    payload_hash BINARY(32) NOT NULL,
    entity_id BIGINT UNSIGNED NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id, scope, idempotency_key),
    CONSTRAINT fk_request_idempotency_user FOREIGN KEY (user_id) REFERENCES users(user_id)
);
