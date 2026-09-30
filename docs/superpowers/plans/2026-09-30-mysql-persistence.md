# MySQL persistence implementation plan

**Goal:** Keep the existing Node API and three fixed roles while storing employees, accounts, applications, sessions, catalogs, workflow actions, and audit events in MySQL.

**Architecture:** `BDD.sql` remains an unchanged reference. Numbered SQL migrations create its schema in a selected MySQL database and add the application tables it lacks. A Node repository owns SQL and transactions; HTTP handlers retain validation and authorization. Demo identities are inserted only when explicitly enabled in development.

**Tech stack:** Node.js 24, `mysql2/promise`, MySQL 8.0 or compatible MariaDB, native Node tests.

**Constraints:** Never migrate an unknown existing database automatically. Fail closed when credentials or migrations are missing. Store password hashes and session token hashes, never plaintext passwords or bearer session tokens. Account approval must match an existing employee by number, name, and birth date and link to that employee in one transaction. Catalog retirement preserves historic labels. Keep SQL parameterized and audit writes durable.

## Steps

1. Add versioned baseline and extension migrations plus a checked migration runner. Test application on an isolated MySQL database and rejection of edited or partially applied migrations.
2. Add a repository for employees, accounts, applications, sessions, catalogs, workflow actions, and audit logs. Test restart persistence and identity mismatch against MySQL.
3. Replace in-memory server state in authentication, registration, catalog, and leave handlers with repository methods while preserving existing API responses and permissions.
4. Update configuration, development seeding, README, and tests. Run the complete HTTP and UI suites and a server restart integration test.
