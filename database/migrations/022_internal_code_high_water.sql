-- Reconcile once, then reserve imported prefixes as part of their own write.
UPDATE employee_internal_code_sequence SET last_counter = GREATEST(last_counter,
  COALESCE((SELECT MAX(CAST(LEFT(internal_code, 6) AS UNSIGNED)) FROM employees WHERE internal_code REGEXP '^[0-9]{12}$'), 0),
  COALESCE((SELECT MAX(CAST(LEFT(employee_number, 6) AS UNSIGNED)) FROM employees WHERE employee_number REGEXP '^[0-9]{12}$'), 0),
  COALESCE((SELECT MAX(code_counter) FROM employee_career_records), 0)) WHERE sequence_id = 1;

CREATE TRIGGER reserve_employee_code_insert AFTER INSERT ON employees FOR EACH ROW
  UPDATE employee_internal_code_sequence SET last_counter = GREATEST(last_counter,
    CASE WHEN NEW.internal_code REGEXP '^[0-9]{12}$' THEN CAST(LEFT(NEW.internal_code, 6) AS UNSIGNED) ELSE 0 END,
    CASE WHEN NEW.employee_number REGEXP '^[0-9]{12}$' THEN CAST(LEFT(NEW.employee_number, 6) AS UNSIGNED) ELSE 0 END)
  WHERE sequence_id = 1;

CREATE TRIGGER reserve_employee_code_update AFTER UPDATE ON employees FOR EACH ROW
  UPDATE employee_internal_code_sequence SET last_counter = GREATEST(last_counter,
    CASE WHEN NEW.internal_code REGEXP '^[0-9]{12}$' THEN CAST(LEFT(NEW.internal_code, 6) AS UNSIGNED) ELSE 0 END,
    CASE WHEN NEW.employee_number REGEXP '^[0-9]{12}$' THEN CAST(LEFT(NEW.employee_number, 6) AS UNSIGNED) ELSE 0 END)
  WHERE sequence_id = 1;
