# Majal WiFi Billing System

Captive-portal WiFi billing, Bachs.io NGN payment fulfillment, and two-stage WireGuard MikroTik management for micro-ISP and hotspot operations.

## Overview

- **Captive Portal (`frontend/`)**: Mobile-first React + Vite + TypeScript SPA hosted on Vercel where users select a router, activate a 10-minute **Free Trial** (with 24-hour per-MAC **Trial Cooldown**), or purchase an internet plan in NGN via **Bachs.io** (minimum ₦100 checkout) and connect automatically upon **Fulfillment**.
- **Backend API (`backend/`)**: Node.js + Express + TypeScript + Prisma ORM service hosted on a Hostinger Ubuntu VPS under PM2 (`majalisp-backend`, fork mode) behind Nginx + Let's Encrypt HTTPS.
- **Database**: Supabase PostgreSQL managed via Prisma migrations (`prisma migrate deploy`).
- **Router Control (RouterOS v7+)**: Dedicated **WireGuard Tunnel** (`wg0` on `10.250.0.0/24`) for CGNAT traversal, two-stage **Provisioning**, remote **Hotspot** build with optional **Anti-Share** enforcement, and 5-check **Router Readiness** verification.

## Architecture

```
┌──────────────────────────┐        HTTPS        ┌──────────────────────────────────┐
│  Vercel SPA (frontend/)  │ ──────────────────▶ │  Hostinger VPS (Ubuntu)          │
│  Captive Portal & Admin  │                     │  Nginx (443) → PM2 (port 5000)   │
└──────────────────────────┘                     │  majalisp-backend (fork mode)    │
                                                 └───────────┬────────────┬─────────┘
                                                             │            │
                                          Prisma (port 5432) │            │ WireGuard wg0
                                                             ▼            │ (10.250.0.1/24, UDP 51820)
                                                 ┌──────────────────┐     │
                                                 │    Supabase      │     ▼
                                                 │   PostgreSQL     │  ┌──────────────────────┐
                                                 └──────────────────┘  │  MikroTik RouterOS   │
                                                                       │  v7+ (10.250.0.x/32) │
                                                                       │  bridge-majal-hotspot│
                                                                       └──────────────────────┘
```

## Key Capabilities

### Captive Portal & Billing
- **Bachs.io Checkout (NGN)**: Supports `NGN_CARD` and `NGN_BANK_TRANSFER` channels with a minimum ₦100 checkout amount and HMAC-SHA256 webhook verification (no Paystack, no SMS notifications).
- **Atomic Idempotent Fulfillment**: Concurrent webhook and status polling settle payments once inside a database transaction, provisioning or upgrading the MikroTik Hotspot session.
- **10-Minute Free Trial**: Device **MAC Binding** tracks 10-minute trials with a 24-hour cooldown and seamless in-place upgrade when a paid plan is purchased.

### Multi-Router Provisioning & Readiness
1. **Stage 1 — WireGuard Bootstrap**: Registering a router allocates a unique `wgTunnelIp` (`10.250.0.x`) and X25519 keypair, adds the peer to `wg0`, and issues a signed 30-minute `/tool fetch` 1-liner redeemed via `/api/public/provision/:token`. The script sets system identity, `wg-majal`, firewall allow rule (`majal-wg-api`), and a `billing-api` user locked to `10.250.0.1/32`.
2. **Stage 2 — Remote Hotspot Build**: After tunnel check-in, the backend inspects live router interfaces, auto-detects and hard-blocks the WAN port, and idempotently builds `bridge-majal-hotspot` (`10.5.50.0/24`), DHCP, NAT, `majal-hotspot` server/profile, walled garden, `hotspot/login.html` redirect, and optional **Anti-Share** (`TTL=1` mangle rule + `shared-users=1`).
3. **5-Check Router Readiness**: Verifies `tunnel`, `api` (with board model and RouterOS version), `hotspot`, `redirect`, and `loginPage` alignment from both the wizard and router fleet table.

## Local Development Setup

### Prerequisites
- Node.js `>=18` and npm `>=8`
- PostgreSQL database (Supabase session-mode connection string on port `5432`, or local PostgreSQL)

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Configure Environment Variables

**Backend (`backend/.env`)**:
```bash
cp backend/.env.example backend/.env
```
Set `DATABASE_URL`, `JWT_SECRET`, `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET`, `FRONTEND_URL`, `PORTAL_DOMAIN`, and WireGuard settings. For local development without live Bachs.io, MikroTik hardware, or `wg0`, enable mocks in `backend/.env`:
```env
NODE_ENV="development"
PORT=5000
FRONTEND_URL="http://localhost:3000"
MOCK_SERVICES="true"
```

**Frontend (`frontend/.env`)**:
```env
VITE_API_URL="http://localhost:5000/api"
```
Optional branding overrides supported by the frontend: `VITE_PORTAL_DOMAIN`, `VITE_BUSINESS_NAME`, `VITE_COMPANY_NAME`, `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`, `VITE_TIMEZONE`.

### 3. Initialize Database
```bash
npm run db:setup
```
(`db:setup` runs `prisma generate`, `prisma migrate deploy`, and seeds the initial admin user from `backend/src/database/seed.ts`.)

### 4. Start Development Servers
```bash
npm run dev
```
- **Captive Portal**: `http://localhost:3000`
- **Admin Dashboard**: `http://localhost:3000/admin`
- **Backend Health**: `http://localhost:5000/health`

### 5. Scripts
- `npm run dev` — Start backend (`nodemon`) and frontend (`vite`) concurrently
- `npm test` — Run backend and frontend test suites
- `npm run lint` — Run backend and frontend lint checks
- `npm run build` — Compile backend TypeScript and build frontend bundle

## API Endpoints

### Health & External Endpoints
- `GET /health` — Backend process liveness probe
- `GET /api/public/provision/:token` — Redeem signed Stage 1 provisioning token (returns `text/plain` self-cleaning RouterOS v7 script)
- `POST /api/public/payment/webhook` — Bachs.io webhook endpoint (`x-bachs-signature-v2` / `x-bachs-signature` + `x-bachs-timestamp`)

### Public Captive Portal (`/api/public`)
- `GET /api/public/routers` — List active routers
- `GET /api/public/plans` — List active plans (supports `?routerId=<id>` or `?router=<query>`)
- `GET /api/public/trial/status?macAddress=<mac>` — Check Free Trial eligibility and cooldown
- `POST /api/public/trial/start` — Activate a 10-minute Free Trial session
- `POST /api/public/payment` — Initiate a Bachs.io NGN payment checkout (min ₦100)
- `GET /api/public/payment/status/:checkoutRequestId` — Check payment status and retrieve `sessionToken`
- `POST /api/public/connect` — Validate `sessionToken` and return active session details

### Auth (`/api/auth`)
- `POST /api/auth/admin/login` — Authenticate administrator (`ADMIN` / `SUPER_ADMIN`)
- `GET /api/auth/me` — Fetch authenticated admin profile

### Admin (`/api/admin`, Bearer JWT required)
- `GET /api/admin/health` — Live status of `postgres`, `bachs`, and `wireguard`
- `GET /api/admin/dashboard` — Revenue, user, and session metrics
- `GET /api/admin/users` — Paginated user list
- `GET /api/admin/users/:id/sessions` — User session history
- `POST /api/admin/users/:id/terminate-sessions` — Terminate active sessions for a user
- `POST /api/admin/users/:id/toggle-active` — Toggle user active state
- `GET /api/admin/users/:id/mac-bindings` — List user MAC bindings
- `GET /api/admin/plans` — List all plans with router bindings
- `POST /api/admin/plans` — Create a router-bound plan
- `PUT /api/admin/plans/:id` — Update a plan
- `DELETE /api/admin/plans/:id` — Deactivate a plan
- `GET /api/admin/sessions` — Paginated session list
- `POST /api/admin/sessions/:id/terminate` — Terminate an active session
- `GET /api/admin/payments` — Paginated payment list and revenue totals
- `GET /api/admin/routers` — List routers with WireGuard handshake and provisioning status
- `GET /api/admin/routers/:id` — Get router details
- `POST /api/admin/routers` — Register router and allocate WireGuard peer
- `PUT /api/admin/routers/:id` — Update router configuration
- `DELETE /api/admin/routers/:id` — Delete router (or deactivate if active sessions exist)
- `GET /api/admin/routers/:id/provision-script` — Generate Stage 1 script and `/tool fetch` 1-liner
- `GET /api/admin/routers/:id/interfaces` — Inspect live MikroTik interfaces and WAN detection
- `POST /api/admin/routers/:id/configure-hotspot` — Run Stage 2 remote Hotspot build
- `POST /api/admin/routers/:id/readiness` — Run 5-check Router Readiness verification (`/test` and `/test-connection` aliases also supported)
- `GET /api/admin/routers/:id/status` — Query live Hotspot active users on router

> Legacy routes `/api/plans`, `/api/sessions`, `/api/public/login`, `/api/public/payment/fulfill`, and `/api/auth/profile` have been removed from the supported API surface.

## Project Documentation

- [DEPLOYMENT.md](./DEPLOYMENT.md) — Production deployment guide (Hostinger VPS, Vercel, Supabase, WireGuard, Bachs.io)
- [CODING-STANDARDS.md](./CODING-STANDARDS.md) — Repository coding standards
- [GLOSSARY-MAP.md](./GLOSSARY-MAP.md) — Domain terminology ([Backend](./backend/GLOSSARY.md), [Frontend](./frontend/GLOSSARY.md))
- [Architecture Decision Records](./docs/adr/) — Payment consolidation, two-stage provisioning, and frontend HTTP transport

## License

MIT License. Repository: [https://github.com/ennylearns/Majal-WiFi-billing-system-](https://github.com/ennylearns/Majal-WiFi-billing-system-)
