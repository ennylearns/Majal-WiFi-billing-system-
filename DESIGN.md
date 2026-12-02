---
version: "alpha"
name: MAJAL ISP Admin
description: Dark technical operations console for MAJAL ISP Smart WiFi billing, grounded in Supabase's uncluttered interface grammar.
colors:
  primary: "#175CD3"
  on-primary: "#FFFFFF"
  primary-container: "#0E3276"
  on-primary-container: "#EDEFEE"
  canvas: "#131413"
  surface: "#181A19"
  control: "#1B1D1C"
  text-primary: "#EDEFEE"
  text-secondary: "#BCBDBC"
  text-muted: "#989A99"
  border-subtle: "#262827"
  border-strong: "#343735"
  warning: "#F2AF48"
  warning-bg: "#261E12"
  danger: "#F16A50"
  danger-bg: "#261614"
typography:
  h1:
    fontFamily: Manrope
    fontSize: 1.75rem
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.025em
  h2:
    fontFamily: Manrope
    fontSize: 1.125rem
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: -0.015em
  kpi-value:
    fontFamily: Inter
    fontSize: 1.75rem
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.02em
    fontFeature: '"tnum" 1'
  body-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: 450
    lineHeight: 1.5
  body-sm:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: 450
    lineHeight: 1.43
  label-caps:
    fontFamily: Source Code Pro
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1.33
    letterSpacing: 0.05em
  mono-data:
    fontFamily: Source Code Pro
    fontSize: 0.75rem
    fontWeight: 450
    lineHeight: 1.4
rounded:
  sm: 6px
  md: 8px
  lg: 10px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 40px
components:
  shell-topbar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text-primary}"
    height: 48px
    padding: 16px
  shell-sidebar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text-secondary}"
    width: 224px
    padding: 12px
  nav-item-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px
  nav-item-idle:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px
  card-surface:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
    padding: 20px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px
  button-secondary:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px
  badge-online:
    backgroundColor: "{colors.primary-container}"
    textColor: "{colors.on-primary-container}"
    typography: "{typography.label-caps}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning}"
    typography: "{typography.label-caps}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger}"
    typography: "{typography.label-caps}"
    rounded: "{rounded.sm}"
    padding: 4px
  table-header:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text-secondary}"
    typography: "{typography.label-caps}"
    height: 40px
  table-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.body-sm}"
    height: 48px
  border-frame:
    backgroundColor: "{colors.border-subtle}"
    textColor: "{colors.text-primary}"
  border-interactive:
    backgroundColor: "{colors.border-strong}"
    textColor: "{colors.text-primary}"
---

## Overview

Calm, high-signal dark operations console for MAJAL ISP Smart WiFi billing, modeled on Supabase's interface clarity. Every pixel earns its space: flat dark surfaces, hairline dividers, crisp sans-serif typography, and zero decorative AI noise.

## Colors

Rooted in near-black charcoal surfaces (`#131413` canvas, `#181A19` elevated cards, `#1B1D1C` interactive controls) with MAJAL's classic cobalt-blue accent (`#175CD3`, container `#0E3276`) reserved for live/healthy states, active navigation, and primary CTAs. Borders use subtle neutral steps (`#262827` / `#343735`) instead of glowing outlines. Semantic amber (`#F2AF48`) and coral-red (`#F16A50`) appear exclusively on real warning/pending and error/failed states.

## Typography

- **Headings (`Manrope` 600):** Clean geometric display titles with tight negative tracking (`-0.025em`).
- **UI, Metrics & Table Body (`Inter` 450–600):** Primary workhorse for navigation, KPI numbers (with tabular numerals `tnum`), descriptions, and transaction rows.
- **Technical Micro-Labels & References (`Source Code Pro` 450–500):** Used sparingly for uppercase section/table headers, phone identifiers, and payment reference IDs. Never use JetBrains Mono.

## Layout

- **Topbar (`48px`):** Full-width slim breadcrumb bar (`Majal ISP / Admin / Overview`) with a live `Production` pill on the left and a Refresh button + Sign Out on the right. No dead search input or decorative bell.
- **Sidebar (`224px` expanded, collapsible to `48px` icon rail):** Clean grouped navigation (Overview, Users, Plans, Sessions, Payments, Routers, Settings) with hairline group dividers and a bottom collapse toggle; slide-over drawer on mobile.
- **Workspace:** `max-w-[1600px] mx-auto px-6 lg:px-10 py-8` with `gap-8` vertical rhythm. Top 4-card KPI row, middle 2-column split (Infrastructure Status left, Quick Actions right), full-width Recent Transactions table below.

## Elevation & Depth

Flat surface stepping (`#131413` → `#181A19` → `#1B1D1C`) paired with `1px` hairline borders (`#262827`). Interactive controls may use a subtle `1px` top inner highlight (`inset 0 1px 0 rgba(255,255,255,0.04)`). Avoid heavy drop shadows and glassmorphism.

## Shapes

Controlled `8px` (`rounded-lg`) on buttons, nav items, and icon tiles; `10px` on primary panels and tables; `6px` on compact status badges. Avoid uniform pill rounding on cards or rectangular containers.

## Motion & Micro-interaction

Restrained `150ms` cubic-bezier transitions on hover border/background shifts and sidebar collapse. Static resting states only—no floating or bouncing keyframes.

## Components

- **KPI Stat Cards:** Clean 4-column grid (`Active Sessions`, `Today's Revenue`, `Total Revenue`, `Total Users`) with Inter tabular numerals and only real sub-labels (no invented trend percentages).
- **Infrastructure Status Panel:** Live status rows for `PostgreSQL Database`, `Bachs`, and `WireGuard` displaying exact API messages, `Online`/`Error` badges, and `All Systems Operational` / `System Issues Detected` refresh trigger.
- **Quick Actions:** Clean 3-item action grid (`Manage Customers`, `Create New Plan`, `MikroTik Fleet`) with crisp monochrome icons and direct navigation.
- **Recent Transactions Table:** Full-width single-line ledger with `Identifier / Phone`, `Plan`, `Reference`, `Amount (NGN)`, `Timestamp`, and `Status` columns, plus complete loading, empty, and retryable error states.

## Do's and Don'ts

- **Do** bind every metric, status label, and table cell strictly to live `stats`, `health`, and `payments` responses.
- **Do** preserve all `DashboardOverview.test.tsx` text contracts and provide intentional loading, empty, and error states.
- **Don't** add fake trend percentages (`+18%`), fake latency/uptime numbers (`14ms`, `99.98%`), `Live Stream` pills, version footers (`v2.4.1-edge`), dead search inputs, `Export` buttons, or Paystack copy.
- **Don't** use JetBrains Mono, purple/indigo gradients, neon borders, or nested cards-inside-cards.

## Stitch Metadata
- **projectId:** `6610693740264831665`
- **designSystemId:** `assets/fc4ce6c81e364d04ad250f174c84624a`
- **Screens:**
  - `/admin` (Variant B — clean de-slopped) — `f2e7e568d489423897c1a35aaa6a6311`
