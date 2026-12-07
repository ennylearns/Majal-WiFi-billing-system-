# Multi-Tenant Operator Isolation and BYO Payment Gateways

## Context

Majal WiFi was originally built as a single-tenant billing system for MAJAL ISP with global `User.phone` uniqueness, a single server-level **Payment Gateway** configuration, and a root captive portal listing all **Routers**. Opening Majal as a self-serve SaaS platform (₦8,000/month per **Operator**) requires isolating tenant data and letting **Operators** collect WiFi customer revenue directly without Majal acting as an escrow or payout intermediary.

## Decision

1. **Shared-database row-level isolation via `operatorId`**: Introduce an `Operator` entity (1 owner login per **Operator** in v1, plus a system-wide `PLATFORM_ADMIN` role). All tenant-owned records (**Routers**, plans, **Sessions**, **Payments**, and `CUSTOMER` **Users**) carry a required `operatorId`. WiFi customer phone uniqueness (`@@unique([operatorId, phone])`) and 24-hour **Trial Cooldown** checks are strictly scoped per **Operator**, while **Operator** and **Platform Admin** login emails remain globally unique. Existing MAJAL ISP data is backfilled into Tenant #1 (`slug: majal`, `billingExempt: true`).
2. **BYO Payment Gateways (Paystack + Bachs.io) encrypted at rest**: Each **Operator** configures one active **Payment Gateway** at a time (Paystack or Bachs.io) so WiFi customer funds settle directly into the **Operator**'s own merchant account. Gateway secrets are encrypted at rest in PostgreSQL using AES-256-GCM (`CREDENTIALS_ENCRYPTION_KEY`) and never returned in raw form by the API (masked last-4 + `isConfigured` only). Webhooks route per tenant via `/api/payments/webhook/:operatorId/:provider`.
3. **Dual-gateway MikroTik walled garden by default**: Stage 2 **Provisioning** whitelists both Paystack (`*.paystack.com`, `*.paystack.co`) and Bachs.io (`*.bachs.io`) checkout domains on every **Router** so **Operators** can switch gateways without re-provisioning hardware.
4. **Shared domain with per-Operator branding**: `isp.majalhq.com/` becomes the SaaS landing page, `/p/:slug` (and `/?router=<id>` from MikroTik redirects) renders the **Operator**-scoped captive portal with Business Name, Supabase Storage logo, Support Phone/WhatsApp, and Free Trial settings (fixed dark theme, no accent color customization in v1), and `/admin` hosts the **Operator** dashboard plus the **Platform Admin** Operators tab.

## Considered Options

- **Platform-collected WiFi payments + Operator wallet/payouts**: Rejected due to escrow/KYC compliance burden, payout operations overhead, and divergence from the flat-fee SaaS model.
- **Database-per-tenant or subdomain-per-tenant**: Rejected for v1 because shared Postgres + shared `isp.majalhq.com` domain avoids per-tenant DNS/SSL provisioning, keeps MikroTik walled-garden rules static, and fits existing Hostinger VPS + Vercel + Supabase infrastructure.

## Consequences

- Every authenticated **Operator** query and public captive-portal lookup must enforce `operatorId` scoping; missing a filter is a cross-tenant data leak and must be covered by isolation tests.
- Rotating `CREDENTIALS_ENCRYPTION_KEY` requires a re-encryption script for stored gateway secrets.
- Default WireGuard subnet (`10.250.0.0/24`, 253 routers) supports ~50 **Operators** at 5 routers each before expanding `wg0` to `/16`.
