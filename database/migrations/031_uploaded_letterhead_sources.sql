ALTER TABLE ministry_letterhead_revisions
    ADD COLUMN uploaded_docx MEDIUMBLOB NULL,
    ADD COLUMN uploaded_file_name VARCHAR(180) NULL;
