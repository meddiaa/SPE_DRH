# Superpowers for this repository

Superpowers is an agent development workflow, not a website dependency. It does not belong in the server's request path, and the website does not transmit personnel information to it.

Upstream: [obra/superpowers](https://github.com/obra/superpowers). Reviewed installation revision: `b739a8af570e10a95898f2bdf6cec97467fa6c12` (MIT license). Updates must be reviewed; do not silently execute a moving upstream installer.

## Codex setup

The following skills were installed in the developer's Codex skill directory using the built-in skill-installer. They are discoverable on the next Codex turn:

- `using-superpowers`
- `systematic-debugging`
- `test-driven-development`
- `verification-before-completion`
- `requesting-code-review`
- `dispatching-parallel-agents`
- `writing-plans`

For another workstation, use Codex's skill-installer with repository `obra/superpowers`, the revision above, and the matching `skills/<name>` paths. Alternatively install the official Superpowers plugin through Codex's plugin directory. Installation remains outside this application's dependencies; check the plugin revision before using it with sensitive work.

The checked-in [AGENTS.md](../AGENTS.md) makes the intended workflow explicit. Never put ministry records, credentials, exports or database backups in an agent prompt or external service. Use synthetic reproductions. Optional Superpowers visual companion services are unnecessary for this project; keep them disabled.

## Audit procedure

1. Inventory implemented routes, their callers and the stored entities they read or mutate.
2. Review each feature's role/ownership checks, validation, concurrent writes, failure handling and audit events.
3. Reproduce each confirmed defect with synthetic inputs; write a failing regression before the fix.
4. Keep fixes scoped and reuse existing shared guards, validators, transactions and controllers.
5. Run unit, disposable MySQL, browser and bounded synthetic load checks as applicable. Independently review significant fixes.
6. Report unresolved operational/policy requirements separately. Commit only reviewed work.
