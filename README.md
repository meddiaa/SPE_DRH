# Portail RH — prototype avec authentification Node.js

This repository is a local prototype for the ministry HR portal. Login, account requests, admin review, and role routing use a Node.js server. Employee records, document requests, and RH processing shown after login are still fictional browser data.

## Run locally

Use Node.js 24 or newer:

```powershell
npm.cmd start
```

Open `http://127.0.0.1:3000/`. Use this Node server rather than a generic static server: the login page needs its authentication API.

After changing server files, stop and restart `npm.cmd start` before refreshing the browser. The server loads its list of allowed browser modules at startup; an older process can return 404 for a newly added module and leave the page blank. Restarting discards the prototype data held only in server memory.

The following accounts are **development-only** and use the exact credentials requested for the sketch:

| Role | Username | Password |
| --- | --- | --- |
| Administration | `admin` | `admin` |
| RH | `rh@example.com` | `rhrh` |
| Employee | `employee@example.com` | `employee` |

The server is restricted to a loopback address and refuses to start with these accounts when `NODE_ENV=production`. Never expose this development server to a network or use these passwords for real staff.

## What works

- The server checks passwords, creates and invalidates sessions, and assigns each account its role.
- The frontend opens `/admin`, `/rh`, or `/employee` from the server-returned role. There is no browser role switch.
- Direct requests to another role's route are denied by the server.
- A visitor can request an employee account in a popup using their employee number, name, birth date, work email, optional phone, and a new password. The password is hashed before the request is stored.
- An administrator can view pending requests and approve or reject them. Approval requires confirmation of an official HR record check **and an explicit role choice**. Rejection requires a reason in a popup. The decision event identifies the administrator and assigned role when applicable; the event log does not contain the rejection reason or password data.
- An applicant who signs in with the correct password sees whether their request is pending or rejected; a rejected applicant sees the administrator's reason. Wrong credentials receive the same generic error as an unknown account. Approved applicants can sign in directly. The rejected request's password hash is retained for this status check until a new application supersedes it.
- Administrators have separate **Demandes de comptes** and **Utilisateurs** navigation pages. Each list has local search and a status or role filter. Approval requires choosing one of the three fixed roles: Employee, RH, or Administration. The server checks access to account review and account listings.
- Under **Catalogue des documents**, administrators can search and filter the catalog. The add form opens in a dialog, followed by a separate confirmation before submission. Removing a type also requires confirmation. The server validates both actions, enforces administrator permission and CSRF, and records each action in its event log. A removed type is retired from employee choices while its title remains available for earlier requests.
- Under **Types de congés**, administrators can create French, English, and Arabic leave names with a proposed duration in whole days, then search, filter, and retire types. Add and retire actions use confirmation dialogs. The proposed duration corresponds to `leave_types.default_days` in the database sketch; individual leave balances and dated requests are not implemented yet.
- French, English, and Arabic interface text and right-to-left Arabic layout remain available.
- In the RH workspace, **Carrières** opens a searchable, read-only sketch of two fictional employee dossiers. Each dossier shows the current grade, post and direction, plus a dated history of decisions. Sign in with the RH demo account above, then select **Carrières** to present it. The disabled **Ajouter une décision** control indicates a possible future workflow; no career record is loaded from or saved to the database.
- In the RH workspace, **Paie** opens a read-only sketch with a period selector, fictional employee list, and an example pay breakdown. The list hides individual amounts; the detail shows illustrative totals and pay elements. A paid example shows payslip metadata, while preview and download remain disabled. No payroll record or payslip file is loaded from the database.
- Document requests and RH actions remain a frontend demonstration and are reset on sign-out or reload.

Account requests, approved accounts, and catalog changes currently live **in server memory** and disappear when the Node process restarts. Document requests are still browser-only demonstrations, not submitted to the Node server. There are no notifications yet. Use fictional identity data only in this local prototype.

## Check the implementation

```powershell
npm.cmd test
```

The backend tests cover the seed accounts, registration approval and rejection, password non-disclosure, duplicate requests, route access, CSRF, throttling, static file restrictions, and production startup refusal. Frontend smoke tests cover login, role routing, registration, admin review, sign-out, and the three languages.

## Code structure

See [docs/architecture.md](docs/architecture.md) for module responsibilities and where to add future features. The HTTP integration tests are in `tests/server.test.mjs`; the UI smoke tests are in `tests/ui/`. The original database sketch is copied unchanged to `database/reference/BDD.sql` for version control.

## Before any real deployment

Replace the local development accounts and in-memory account requests with a persistent store tied to `employees`, `users`, and `user_roles`; the current SQL schema also needs a table for pending account requests and review decisions. Match applicant details against the official HR employee record before approval. Use strong individual credentials and MFA, terminate TLS correctly, and connect document operations to server-side authorization and durable audit records. The existing browser-side document data is illustrative and must never be treated as protected employee information.
