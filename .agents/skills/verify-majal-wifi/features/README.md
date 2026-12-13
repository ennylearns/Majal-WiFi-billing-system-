# MAJAL WiFi Billing System verification map

This directory is the maintained source for verifying the user-facing behavior of MAJAL WiFi Billing System. Read this index before driving the app, then follow the matching feature file as the recipe.

## Baseline preconditions

- Launch the stack from the repo root with `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs launch` (default `uiUrl` = `http://127.0.0.1:5192`, `apiUrl` = `http://127.0.0.1:5191`, `dbSchema` = `verify`, real Payment Gateway sandboxes, hardware + email mocked).
- Run `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs doctor` and require `"ok": true` before driving any UI flow.
- Confirm `playwright-cli` is on `PATH` and use the run's isolated session `-s=verify-<runId>`.
- Obtain seeded platform admin credentials (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) from `backend/.env` without logging the password in proof artifacts.
- Never drive a server instance that was not started by the current verification run.
- Verification runs use the isolated `?schema=verify` PostgreSQL schema; pass `--reset-db` to `launch` if you need a clean slate before seeding.

## Driving conventions

- Start every recipe from a clean browser state or explicitly authenticated admin session as listed in its preconditions.
- Prefer Playwright ARIA role and accessible label locators (`getByRole`, `getByLabel`, `getByPlaceholder`, `getByTestId`) over CSS selectors or coordinates.
- On Windows PowerShell, prefix `playwright-cli` with `--%` whenever a URL contains `&` query parameters.
- Store all proof artifacts under `.scratch/verify-majal-wifi/evidence/<runId>/`.
- Delete created test data after proving persistence; never delete proof artifacts during cleanup.

## Proof and skip reporting

- Capture both the user action and the resulting state (before and after `.png` screenshots + `.yaml` ARIA snapshots).
- UI proof includes before/after `.yaml` snapshots and before/after `.png` screenshots showing the page identity and resulting state.
- Mutation proof includes a second view (browser reload or read-only `GET /api/...` verification) confirming persistence.
- Record the feature ID and entry point used with every artifact.
- Report any unreachable path with the exact command attempted and the unmet precondition; never claim a skipped entry point was verified through another path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior, followed by exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with playwright-cli` starts with `Preconditions:` and uses labeled bullets pairing each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Admin auth & operator signup](./admin-auth.md) covers admin login, invalid-credential error handling, session persistence across reload, sign-out, password reset via captured outbox email, and self-serve operator signup.
- [Captive portal](./captive-portal.md) covers router selection, plan catalog, 10-minute Free Trial activation, and paid plan checkout + fulfillment.
- [Plans management](./plans-management.md) covers creating, editing, filtering by router, and deleting WiFi plans in the admin console.
- [Router fleet & provisioning](./router-fleet.md) covers registering a router, two-stage WireGuard/Hotspot provisioning wizard, 5-check readiness diagnostic, Portal QR modal, and router deletion.
- [Sessions & users](./sessions-and-users.md) covers filtering sessions, inspecting session details, disconnecting active sessions, searching users, and toggling user active status.
