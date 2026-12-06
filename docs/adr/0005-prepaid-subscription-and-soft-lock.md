# Prepaid Subscription Lifecycle and Soft Lock Enforcement

## Context

Opening Majal WiFi to external **Operators** at ₦8,000/month requires a reliable Nigerian NGN billing model and an enforcement mechanism when an **Operator** stops paying. Auto-recurring debit card billing has high failure rates in Nigeria, while immediately disconnecting active WiFi **Sessions** or tearing down **WireGuard Tunnels** on expiry harms innocent WiFi end-users and creates painful recovery support tickets.

## Decision

1. **30-day prepaid Subscription via Platform Bachs.io**: **Operators** receive a 7-day free trial upon self-serve signup (capped at 5 **Routers** by default, adjustable by **Platform Admin**) and renew via a self-serve ₦8,000 **Subscription** checkout on Majal's platform Bachs.io account, extending access by 30 days. **Platform Admin** can mark internal tenants (such as MAJAL ISP) `billingExempt` or manually grant/extend days.
2. **3-day grace period followed by Soft Lock**: When a **Subscription** expires, the **Operator** enters a 3-day grace period with renewal reminders sent via Resend. Once the grace period ends, the **Operator** enters **Soft Lock**: dashboard access is restricted to the Billing renewal page and the captive portal pauses *new* plan purchases ("Service temporarily unavailable"), while active paid WiFi **Sessions** finish naturally and **WireGuard Tunnels** remain intact so renewal restores service immediately.

## Considered Options

- **Recurring card subscriptions**: Rejected due to frequent Nigerian bank card auto-debit failures; prepaid 30-day passes work seamlessly with both bank transfers and cards.
- **Hard Lock (immediate Hotspot disconnect / WireGuard teardown)**: Rejected because kicking active paying WiFi buyers mid-session damages trust and tearing down tunnels complicates instant reactivation.
- **Dashboard-only lock (captive portal keeps selling)**: Rejected because **Operators** could continue collecting WiFi revenue indefinitely without paying Majal.

## Consequences

- Both the admin middleware and public checkout initiation path must evaluate `Operator` subscription status (allowing `billingExempt`, `TRIAL`, `ACTIVE`, and `GRACE`, while blocking `SOFT_LOCKED` and `SUSPENDED`).
- A lightweight daily background job (or scheduled check) is required to send Resend expiry reminders and transition expired **Subscriptions** through grace period into **Soft Lock**.
