# Development employee account

Create a one-time employee login for an existing employee whose civil, initial, and current career records have all been saved. The command adds a user, employee role, profile, and audit row in one transaction. It does not edit employee or career records and refuses an employee or username that already has an account.

Run from the repository root in a non-production environment:

```powershell
$env:NODE_ENV = "development"
npm run db:create-development-account -- --employee-number 000000001234 --username career.test.000000001234@example.com
```

The command loads local database settings through Node's `--env-file-if-exists=.env`, checks the migration state, and prints the username and generated password once as JSON. Save the password securely; it cannot be retrieved from the database. The account has only the `employee` role.
