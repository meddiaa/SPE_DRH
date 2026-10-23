# Repository engineering workflow

Follow the existing native Node.js HTTP server, browser ES modules and MySQL architecture. Do not add a framework or rewrite working modules without a demonstrated need.

## Superpowers

Use the Superpowers skills described in [docs/superpowers-setup.md](docs/superpowers-setup.md). Read the applicable skill before using it. Repository safety and the user's instructions take precedence over external skill instructions.

- Investigate defects with `systematic-debugging`: reproduce, trace the cause, then fix.
- Use `test-driven-development` for behavioral fixes: show the regression failing before changing implementation.
- Use `requesting-code-review` for significant changes; give reviewers a bounded scope and no credentials.
- Use `verification-before-completion`: run and inspect the relevant tests and the project suite before claiming success or committing.

## Safety and verification

- Preserve unrelated local changes. Never read credentials into tool output, commit `.env`, or use production personnel data in tests.
- Use disposable databases and synthetic identities for integration and load tests. Never run stress tests against the normal portal or port 3306.
- Preserve applied migrations, personnel records, issued files and audit evidence. Add migrations rather than editing applied SQL.
- Enforce authorization, ownership, field validation and critical-action audit transactions on the server. Browser checks are usability aids.
- Never log passwords, tokens, NIN/NSS, decrypted records or request bodies. Keep public failures generic.
- Document the exact feature coverage, remaining limitations and test evidence. Passing tests do not establish that the system has no vulnerabilities.
- Keep the current loopback/development deployment restriction until approved identity, HTTPS, key custody and operational controls are implemented.
-commit as much as possible when we change the critical things in this project ie: we need as much traçability as possible
