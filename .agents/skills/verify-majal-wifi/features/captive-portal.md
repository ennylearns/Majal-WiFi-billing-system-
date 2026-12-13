# Captive portal

Captive portal lets a WiFi customer choose a hotspot location, browse router-bound internet plans, activate a 10-minute Free Trial with MAC cooldown tracking, or purchase a paid plan and receive active internet confirmation.

## Sub-features

- `portal-router-select` lists active routers and loads plans for the chosen location.
- `portal-not-found` renders a `Portal not found` state for an unknown `/p/:slug`.
- `portal-free-trial` starts a 10-minute Free Trial and displays the live `Free trial active` countdown banner.
- `portal-paid-checkout` collects guest contact details (`Phone Number`, `Email Address`), initiates checkout, and activates the paid plan banner (`Connected · <planName>`) once fulfilled.

## How to get to it (user POV)

- Visit `/p/<operatorSlug>` (e.g. `/p/majal`) or `/portal`.
- Land via MikroTik captive redirect on `/?router=<routerId>&mac=<mac>&ip=<ip>`.
- Switch locations inside the portal using the `Change location` button in the header.

## Driving it with playwright-cli

Preconditions:

- `verify-env.mjs doctor` reports `"ok": true` with `dbSchema: "verify"` and `mockBoundaries.payments: false` (real Payment Gateway sandboxes).
- Operator `majal` has at least one active router and at least one active plan priced at `>= 100` NGN bound to that router. (If none exist, create them first via [Router fleet](./router-fleet.md) and [Plans management](./plans-management.md); never fake the API.)
- Use a unique synthetic MAC address per run (e.g. `AA:BB:CC:DD:EE:01`) so prior 24-hour trial cooldowns do not block `portal-free-trial`.

- **Unknown slug check.** Open `/p/does-not-exist-verify`. Run `playwright-cli -s=<session> open <uiUrl>/p/does-not-exist-verify`, `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/portal-not-found.yaml`, and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/portal-not-found.png`. Text `Portal not found` is visible.
- **Open tenant portal with MAC.** Navigate to `/p/majal?mac=<TEST_MAC>`. On Windows PowerShell use `--%` if passing multiple query params: `playwright-cli --% -s=<session> goto "<uiUrl>/p/majal?mac=AA:BB:CC:DD:EE:01&ip=10.5.50.25"`, then `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/portal-before.png`. Heading `Get online` appears.
- **Select location (if not preselected).** Click `Change location` or `Select location`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'Change location' })"` and choose the seeded router button. Available plans render with prices and duration.
- **Start Free Trial.** Click `Try free`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'Try free' })"`. Status region `Trial countdown` appears with `Free trial active` and `[data-testid="trial-countdown"]` ticking down. Capture `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/portal-trial.yaml` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/portal-trial.png`.
- **Paid plan checkout.** Select a plan button (price `>= 100` NGN) and click the primary `Pay ₦... for <planName>` button. Run `playwright-cli -s=<session> click "getByRole('button', { name: /Pay / })"`. The `Your details` modal (`[data-testid="identity-prompt-modal"]`) opens.
- **Submit guest contact & walk sandbox checkout.** Fill `Phone Number` and `Email Address` and click `Continue to Payment`. Run `playwright-cli -s=<session> fill "getByLabel('Phone Number')" "08012345678"`, `playwright-cli -s=<session> fill "getByLabel('Email Address')" "verify@example.com"`, `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/portal-guest-contact.png`, and `playwright-cli -s=<session> click "getByRole('button', { name: 'Continue to Payment' })"`. The browser redirects to the real Bachs Sandbox or Paystack Test hosted checkout page; capture `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/portal-sandbox-checkout.png`.
- **Complete sandbox payment & verify Fulfillment polling.** Complete the test payment on the hosted sandbox checkout page (e.g. Paystack Test Success card or Bachs Sandbox test payment), note the `checkout_id` / reference, and navigate back to `<uiUrl>/p/majal?checkout_id=<reference>` if the sandbox does not auto-redirect to localhost. Wait for `Internet Activated` modal or `[data-testid="paid-plan-active-banner"]`, capture `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/portal-paid.png`, and verify the active session exists via `GET <apiUrl>/api/admin/sessions?status=ACTIVE`.

## Gotchas

- Bachs.io enforces a **minimum ₦100.00** checkout amount; selecting a plan under ₦100 fails payment initiation.
- Free trial has a 24-hour cooldown per MAC address. Reusing the same MAC without clearing DB records will show `Next free trial in ...` instead of the `Try free` button.
- Visiting `/` without `router`, `routerId`, or `checkout_id` query params renders the SaaS `LandingPage`, not `CustomerPortal`. Use `/p/majal` or `/portal` for direct captive portal access.
- If the seeded database has zero active routers or plans, `CustomerPortal` shows `No locations available.` or `No plans available` — treat this as an unmet precondition and report it rather than weakening the test.
