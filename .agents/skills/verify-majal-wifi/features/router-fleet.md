# Router fleet & provisioning

Router fleet lets an administrator register MikroTik routers, run the two-stage WireGuard and remote Hotspot provisioning wizard, execute the 5-check Router Readiness diagnostic, open the printable Captive Portal QR modal, edit settings, and delete or deactivate routers.

## Sub-features

- `routers-create-wizard` registers a router via `Add Router` (Identify step) and transitions into Stage 1 WireGuard `Provision` with a `/tool fetch` 1-liner and script.
- `routers-readiness` runs the 5-check `Test` diagnostic (`tunnel`, `api`, `hotspot`, `redirect`, `loginPage`) on a router card.
- `routers-qr` opens the `Captive Portal QR` dialog with the router's portal URL.
- `routers-edit` opens the `Edit Router` drawer and saves updated metadata.
- `routers-delete` deletes a router (or deactivates it if active sessions exist) after confirming the dialog.

## How to get to it (user POV)

- Sign in at `/admin/login` and click `Routers` in the left sidebar.
- Navigate directly to `/admin/routers` while authenticated as an admin.

## Driving it with playwright-cli

Preconditions:

- `verify-env.mjs doctor` reports `"ok": true` with `mockBoundaries.mikrotik: true` and `mockBoundaries.wireguard: true`.
- Authenticated admin session in `<session>` (see [Admin auth](./admin-auth.md)).

- **Open Routers page.** Click `Routers` in sidebar. Run `playwright-cli -s=<session> click "getByRole('link', { name: 'Routers' })"` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/routers-before.png`. Heading `Routers` and button `Add Router` appear.
- **Register a router.** Click `Add Router`, fill `Router Name` and `Location`, and submit Identify step. Run:
  - `playwright-cli -s=<session> click "getByRole('button', { name: 'Add Router' })"`
  - `playwright-cli -s=<session> fill "getByLabel(/Router Name/)" "verify-<runId>-router"`
  - `playwright-cli -s=<session> fill "getByLabel(/Location/)" "Verification Lab"`
  - Submit the wizard form (snapshot to confirm exact submit button label, e.g. `Create & Continue`).
  Toast `Router created` appears and the wizard advances to Step 2 (`Provision`) with the generated setup script.
- **Capture wizard proof & close.** Run `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/router-provision.yaml` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/router-provision.png`, then close the wizard dialog.
- **Run readiness diagnostic.** On the `verify-<runId>-router` card, click `Test`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'Test connection for verify-<runId>-router' })"` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/router-readiness.png`. The readiness checklist renders on the card.
- **Open Portal QR modal.** Click `Portal QR`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'Portal QR for verify-<runId>-router' })"`. Dialog `Captive Portal QR` opens displaying the router's portal URL. Close it with `getByRole('button', { name: 'Close' })`.
- **Clean up test router.** Reload `/admin/routers` to confirm persistence, then click `Delete router` on the `verify-<runId>-router` card and accept with `playwright-cli -s=<session> dialog-accept`. Toast `Router deleted` appears.

## Gotchas

- Under `MOCK_MIKROTIK=true` and `MOCK_WIREGUARD=true`, `FakeWireguard` and `FakeHotspot` simulate tunnel/API responses so no real MikroTik hardware or Linux `wg0` interface is needed.
- Operators have a 5-router limit (`RouterLimitReachedError`); always delete test routers created during verification so the limit is not exhausted.
- If a router has active sessions, deleting it deactivates rather than hard-deletes it (toast reads `Router deactivated (active sessions exist)`).
- Deleting a router uses a native `window.confirm(...)` dialog; accept it with `playwright-cli -s=<session> dialog-accept`.
