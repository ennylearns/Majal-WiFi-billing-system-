# Admin auth & operator signup

Admin auth lets an operator or platform administrator sign in to the Admin Console, stay authenticated across reloads, sign out cleanly, and lets new operators register a 7-day free trial workspace.

## Sub-features

- `auth-guard` redirects unauthenticated visits to `/admin` back to `/admin/login`.
- `auth-invalid` rejects bad credentials with an inline error banner and keeps the user on `/admin/login`.
- `auth-login` authenticates valid admin credentials and opens `/admin` Overview.
- `auth-persist` retains the authenticated admin session across a full browser reload.
- `auth-logout` signs out from the header `Sign Out` button and blocks returning to `/admin`.
- `auth-password-reset` requests a reset at `/forgot-password`, reads the captured reset link via `verify-env.mjs last-email`, and sets a new password at `/reset-password?token=...`.
- `operator-signup` creates a new operator workspace at `/signup` and lands in `/admin`.

## How to get to it (user POV)

- Navigate directly to `/admin/login` or `/admin` (unauthenticated redirect).
- Follow the sign-in or trial links from the SaaS landing page at `/`.
- Navigate to `/signup` or click `Start 7-day free trial` on `/admin/login`.

## Driving it with playwright-cli

Preconditions:

- `verify-env.mjs doctor` reports `"ok": true` for `<uiUrl>` (e.g. `http://127.0.0.1:5192`).
- Seeded admin credentials (`<ADMIN_EMAIL>`, `<ADMIN_PASSWORD>`) exist in `backend/.env`.
- Browser session `<session>` (`verify-<runId>`) has no prior `localStorage` tokens.

- **Guard redirect.** Open `/admin` unauthenticated. Run `playwright-cli -s=<session> open <uiUrl>/admin`, `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/admin-auth-guard.yaml`, and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/admin-auth-guard.png`. The page URL ends in `/admin/login` and shows heading `Admin sign in`.
- **Invalid login.** Submit wrong password. Run `playwright-cli -s=<session> fill "getByLabel('Email')" "<ADMIN_EMAIL>"`, `playwright-cli -s=<session> fill "getByLabel('Password')" "wrong-password-123"`, `playwright-cli -s=<session> click "getByRole('button', { name: 'Sign in' })"`, and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/admin-auth-invalid.png`. An error alert appears and URL remains `/admin/login`.
- **Valid login.** Enter seeded admin credentials and submit. Run `playwright-cli -s=<session> fill "getByLabel('Password')" "<ADMIN_PASSWORD>"` and `playwright-cli -s=<session> click "getByRole('button', { name: 'Sign in' })"`. The URL changes to `/admin` and sidebar navigation links (`Overview`, `Users`, `Plans`, `Sessions`, `Payments`, `Routers`, `Settings`) appear.
- **Persistence check.** Reload the page. Run `playwright-cli -s=<session> reload` then `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/admin-auth-overview.yaml` and `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/admin-auth-overview.png`. The user remains on `/admin` with `Sign Out` visible.
- **Sign out.** Click `Sign Out`. Run `playwright-cli -s=<session> click "getByRole('button', { name: 'Sign Out' })"` then `playwright-cli -s=<session> snapshot --filename=<evidenceDir>/admin-auth-signed-out.yaml`. URL returns to `/admin/login` and heading `Admin sign in` is visible.
- **Password reset via outbox.** On `/admin/login`, click `Forgot password?`, fill an operator email, submit, and capture `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/forgot-password-sent.png`. Run `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs last-email` to extract the reset link from `email.links[0]`, navigate to that URL with `playwright-cli -s=<session> goto <resetUrl>`, enter a new password, submit, and capture `playwright-cli -s=<session> screenshot --filename=<evidenceDir>/reset-password-done.png`. The UI confirms the password was reset and signing in with the new password succeeds.
- **Operator signup (optional mutating check).** Open `/signup`, fill `Business Name`, `Email`, `Phone`, and `Password`, and click `Start 7-Day Free Trial`. Run `playwright-cli -s=<session> goto <uiUrl>/signup`, fill unique `verify-<runId>` values, and click `getByRole('button', { name: 'Start 7-Day Free Trial' })`. The new operator lands on `/admin`.

## Gotchas

- `AdminLogin` redirects immediately to `/admin` if `localStorage` still holds a valid token; clear storage (`playwright-cli -s=<session> localstorage-clear`) or sign out before testing `auth-guard`.
- `PLATFORM_ADMIN` users see the extra `Operators` link in the sidebar; regular `ADMIN` operators do not.
- `operator-signup` writes a real `Operator` and `User` row into PostgreSQL. Avoid running it repeatedly against the shared Supabase DB unless you clean up the test operator afterward.
- Never print `ADMIN_PASSWORD` into terminal logs or proof artifacts.
