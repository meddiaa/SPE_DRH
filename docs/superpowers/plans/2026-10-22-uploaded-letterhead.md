# Uploaded shared DOCX letterhead

Replace the four-field-only UI with a DOCX selector. Keep one shared, immutable, audited active revision and existing issuance fingerprint fencing. Support a Word header or a document containing only the header design. Preserve fonts, formatting, logo and header spacing through Word's formatted-range copy; preserve the generated document body and existing issued PDFs.

- [x] Validate bounded DOCX packages, reject active/external content, extract only header and required image/style/font dependencies into a private sanitized DOCX.
- [x] Add migration 031 for retained uploaded bytes; keep old text revisions readable. Publish raw DOCX only after admin/CSRF/fresh authority, version/reason/confirmation checks; provide an authorized source download.
- [x] Replace the header UI with file selection/review and translated guidance. Preserve selected files across language/redraws in private memory.
- [x] Pass the sanitized source through the existing isolated converter and replace header ranges with their source formatting.
- [x] Run focused upload/security/API/browser and real Word conversion checks. Per the user's request, defer the full regression/stress suite and report that scope clearly. Update documentation and activate locally without changing the original active header.

## Evidence and limits

- Focused sanitizer/admin-controller/private-converter command: 30 passed; one optional installed-Word test disabled in that command. Separate actual Word conversions succeeded for custom text, a French visa attestation using a body-only design, and an Arabic work certificate. A changed header font appeared in the PDF.
- Disposable MySQL on port 64140: admin integration and actual AR/FR/EN browser upload/review/publication/reopen passed after the sanitizer fixes. Includes authorization/CSRF, source-download denial, malformed upload, conflicts, audit rollback, restart persistence, issuance source handoff and issued-file retention. Disposable database stopped afterward.
- Independent review found and fixed actual-inflation bounds, pre-DOM markup budgets and retained comment/revision metadata. Final bounded handoff review found no blockers.
- Migration 031 applied locally, portal restarted and read-only browser check confirmed the upload editor on port 3000. Active version remains 0; no test design published in the normal database.
- Fonts must be available/embedded. Only ordinary one-section DOCX designs with supported image/font parts are accepted; active/external content and tracked revisions are rejected. Word must render the uploaded header within its page geometry; a taller header can increase top margin/page count. Review shows filename, not a rendered PDF preview.
- Full regression/load verification deferred at the user's explicit request. No original assets or already issued PDFs modified; no commit requested.
