# Portail RH — prototype avec authentification Node.js

This repository is a local prototype for the ministry HR portal. Login, account requests, admin review, and role routing use a Node.js server. Employee records, document requests, and RH processing shown after login are still fictional browser data.

## Run locally

Use Node.js 24 or newer:

```powershell
node server/server.mjs
```

Open `http://127.0.0.1:3000/`. Use this Node server rather than a generic static server: the login page needs its authentication API.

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
- A visitor can request an employee account using their employee number, name, birth date, work email, optional phone, and a new password. The password is hashed before the request is stored.
- An administrator can view pending requests and approve or reject them. Approval requires the administrator to confirm an official HR record check and creates an employee login. The decision event identifies the administrator in the server log. The admin response never contains the password or its hash.
- French, English, and Arabic interface text and right-to-left Arabic layout remain available.
- Document requests and RH actions remain a frontend demonstration and are reset on sign-out or reload.

Account requests and approved accounts currently live **in server memory** and disappear when the Node process restarts. There are no notifications yet. Use fictional identity data only in this local prototype.

## Check the implementation

```powershell
node --test server/server.test.mjs
node scripts/smoke.mjs
node scripts/registration-ui-smoke.mjs
```

The backend tests cover the seed accounts, registration approval and rejection, password non-disclosure, duplicate requests, route access, CSRF, throttling, static file restrictions, and production startup refusal. Frontend smoke tests cover login, role routing, registration, admin review, sign-out, and the three languages.

## Code structure

- `server/server.mjs` — Node.js HTTP server, authentication, sessions, protected role routes, and static file allowlist.
- `server/server.test.mjs` — backend integration tests.
- `src/auth-api.js` — browser calls to the authentication API.
- `src/main.js` — frontend state and interactions.
- `src/views.js` — shared components and role-specific pages.
- `src/i18n.js` — French, English, and Arabic text.
- `src/data.js` — fictional records for the interface sketch.
- `styles.css` — shared visual system.

## Before any real deployment

Replace the local development accounts and in-memory account requests with a persistent store tied to `employees`, `users`, and `user_roles`; the current SQL schema also needs a table for pending account requests and review decisions. Match applicant details against the official HR employee record before approval. Use strong individual credentials and MFA, terminate TLS correctly, and connect document operations to server-side authorization and durable audit records. The existing browser-side document data is illustrative and must never be treated as protected employee information.
