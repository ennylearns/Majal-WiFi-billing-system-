# Sessions & users

Sessions & users lets an administrator inspect connected WiFi devices by status (`All`, `Active`, `Expired`, `Terminated`), view session details, disconnect an active session, search customer accounts, and toggle user active state.

## Sub-features

- `sessions-filter` switches between `All`, `Active`, `Expired`, and `Terminated` session tabs.
- `sessions-details` opens the detail drawer/modal for a selected session.
- `sessions-disconnect` terminates an `ACTIVE` session after confirming the dialog and updates its status.
- `users-search-expand` searches customer accounts and expands a user row to view session history and MAC bindings.
- `users-toggle-active` disables and re-enables a customer account's active status.

## How to get to it (user POV)

- Sign in at `/admin/login` and click `Sessions` or `Users` in the left sidebar.
- Navigate directly to `/admin/sessions` or `/admin/users` while authenticated as an admin.

## Driving it with playwright-cli

Preconditions:

- `verify-env.mjs doctor` reports `"ok": true`.
- Authenticated admin session in `<session>` (see [Admin auth](./admin-auth.md)).
- For `sessions-disconnect`, at least one `ACTIVE` session exists (e.g. from running `portal-free-trial` in [Captive portal](./captive-portal.md)).

- **Open Sessions page.** Click `Sessions`. Run `playwright-cli -s=<session> click "getByRole('link', { name: 'Sessions' })"` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/sessions-before.png`. Heading `Sessions`, summary cards (`Connected Now`, `Total Sessions`), and tabs (`All`, `Active`, `Expired`, `Terminated`) appear.
- **Filter Active sessions.** Click `Active`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'Active', exact: true })"`. Only `Active` sessions (or `No sessions found for this status filter.`) are shown.
- **Inspect and disconnect an active session.** Click `Details` to inspect, then click `Disconnect` on the test session row and accept the confirm dialog (`playwright-cli -s=<session> dialog-accept`). Toast `Session disconnected` appears and the session moves out of the `Active` tab into `Terminated`.
- **Capture proof.** Run `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/sessions-after.yaml` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/sessions-after.png`.
- **Open Users page.** Click `Users`. Run `playwright-cli -s=<session> click "getByRole('link', { name: 'Users' })"`. Heading `Users` and user list appear. Click a user row to expand session history and MAC bindings, and capture `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/users-expanded.yaml` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/users-expanded.png`.

## Gotchas

- `Disconnect` triggers a native `window.confirm('Are you sure you want to disconnect this session?')` dialog; handle it with `playwright-cli -s=<session> dialog-accept`.
- Never toggle `isActive` off on the seeded `ADMIN_EMAIL` platform admin account — doing so locks out subsequent logins and causes `verify-env.mjs doctor` to fail.
- If no `ACTIVE` sessions exist in the database, `sessions-disconnect` cannot be proven until a trial or paid session is created via [Captive portal](./captive-portal.md); report that precondition if unmet.
