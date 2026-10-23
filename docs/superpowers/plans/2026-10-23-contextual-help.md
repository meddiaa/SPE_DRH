# Contextual help implementation plan

**Goal:** Hide optional UI guidance behind consistent help icons, available on hover, keyboard focus and touch, across Arabic, French and English.

**Architecture:** One browser UI controller enhances existing optional guidance and adds field-specific help. Preserve labels, field descriptions, entered values, validation, authorization and critical notices. Use native top-layer popovers to avoid clipping in forms, tables and dialogs; no dependencies or backend changes.

## Tasks

- [x] Add a failing browser regression for default-hidden, hover/focus/touch help, Escape/outside dismissal, RTL/mobile positioning, dynamic redraws, and preserved errors/values.
- [x] Add `src/ui/tooltips.js`, shared CSS and translated help; install once in normal/presentation entry points and allowlist only the public UI module.
- [x] Enhance optional `.help-text`, `.section-note`, `.status-guidance` and page introductions; exempt essential messages, live calculation/error feedback and interactive content. Add targeted tips without exposing identifier-generation rules.
- [x] Verify affected UI workflows and required regression gates; review the bounded change and update UI guidelines plus HTML documentation.

## Constraints and review focus

- No hover-only information: keyboard and touch must work; Escape dismisses help before closing its containing dialog.
- No hidden validation/status/permission failures, confirmation warnings, rejected-request reasons or submitted data.
- Tooltips must remain readable above dialogs and inside narrow RTL viewports, support hovering their own content and not trigger form submission or rerender.
- Repeated redraws and list updates must not duplicate icons/listeners or retain detached private content.
- Use existing escaped DOM content and text nodes only; no HTML interpolation of tip text, remote resources, persistence or new framework.
- Preserve unrelated dirty files from the previous numeric-policy/documentation task. No commit requested.

## Verification and review

- The browser regression initially failed before the controller existed. Later regressions reproduced hidden live-status feedback and a retained tooltip role after an essential-message transition; both were fixed and passed before completion.
- Independent review caught actual request-status pills inside page headings and review calculation errors being classified as help. Both now remain visible. Dynamic status/alert transitions preserve IDs, descriptions and input values; essential restoration clears only the enhancer-owned tooltip role.
- Focused calculation/reference/browser checks: 33 passed. Browser coverage uses synthetic data on an ephemeral loopback server: actual hover, CDP touch in AR/FR/EN, keyboard focus/Escape, outside dismissal, mobile bounds, an overflow-clipped dialog, repeated redraws, live-message transitions and all three workspaces.
- `npm.cmd test`: **770 tests passed, zero failures/skips**, plus **six smoke checks**. Used only disposable MySQL on port 64140 with the separate reference-data variables, all browser gates and installed Word conversion enabled.
- After the final essential-restoration fix, `npm.cmd run test:ui` passed **314 tests, zero failures/skips**, plus the six smoke checks again. No backend/authorization behavior was changed by that fix.
- The verified local portal was restarted to activate its updated public-file allowlist. Fresh checks: `/` 200, `/health/ready` 200, `/src/ui/tooltips.js` 200, unauthenticated `/api/hr/employees` 401. No database migration or personnel-data change was needed for this feature.
- UI guidelines and HTML documentation updated. `git diff --check` passed. Existing numeric-policy edits and the user's documentation color were preserved; no commit was made.
