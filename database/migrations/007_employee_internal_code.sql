-- Imported identifiers remain distinct from employee_number (matricule).
-- Existing rows stay unassigned until the ministry confirms the coding rules.
ALTER TABLE employees
  ADD COLUMN internal_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_employee_internal_code (internal_code);
