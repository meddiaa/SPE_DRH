ALTER TABLE directions
  ADD COLUMN source_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_direction_source_code (source_code);

CREATE TABLE personnel_import_batches (
  import_batch_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  source_label VARCHAR(150) NOT NULL,
  database_principal VARCHAR(288) NOT NULL,
  directions_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  employees_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  inserted_directions INT NOT NULL,
  inserted_employees INT NOT NULL,
  unchanged_directions INT NOT NULL,
  unchanged_employees INT NOT NULL,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
