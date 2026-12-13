# Plans management

Plans management lets an administrator view WiFi packages grouped by router, create a new router-bound plan, edit its pricing or limits, and delete a plan.

## Sub-features

- `plans-list` renders existing plans, summary metrics, and router filter tabs.
- `plans-create` opens the `Create WiFi Plan` drawer and persists a new router-bound plan.
- `plans-edit` opens the `Edit Plan` drawer and updates an existing plan's fields.
- `plans-delete` deletes a plan after confirming the browser dialog and removes it from the list.

## How to get to it (user POV)

- Sign in at `/admin/login` and click `Plans` in the left sidebar.
- Navigate directly to `/admin/plans` while authenticated as an admin.

## Driving it with playwright-cli

Preconditions:

- `verify-env.mjs doctor` reports `"ok": true`.
- Authenticated admin session in `<session>` (see [Admin auth](./admin-auth.md)).
- At least one router exists so the `Router` dropdown (`#drawer-router`) has an option to bind the plan to.

- **Open Plans page.** Click `Plans` in sidebar. Run `playwright-cli -s=<session> click "getByRole('link', { name: 'Plans' })"` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/plans-before.png`. Heading `Plans` and button `New Plan` appear.
- **Open create drawer.** Click `New Plan`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'New Plan' })"`. Heading `Create WiFi Plan` appears.
- **Fill and submit plan form.** Populate fields and click `Create Plan`. Run:
  - `playwright-cli -s=<session> fill "getByPlaceholder('e.g., 24-Hour Unlimited')" "verify-<runId>-24h"`
  - `playwright-cli -s=<session> fill "getByPlaceholder('Brief description of the plan')" "Verification plan"`
  - `playwright-cli -s=<session> fill "getByPlaceholder('500')" "500"`
  - `playwright-cli -s=<session> fill "getByPlaceholder('24')" "24"`
  - `playwright-cli -s=<session> fill "getByPlaceholder('10GB')" "10GB"`
  - `playwright-cli -s=<session> fill "getByPlaceholder('20Mbps')" "20Mbps"`
  - `playwright-cli -s=<session> click "getByRole('button', { name: 'Create Plan' })"`
  Toast `Plan created successfully` appears and `verify-<runId>-24h` renders in the list.
- **Confirm persistence.** Reload `/admin/plans`. Run `playwright-cli -s=<session> reload`, then `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/plans-created.yaml` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/plans-created.png`. `verify-<runId>-24h` remains visible after reload.
- **Delete test plan.** Click the delete button on the `verify-<runId>-24h` row and accept the confirmation dialog with `playwright-cli -s=<session> dialog-accept`. Toast `Plan deleted successfully` appears and the row disappears.

## Gotchas

- Several inputs inside the plan drawer do not have `htmlFor`/`id` bindings on their `<label>` elements (`Plan Name`, `Price`, `Duration`, `Data Limit`, `Speed Limit`), so use `getByPlaceholder(...)` or snapshot refs rather than `getByLabel(...)` for those fields. The `Router` `<select>` does have `#drawer-router` (`getByLabel('Router')`).
- Deleting a plan triggers a native `window.confirm(...)` dialog; handle it with `playwright-cli -s=<session> dialog-accept`.
- If no router exists yet, `Create Plan` fails with toast `Please select a router`.
