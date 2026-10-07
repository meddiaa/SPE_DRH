# Import initial du personnel et des directions

This import is intended for a **DRH-approved export**. The original `BDD.sql` and the organigram image describe structure; neither is an authoritative employee list. Keep source files outside the repository and do not commit employee data.

## Source files

Provide two UTF-8 CSV files with these exact headers, in this order. Quoted fields may contain commas. The `code` assigned to each direction must remain stable across imports.

**directions.csv**

```csv
code,name,direction_type,parent_code,description
DG-EXEMPLE,Direction générale fictive,DIRECTION_GENERALE,,
DRH-EXEMPLE,Direction fictive des ressources humaines,DIRECTION_NORMALE,DG-EXEMPLE,
SDP-EXEMPLE,Sous-direction fictive du personnel,SOUS_DIRECTION,DRH-EXEMPLE,
```

Allowed direction types are `DIRECTION_GENERALE`, `DIRECTION_NORMALE`, and `SOUS_DIRECTION`. A general direction is at the root; a normal direction may be at the root or beneath a general direction; a sub-direction must be beneath a normal direction or another sub-direction. Include all ancestors in the same directions file.

**employees.csv** (fictional example only)

```csv
employee_number,first_name,last_name,date_of_birth,place_of_birth,email,phone,recruitment_date,direction_code,employment_status
EMP-EXEMPLE-001,Amine,Benali,1990-01-02,Alger,amine@example.invalid,,2020-03-04,SDP-EXEMPLE,ACTIVE
```

`employee_number`, names, and `date_of_birth` are required. The direction code and work email may be blank, but an employee without a verified work email cannot pass the current account-approval identity check. Dates use `YYYY-MM-DD`. Status defaults to `ACTIVE` if blank; allowed values are `ACTIVE`, `SUSPENDED`, `ON_LEAVE`, `RETIRED`, and `TERMINATED`. Position and grade are outside this initial import and remain empty until an approved reference source is available.

The optional final column `internal_code` is accepted after `employment_status`. It is separate from `employee_number`; leading zeroes are preserved. Values may contain 1–64 ASCII letters, digits, dots, underscores or hyphens. Empty values remain unassigned. Codes must be unique and cannot be taken from another employee. Replaying a ten-column source preserves an existing code; supplying a conflicting code rejects the import. Existing employees are never overwritten by the importer.

Run migration 007 before using internal-code searches. New official codes will use a database sequence after the ministry confirms its coding rules; the UI does not allocate identifiers.

## Review, then apply

Use a dedicated development database with `DB_SEED_DEMO=0`. Run migrations first. The command performs a **dry run by default**, reports counts only, and does not print names or CSV contents:

```powershell
npm.cmd run db:migrate
npm.cmd run db:import-personnel -- --directions "C:\secure\directions.csv" --employees "C:\secure\employees.csv" --source "DRH approved export 2026-09"
```

Review the row counts and the source with the DRH. Then repeat the command with `--apply`:

```powershell
npm.cmd run db:import-personnel -- --directions "C:\secure\directions.csv" --employees "C:\secure\employees.csv" --source "DRH approved export 2026-09" --apply
```

The import validates both files before writing and commits all inserts in one transaction. Repeating identical files leaves existing personnel unchanged. A conflicting employee number, email, or direction code rejects the entire import; the tool never silently overwrites existing personnel or deletes records. Each applied batch stores source hashes, counts, and the MySQL principal. Inserted rows receive audit events. The source label is operator-provided metadata, not proof that a file was officially approved.

The RH **Employés** page lists imported employees with server-side search and pagination. Opening a dossier reads personal fields and recorded career events; each list and dossier read is audited. Career changes are recorded through the separate **Carrières** screen as new, dated decisions. Employee identity fields are not editable through the website.
