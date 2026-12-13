---
name: verify-majal-wifi
description: "Drive and verify the MAJAL WiFi Billing System web UI (Customer Captive Portal, SaaS Landing/Signup, and Admin Console) and Express/Prisma API end-to-end with Playwright CLI. Use when proving UI behavior, billing/trial flows, router provisioning, or admin CRUD changes."
---

# Verify MAJAL WiFi Billing System

Scripted end-to-end verification for the MAJAL WiFi Billing System (`frontend/` React+Vite SPA + `backend/` Express+Prisma API).

- **Primary surface:** Web UI (`http://127.0.0.1:5192`) — SaaS landing (`/`), operator signup (`/signup`), admin console (`/admin/*`), and customer captive portal (`/portal`, `/p/:slug`, `/?router=...`).
- **Secondary surface:** HTTP JSON API (`http://127.0.0.1:5191/api/*`) used to verify persisted database side effects alongside UI state.
- **Harness:** `playwright-cli` (named isolated session per run: `-s=verify-<runId>`). Never use an interactive browser subagent when driving verification recipes.

## Isolation & Mock Boundaries

- **Ports & browser sessions:** Each run launches on dedicated ports (`5191` API, `5192` UI by default; override with `--api-port` / `--ui-port`) and its own `playwright-cli` session (`-s=verify-<runId>`). `launch` refuses to start if either port is already bound.
- **Database isolation (`?schema=verify`):** `verify-env.mjs launch` automatically appends `?schema=verify` to `DATABASE_URL` (from `process.env.DATABASE_URL` or `backend/.env`), keeping the `public` schema untouched at zero extra infrastructure cost. Pass `--reset-db` to run `prisma migrate reset --force` on the `verify` schema (guarded — `verify-env.mjs` refuses if `schema !== 'verify'`).
- **Real & mocked boundaries (verified from source):**
  - **Real PostgreSQL (`?schema=verify`):** Runs real Prisma migrations, seeding, and queries.
  - **Real Payment Gateway sandboxes:** `MOCK_SERVICES` has been removed; local dev and verification always hit real **Payment Gateway** sandboxes (`BACHS_API_KEY=sk_sandbox_...`, `PAYSTACK_SECRET_KEY=sk_test_...`). `verify-env.mjs` clears `BACHS_SUCCESS_URL` and `BACHS_CANCEL_URL` so sandbox checkouts do not redirect to production.
  - **Mocked hardware (`MOCK_MIKROTIK=true`, `MOCK_WIREGUARD=true`):** MikroTik RouterOS API (`FakeHotspot` in `hotspotClient.ts`) and WireGuard CLI (`FakeWireguard` in `wireguardClient.ts`).
  - **Captured email outbox (`MOCK_EMAIL=true`, `EMAIL_OUTBOX_PATH`):** Outbound emails (password resets, subscription reminders) are written as JSONL to `.scratch/verify-majal-wifi/runs/<runId>/outbox.jsonl` instead of calling Resend. Read the latest email with `verify-env.mjs last-email`.
  - **Supabase Storage (`SUPABASE_URL`):** Logo uploads still hit real Supabase Storage when configured; avoid uploading real logos unless testing against a disposable bucket.

## Launch

Run from the repository root (`majal-wifi-billing-system/`) as a background/daemon process (keeping the supervisor alive prevents Windows job-object teardown from killing child servers):

```bash
node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs launch
```

Optional flags:
- `--run-id <id>` — custom run identifier (default: `run-<timestamp>`)
- `--api-port <port>` — backend port (default: `5191`)
- `--ui-port <port>` — frontend Vite port (default: `5192`)
- `--skip-db-setup` — skip `db:generate`, `db:migrate:deploy`, and `db:seed` if already run
- `--reset-db` — reset the `verify` schema (`prisma migrate reset --force`) before migrating and seeding (refuses if schema is not `verify`)
- `--rebuild` — force `npm --prefix backend run build` before starting
- `--detach` — exit immediately after startup instead of supervising in foreground (POSIX shells only; avoid on Windows)

Ready signal: stdout prints `VERIFY_ENV_READY` followed by the JSON state object (or `doctor` exits `0`).

What `launch` guarantees before printing `VERIFY_ENV_READY`:
1. Optionally resets `verify` schema (`--reset-db`), then runs `db:generate`, `db:migrate:deploy`, and `db:seed` against `?schema=verify` (ensuring operator `majal` and `ADMIN_EMAIL` platform admin exist).
2. Builds `backend/dist/server.js` if absent and starts backend (`PORT=<apiPort>`, `FRONTEND_URL=http://127.0.0.1:<uiPort>`, `NODE_ENV=development`, `DATABASE_URL` with `?schema=verify`, `MOCK_MIKROTIK=true`, `MOCK_WIREGUARD=true`, `MOCK_EMAIL=true`, `EMAIL_OUTBOX_PATH=<runDir>/outbox.jsonl`, cleared `BACHS_SUCCESS_URL`/`BACHS_CANCEL_URL`) and frontend (`vite --host 127.0.0.1 --port <uiPort> --strictPort` with `VITE_API_URL=http://127.0.0.1:<apiPort>/api`).
3. Waits until `/health` returns `200 OK`, `/api/public/routers` returns `200` (proving Prisma/DB is usable, not just process up), and the frontend root returns `200`.
4. Records PIDs and metadata in `.scratch/verify-majal-wifi/runs/<runId>/state.json` and creates `.scratch/verify-majal-wifi/evidence/<runId>/`.

## Doctor

Run this read-only check before driving any feature or whenever anything looks off:

```bash
node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs doctor
```

(Pass `--run-id <id>` if multiple runs exist; defaults to the latest launched run.)

`doctor` verifies without mutating state:
- Both launched PIDs (`backendPid`, `frontendPid`) are alive.
- `GET /health` is `OK` and `GET /api/public/routers` succeeds (DB usable).
- `POST /api/auth/admin/login` succeeds with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `backend/.env`.
- `GET /api/admin/health` reports `postgres.status === "ok"`.
- Frontend serves `200` at `uiUrl`.
- `git rev-parse --short HEAD` matches the revision recorded at launch (flags stale builds).

Do not drive an instance if `doctor` exits non-zero.

## Drive

Read [`features/README.md`](./features/README.md) first, then follow the recipe for the feature you are proving.

Core `playwright-cli` pattern (using `<session>` = `verify-<runId>`, `<uiUrl>` = `http://127.0.0.1:5192`, `<evidenceDir>` = `.scratch/verify-majal-wifi/evidence/<runId>`):

```bash
# Open isolated browser session on a route
playwright-cli -s=<session> open <uiUrl>/admin/login

# Inspect accessibility tree and refs
playwright-cli -s=<session> snapshot

# Prefer stable Playwright role/label locators over fragile CSS or coordinates
playwright-cli -s=<session> fill "getByLabel('Email')" "<ADMIN_EMAIL>"
playwright-cli -s=<session> fill "getByLabel('Password')" "<ADMIN_PASSWORD>"
playwright-cli -s=<session> click "getByRole('button', { name: 'Sign in' })"

# Capture proof artifacts (snapshot + screenshot) into evidenceDir
playwright-cli -s=<session> snapshot --filename=<evidenceDir>/after-login.yaml
playwright-cli -s=<session> screenshot --filename=<evidenceDir>/after-login.png
```

Windows PowerShell note for URLs containing `&` (e.g., captive portal query params `?router=<id>&mac=<mac>`): pass `--%` before `goto`/`open` so PowerShell does not split on `&`:

```powershell
playwright-cli --% -s=verify-<runId> goto "http://127.0.0.1:5192/p/majal?router=<id>&mac=AA:BB:CC:DD:EE:01"
```

## Evidence

Store all proof artifacts in `.scratch/verify-majal-wifi/evidence/<runId>/` (gitignored, preserved across cleanup).

Proof standards:
1. **Exercise the real user path** through the browser UI — never use test-only shortcuts or direct DB writes to simulate the user action under test.
2. **Capture action and resulting state**, not just the final screen — capture **before and after `.png` screenshots** alongside `.yaml` ARIA snapshots for every verified feature so both agents and PR reviewers can inspect the full transition.
3. **Verify side effects** via a second view (page reload / navigating back) and/or a read-only API query (`GET /api/admin/...` or `GET /api/public/...`) confirming rows were persisted or updated.
4. **Mocks only at hardware/email boundaries:** rely on `MOCK_MIKROTIK=true`, `MOCK_WIREGUARD=true`, and `MOCK_EMAIL=true` (with `EMAIL_OUTBOX_PATH`); exercise real **Payment Gateway** sandboxes and never mock Express API routes from the browser.
5. **Never weaken a journey:** if a precondition is missing (e.g., no seeded router exists for a plan test), report the unmet precondition and document it in that feature's `Gotchas` (or create the precondition through the real UI path first).

## Cleanup

Always run cleanup after finishing — including after failed runs — so no processes or ports are stranded:

```bash
node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs cleanup
```

What `cleanup` does:
- Kills **only** the exact `backendPid` and `frontendPid` recorded in `state.json` (never kills by process name like `node`).
- Closes the run's `playwright-cli` session (`-s=verify-<runId>`).
- Deletes scratch state and logs in `.scratch/verify-majal-wifi/runs/<runId>/`.
- **Preserves** `.scratch/verify-majal-wifi/evidence/<runId>/` untouched and prints the surviving artifact files.

Before running `cleanup`, remove any test records you created in the shared database (routers, plans, test operators) via the Admin UI or API so the database stays clean.

## Helpers

- [`scripts/verify-env.mjs`](./scripts/verify-env.mjs) — cross-platform Node.js lifecycle and outbox helper (`launch`, `doctor`, `last-email`, `cleanup`). Invocation:
  - `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs launch [--run-id <id>] [--api-port 5191] [--ui-port 5192] [--skip-db-setup] [--reset-db] [--rebuild]`
  - `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs doctor [--run-id <id>]`
  - `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs last-email [--run-id <id>]`
  - `node .agents/skills/verify-majal-wifi/scripts/verify-env.mjs cleanup [--run-id <id>]`
