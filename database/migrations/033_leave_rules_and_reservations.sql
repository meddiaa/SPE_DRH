ALTER TABLE leave_type_catalog
    ADD COLUMN rules_version INT UNSIGNED NOT NULL DEFAULT 1,
    ADD CONSTRAINT chk_leave_catalog_rules_version CHECK (rules_version >= 1);

ALTER TABLE leave_requests
    ADD COLUMN rules_snapshot JSON NULL,
    ADD COLUMN rules_review_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD UNIQUE KEY uq_leave_request_employee (leave_request_id, employee_id);

CREATE TABLE leave_request_reservations (
    leave_request_id BIGINT NOT NULL,
    employee_id INT NOT NULL,
    balance_type_id INT NOT NULL,
    year INT NOT NULL,
    days INT NOT NULL,
    status ENUM('ACTIVE', 'CONSUMED', 'RELEASED') NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (leave_request_id, year),
    KEY idx_leave_reservation_pool (employee_id, balance_type_id, year, status, leave_request_id),
    CONSTRAINT fk_leave_reservation_request_employee
        FOREIGN KEY (leave_request_id, employee_id)
        REFERENCES leave_requests (leave_request_id, employee_id),
    CONSTRAINT fk_leave_reservation_balance_type
        FOREIGN KEY (balance_type_id) REFERENCES leave_types (leave_type_id),
    CONSTRAINT chk_leave_reservation_days CHECK (days BETWEEN 1 AND 366),
    CONSTRAINT chk_leave_reservation_year CHECK (year BETWEEN 1900 AND 2100)
);

CREATE TEMPORARY TABLE tmp_leave_legacy_rules AS
SELECT r.leave_request_id, r.employee_id, r.leave_type_id, r.start_date, r.end_date,
    r.requested_days, r.status, r.submitted_at,
    c.type_id, c.name_en, c.name_ar, c.template_key, c.requires_balance,
    c.rules_version, l.name AS name_fr, l.default_days,
    COALESCE(c.balance_type_id, c.leave_type_id) AS balance_type_id,
    bc.type_id AS balance_type_key,
    DATEDIFF(r.end_date, r.start_date) + 1 AS period_days,
    CASE WHEN c.template_key IN ('birth-leave', 'circumcision-leave', 'marriage-leave', 'death-leave') THEN 3
         WHEN c.template_key = 'maternity-leave' THEN 150 ELSE NULL END AS fixed_days,
    DATE(DATE_ADD(r.submitted_at, INTERVAL 1 HOUR)) AS submitted_on
FROM leave_requests r
JOIN leave_types l ON l.leave_type_id = r.leave_type_id
LEFT JOIN leave_type_catalog c ON c.leave_type_id = r.leave_type_id
LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = COALESCE(c.balance_type_id, c.leave_type_id);

UPDATE leave_requests r
JOIN tmp_leave_legacy_rules p ON p.leave_request_id = r.leave_request_id
SET r.rules_snapshot = CASE WHEN p.type_id IS NULL THEN NULL ELSE JSON_OBJECT(
    'typeId', p.type_id,
    'names', JSON_OBJECT('fr', p.name_fr, 'en', p.name_en, 'ar', p.name_ar),
    'maxDays', CASE WHEN p.fixed_days IS NOT NULL THEN p.fixed_days ELSE p.default_days END,
    'fixedDays', p.fixed_days,
    'requiresBalance', p.requires_balance,
    'balanceTypeId', CASE WHEN p.requires_balance THEN p.balance_type_id ELSE NULL END,
    'balanceTypeKey', CASE WHEN p.requires_balance THEN p.balance_type_key ELSE NULL END,
    'templateKey', p.template_key,
    'submittedOn', p.submitted_on,
    'rulesVersion', p.rules_version
) END;

CREATE TEMPORARY TABLE tmp_leave_expected_charges (
    leave_request_id BIGINT NOT NULL,
    employee_id INT NOT NULL,
    balance_type_id INT NOT NULL,
    year INT NOT NULL,
    days INT NOT NULL,
    PRIMARY KEY (leave_request_id, year)
);

INSERT INTO tmp_leave_expected_charges (leave_request_id, employee_id, balance_type_id, year, days)
SELECT p.leave_request_id, p.employee_id, p.balance_type_id, YEAR(p.start_date) + seq.offset_year,
    DATEDIFF(
        LEAST(p.end_date, STR_TO_DATE(CONCAT(YEAR(p.start_date) + seq.offset_year, '-12-31'), '%Y-%m-%d')),
        GREATEST(p.start_date, STR_TO_DATE(CONCAT(YEAR(p.start_date) + seq.offset_year, '-01-01'), '%Y-%m-%d'))
    ) + 1
FROM tmp_leave_legacy_rules p
JOIN (
    SELECT 0 AS offset_year UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL
    SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL
    SELECT 9 UNION ALL SELECT 10
) seq ON YEAR(p.start_date) + seq.offset_year <= YEAR(p.end_date)
WHERE p.type_id IS NOT NULL
  AND p.start_date BETWEEN '1900-01-01' AND '2100-12-31'
  AND p.end_date BETWEEN '1900-01-01' AND '2100-12-31'
  AND p.end_date >= p.start_date
  AND p.period_days BETWEEN 1 AND 3650
  AND p.balance_type_id IS NOT NULL;

CREATE TEMPORARY TABLE tmp_leave_expected_totals AS
SELECT leave_request_id, SUM(days) AS days
FROM tmp_leave_expected_charges
GROUP BY leave_request_id;

UPDATE leave_requests r
JOIN tmp_leave_expected_totals totals ON totals.leave_request_id = r.leave_request_id
SET r.requested_days = totals.days
WHERE r.requested_days IS NULL;

INSERT INTO leave_request_charges (leave_request_id, year, days)
SELECT expected.leave_request_id, expected.year, expected.days
FROM tmp_leave_expected_charges expected
LEFT JOIN leave_request_charges existing
    ON existing.leave_request_id = expected.leave_request_id AND existing.year = expected.year
WHERE existing.leave_request_id IS NULL;

CREATE TEMPORARY TABLE tmp_leave_charge_issues AS
SELECT DISTINCT ch.leave_request_id
FROM leave_request_charges ch
LEFT JOIN tmp_leave_expected_charges expected
    ON expected.leave_request_id = ch.leave_request_id AND expected.year = ch.year
WHERE expected.leave_request_id IS NULL OR expected.days <> ch.days;

UPDATE leave_requests r
LEFT JOIN tmp_leave_legacy_rules p ON p.leave_request_id = r.leave_request_id
LEFT JOIN tmp_leave_expected_totals totals ON totals.leave_request_id = r.leave_request_id
SET r.rules_review_required = (r.status = 'SUBMITTED' AND COALESCE((
    p.type_id IS NULL OR p.submitted_at IS NULL OR p.submitted_on IS NULL OR
    p.start_date < '1900-01-01' OR p.start_date > '2100-12-31' OR
    p.end_date < '1900-01-01' OR p.end_date > '2100-12-31' OR
    p.end_date < p.start_date OR p.period_days NOT BETWEEN 1 AND 3650 OR
    (p.fixed_days IS NOT NULL AND p.period_days <> p.fixed_days) OR
    p.template_key = 'exceptional-leave' OR
    (p.requires_balance = TRUE AND p.balance_type_key IS NULL) OR
    ((p.template_key IS NULL OR p.template_key NOT IN ('sick-leave', 'maternity-leave'))
      AND p.start_date < p.submitted_on) OR
    (p.fixed_days IS NULL AND (p.default_days IS NULL OR p.period_days > p.default_days)) OR
    (p.requested_days IS NOT NULL AND p.requested_days <> p.period_days) OR
    (p.requires_balance = TRUE AND (p.balance_type_id IS NULL OR totals.days IS NULL OR totals.days <> p.period_days)) OR
    EXISTS (SELECT 1 FROM tmp_leave_charge_issues issues WHERE issues.leave_request_id = r.leave_request_id)
), TRUE));

INSERT INTO leave_request_reservations
    (leave_request_id, employee_id, balance_type_id, year, days, status)
SELECT expected.leave_request_id, expected.employee_id, expected.balance_type_id, expected.year,
    expected.days,
    CASE r.status WHEN 'SUBMITTED' THEN 'ACTIVE' WHEN 'APPROVED' THEN 'CONSUMED' ELSE 'RELEASED' END
FROM tmp_leave_expected_charges expected
JOIN leave_requests r ON r.leave_request_id = expected.leave_request_id
LEFT JOIN tmp_leave_legacy_rules p ON p.leave_request_id = expected.leave_request_id
LEFT JOIN tmp_leave_charge_issues issues ON issues.leave_request_id = expected.leave_request_id
WHERE r.status IN ('SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED')
  AND p.requires_balance = TRUE
  AND p.balance_type_key IS NOT NULL
  AND issues.leave_request_id IS NULL;

INSERT INTO audit_logs (action_type, entity_type, action_status, description, new_values)
SELECT 'OTHER', 'LEAVE_RESERVATION_MIGRATION', 'SUCCESS',
    'Migration 033 pinned leave rules and backfilled per-year reservation history.',
    JSON_OBJECT(
      'activeReservations', (SELECT COUNT(*) FROM leave_request_reservations WHERE status = 'ACTIVE'),
      'consumedReservations', (SELECT COUNT(*) FROM leave_request_reservations WHERE status = 'CONSUMED'),
      'releasedReservations', (SELECT COUNT(*) FROM leave_request_reservations WHERE status = 'RELEASED'),
      'requestsRequiringReview', (SELECT COUNT(*) FROM leave_requests WHERE rules_review_required = TRUE)
    );

DROP TEMPORARY TABLE tmp_leave_expected_totals;
DROP TEMPORARY TABLE tmp_leave_expected_charges;
DROP TEMPORARY TABLE tmp_leave_charge_issues;
DROP TEMPORARY TABLE tmp_leave_legacy_rules;
