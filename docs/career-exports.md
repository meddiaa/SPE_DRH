# Career register exports and printable dossiers

## Using the RH screens

1. Sign in as RH and open a career register: civil status, initial recruitment, or current administrative status.
2. Set the usual search and filters, then select **Export to Excel** and confirm. The XLSX contains every matching saved record, including records beyond the displayed page, with that register's workbook column order. The limit is 1,000 records per file; a larger result requires narrower filters and is never silently truncated.
3. Open a saved employee record. Select the purple **Print employee record** button beside Next and Close on the first form step, then confirm. The button disappears on subsequent steps and returns when you go back to the first step. The browser opens an isolated print window containing all three saved career sections. Missing sections are identified explicitly. Use the browser's printer or Save as PDF option.

Both outputs follow the selected Arabic, French or English language. Arabic output uses RTL layout; identifiers keep their original digit order. Excel preserves leading zeros and all 18 NIN digits as text. These outputs contain saved values, not unsaved edits or newly recalculated scales.

Printing uses a compact A4 layout without a separate cover sheet. Sections and groups can continue across pages to use available space; headings stay with their following content and individual label/value rows stay together. Field text remains at 10.5 pt and no saved fields are removed to reduce page count.

The dossier is an **internal personnel report**, not a signed ministry decision or an approved official document template. XLSX exports contain values, not VBA, macros or the original workbook formulas. Presentation mode has no database connection and does not expose these actions.

## Authorization and traceability

- Only authenticated RH accounts with `employees.view` can request outputs. Employee and administrator accounts cannot use these endpoints, including by changing the employee ID or forging a UI action.
- Both endpoints require POST, the current session's CSRF token, a same-origin request, strict input validation and the configured personnel encryption key.
- Data is read from MySQL through the existing career record layer, using saved reference snapshots. File generation and the audit insert happen inside the same database transaction. No personnel output is delivered if generation, audit insertion or commit fails.
- `CAREER_REGISTER_EXPORT` records the actor, time, IP, section, language, employee IDs and record versions, result count and SHA-256 of the emitted bytes. `CAREER_DOSSIER_PRINT` records the employee, three record versions, language and checksum. Filters, NIN, NSS, addresses and document contents are not copied into these audit payloads.
- A print audit records preparation of the dossier for printing; a browser cannot prove that a printer produced a physical copy or that the user kept a PDF.
- Responses are `no-store` and `nosniff`. Printable values are escaped and the document forbids scripts and remote resources. Fonts and print CSS are served locally. Excel cells are literal text, so formula-like input is not executed.
- No generated output is written to a server directory. Temporary browser URLs and print windows are cleared on completion, navigation or sign-out. Downloaded files and physical copies require the ministry's normal personnel document handling rules.

## Code map

| Responsibility | Files |
| --- | --- |
| UI buttons, confirmation and request lifecycle | `src/features/hr/career-export-components.js`, `career-export-controller.js` |
| Server permissions, input checks and response headers | `server/features/career-exports.mjs` |
| Register columns, option labels and output adapters | `server/db/career-exports.mjs` |
| Transactional reads and output audit | `server/db/career-records.mjs` |
| XLSX format writer | `server/lib/career-xlsx.mjs` |
| Printable markup and styles | `server/lib/career-print.mjs`, `src/features/hr/career-print.css` |

The existing `audit_logs` and career tables are sufficient; this change adds no migration or dependency.

## Verification

`npm.cmd test` includes format, authorization, CSRF, filter, overflow, audit rollback, stale-response and UI confirmation tests. Database integration tests use disposable schemas and dedicated `TEST_DB_*` credentials, never the live personnel database.

`node tests/ui/career-record.browser.mjs` additionally exercises the real login and saved career records, cancel/Escape, Excel download, print isolation, local CSS/fonts under CSP, all three languages and Chrome PDF rendering. It requires Chrome and the dedicated test database credentials.

`npm.cmd run test:print` runs the print renderer tests and a standalone Chrome pagination regression using synthetic records, without MySQL credentials. It verifies that page one contains dossier fields, the full test dossier fits within four A4 pages in all three languages, and every saved field is retained. Actual page count depends on record contents and printer settings.

Generated synthetic XLSX files were also opened successfully in desktop Microsoft Excel in Arabic, French and English, verifying exact identifiers, RTL and inert formula-like text.
