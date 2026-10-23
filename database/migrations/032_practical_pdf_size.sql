ALTER TABLE document_files
    DROP CONSTRAINT chk_document_file_length,
    ADD CONSTRAINT chk_document_file_length CHECK (byte_length > 0 AND byte_length <= 5242880);
