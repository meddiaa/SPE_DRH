# Database files

`reference/BDD.sql` is an unchanged snapshot of the original SQL sketch from the parent `stage_ministere` folder. It is versioned here so future backend work can review the same schema as the application code. The current Node.js prototype does **not** connect to this database.

When persistence is implemented, add numbered, reviewable SQL migrations here rather than editing this snapshot in place. The first migration must include storage for pending account requests and their review decisions. Do not place employee records, database exports, or credentials in this repository.
