ALTER TABLE document_catalog_types
    ADD COLUMN template_key VARCHAR(100) NULL,
    ADD COLUMN template_review_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN request_fields JSON NULL;

ALTER TABLE leave_type_catalog
    ADD COLUMN template_key VARCHAR(100) NULL,
    ADD COLUMN template_review_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN request_fields JSON NULL,
    ADD COLUMN balance_type_id INT NULL,
    ADD KEY idx_leave_catalog_balance_type (balance_type_id),
    ADD CONSTRAINT fk_leave_catalog_balance_type FOREIGN KEY (balance_type_id)
        REFERENCES leave_types(leave_type_id);

UPDATE document_catalog_types SET active = FALSE,
    retired_at = COALESCE(retired_at, UTC_TIMESTAMP(3))
WHERE type_id IN ('workCertificate', 'salaryCertificate', 'employmentCertificate');

INSERT INTO document_catalog_types
    (type_id, kind, name_fr, name_en, name_ar, template_key, request_fields)
VALUES
    ('formerWorkCertificate', 'certificat', 'Certificat de travail (ancien employé)',
     'Work certificate (former employee)', 'شهادة عمل (موظف سابق)', 'work-certificate',
     JSON_ARRAY(JSON_OBJECT('key', 'purpose', 'labelKey', 'paperPurpose', 'type', 'text', 'required', FALSE, 'maxLength', 500))),
    ('workVisaAttestation', 'attestation', 'Attestation de travail pour visa',
     'Employment attestation for visa', 'شهادة عمل لطلب التأشيرة', 'visa-attestation',
     JSON_ARRAY(JSON_OBJECT('key', 'purpose', 'labelKey', 'paperPurpose', 'type', 'text', 'required', FALSE, 'maxLength', 500))),
    ('employmentDeclaration', 'attestation', 'Déclaration de travail',
     'Employment declaration', 'إقرار بالعمل', 'employment-declaration',
     JSON_ARRAY(JSON_OBJECT('key', 'purpose', 'labelKey', 'paperPurpose', 'type', 'text', 'required', FALSE, 'maxLength', 500))),
    ('installationMinutes', 'autre', 'Procès-verbal d’installation',
     'Appointment minutes', 'محضر تنصيب', 'installation-minutes',
     JSON_ARRAY(JSON_OBJECT('key', 'purpose', 'labelKey', 'paperPurpose', 'type', 'text', 'required', FALSE, 'maxLength', 500)));

INSERT INTO leave_types (name, default_days, description) VALUES
    ('Congé annuel ministère', NULL, 'ministry-template-v1:ministryAnnual'),
    ('Congé annuel hors du territoire national', NULL, 'ministry-template-v1:ministryAnnualAbroad'),
    ('Congé exceptionnel', NULL, 'ministry-template-v1:ministryExceptional'),
    ('Congé exceptionnel - naissance', 3, 'ministry-template-v1:ministryBirth'),
    ('Congé exceptionnel - circoncision', 3, 'ministry-template-v1:ministryCircumcision'),
    ('Congé exceptionnel - mariage', 3, 'ministry-template-v1:ministryMarriage'),
    ('Congé exceptionnel - décès', 3, 'ministry-template-v1:ministryDeath'),
    ('Congé de maternité', NULL, 'ministry-template-v1:ministryMaternity'),
    ('Congé de maladie', NULL, 'ministry-template-v1:ministrySick');

INSERT INTO leave_type_catalog
    (type_id, leave_type_id, name_en, name_ar, requires_balance, balance_type_id,
     template_key, template_review_required, request_fields)
SELECT seed.type_id, leave_row.leave_type_id, seed.name_en, seed.name_ar, seed.requires_balance,
       CASE WHEN seed.balance_type_id IS NULL THEN NULL ELSE balance.leave_type_id END,
       seed.template_key, seed.template_review_required, seed.request_fields
FROM (
    SELECT 'ministryAnnual' AS type_id, 'ministry-template-v1:ministryAnnual' AS source_marker,
        'Annual leave' AS name_en, 'عطلة سنوية' AS name_ar, TRUE AS requires_balance,
        'ministryAnnual' AS balance_type_id, 'annual-leave' AS template_key,
        FALSE AS template_review_required, CAST(NULL AS JSON) AS request_fields
    UNION ALL SELECT 'ministryAnnualAbroad', 'ministry-template-v1:ministryAnnualAbroad',
        'Annual leave outside the national territory', 'عطلة سنوية صالحة خارج التراب الوطني', TRUE,
        'ministryAnnual', 'annual-leave-abroad', FALSE, NULL
    UNION ALL SELECT 'ministryExceptional', 'ministry-template-v1:ministryExceptional', 'Exceptional leave',
        'عطلة استثنائية', FALSE, NULL, 'exceptional-leave', TRUE,
        JSON_ARRAY(JSON_OBJECT('key', 'eventDate', 'labelKey', 'paperEventDate', 'type', 'date', 'required', FALSE))
    UNION ALL SELECT 'ministryBirth', 'ministry-template-v1:ministryBirth', 'Exceptional leave - birth',
        'عطلة استثنائية - ازدياد طفل', FALSE, NULL, 'birth-leave', FALSE,
        JSON_ARRAY(JSON_OBJECT('key', 'eventDate', 'labelKey', 'paperEventDate', 'type', 'date', 'required', FALSE))
    UNION ALL SELECT 'ministryCircumcision', 'ministry-template-v1:ministryCircumcision', 'Exceptional leave - circumcision',
        'عطلة استثنائية - ختان طفل', FALSE, NULL, 'circumcision-leave', FALSE,
        JSON_ARRAY(JSON_OBJECT('key', 'eventDate', 'labelKey', 'paperEventDate', 'type', 'date', 'required', FALSE))
    UNION ALL SELECT 'ministryMarriage', 'ministry-template-v1:ministryMarriage', 'Exceptional leave - marriage',
        'عطلة استثنائية - زواج', FALSE, NULL, 'marriage-leave', FALSE,
        JSON_ARRAY(JSON_OBJECT('key', 'eventDate', 'labelKey', 'paperEventDate', 'type', 'date', 'required', FALSE))
    UNION ALL SELECT 'ministryDeath', 'ministry-template-v1:ministryDeath', 'Exceptional leave - death',
        'عطلة استثنائية - وفاة', FALSE, NULL, 'death-leave', FALSE,
        JSON_ARRAY(JSON_OBJECT('key', 'eventDate', 'labelKey', 'paperEventDate', 'type', 'date', 'required', FALSE),
          JSON_OBJECT('key', 'relationship', 'labelKey', 'paperRelationship', 'type', 'text', 'required', FALSE, 'maxLength', 200))
    UNION ALL SELECT 'ministryMaternity', 'ministry-template-v1:ministryMaternity', 'Maternity leave',
        'عطلة أمومة', FALSE, NULL, 'maternity-leave', TRUE,
        JSON_ARRAY(JSON_OBJECT('key', 'medicalCertificateDate', 'labelKey', 'paperMedicalCertificateDate', 'type', 'date', 'required', FALSE))
    UNION ALL SELECT 'ministrySick', 'ministry-template-v1:ministrySick', 'Sick leave', 'عطلة مرضية',
        FALSE, NULL, 'sick-leave', FALSE,
        JSON_ARRAY(JSON_OBJECT('key', 'medicalCertificateDate', 'labelKey', 'paperMedicalCertificateDate', 'type', 'date', 'required', FALSE))
) AS seed
JOIN leave_types leave_row ON leave_row.description = seed.source_marker
LEFT JOIN leave_types balance ON balance.description = 'ministry-template-v1:ministryAnnual';


INSERT INTO audit_logs
    (user_id, action_type, entity_type, action_status, description, old_values, new_values)
VALUES
    (NULL, 'UPDATE', 'MINISTRY_CATALOG_MIGRATION', 'SUCCESS',
     'Migration 014 installed ministry document and leave catalog templates and retired only seeded legacy document types.',
     JSON_OBJECT('retiredDocumentTypes', JSON_ARRAY('workCertificate', 'salaryCertificate', 'employmentCertificate')),
     JSON_OBJECT('retiredDocumentTypes', JSON_ARRAY('workCertificate', 'salaryCertificate', 'employmentCertificate'),
       'documentTemplateTypes', JSON_ARRAY('formerWorkCertificate', 'workVisaAttestation', 'employmentDeclaration', 'installationMinutes'),
       'leaveTemplateTypes', JSON_ARRAY('ministryAnnual', 'ministryAnnualAbroad', 'ministryExceptional', 'ministryBirth', 'ministryCircumcision', 'ministryMarriage', 'ministryDeath', 'ministryMaternity', 'ministrySick')));
