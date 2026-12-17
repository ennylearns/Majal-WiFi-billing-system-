# MAC-Based Hotspot Reconnect and Captive Portal Session Resume

## Context

MAJAL logs **Users** into a **Router**'s **Hotspot** over the RouterOS API (`/ip/hotspot/active/login`) after **Payment** **Fulfillment** or **Free Trial** activation. Because MikroTik drops idle devices from `/ip/hotspot/active` after its `keepalive-timeout` (~2 minutes) and does not generate MAC cookies for API-driven logins, a **User** who disconnects and reconnects is redirected back to the **Captive Portal** and prompted to pay again even while their **Session** is still `ACTIVE`.

## Decision

1. **Router-side MAC authentication (`login-by=mac`)**: Configure the **Hotspot** server profile with `login-by=http-chap,http-pap,mac` and verify `mac` in **Router Readiness**. When a **Session** (paid or **Free Trial**) has a **MAC Binding**, upsert its `/ip/hotspot/user` entry using the uppercase **MAC Binding** (`AA:BB:CC:DD:EE:FF`) with an empty password so MikroTik automatically logs the device back in on reconnect. Keep `sessionToken` as the internal **Session** identifier (and fallback **Hotspot** username only when no **MAC Binding** is present).
2. **Captive Portal session resume (`POST /api/public/session/resume`)**: When the **Captive Portal** opens with `mac` and `routerId`, automatically check for an active **Session** on that **Router** (`endTime > now`), re-authenticate the device on the **Hotspot** (clearing any stale active entry if the device's IP changed), and display the active paid status without the plan-purchase list. Allow resuming existing active **Sessions** even when the **Operator** is in **Soft Lock**.
3. **Wall-clock expiry enforcement**: Keep wall-clock `endTime` as the single source of truth for **Session** duration and tighten `cleanupExpiredSessions` from every 5 minutes to every 1 minute so expired **Hotspot** users are removed promptly.

## Considered Options

- **MikroTik `mac-cookie` only**: Rejected because `/ip/hotspot/active/login` over the RouterOS API does not create `/ip/hotspot/cookie` entries, and RouterOS does not allow creating cookies via the API.
- **Router-only `login-by=mac` without Captive Portal resume**: Rejected because it cannot show active **Session** status when a **User** opens the **Captive Portal** manually, nor handle **Anti-Share** (`shared-users=1`) collisions when a device reconnects with a new DHCP IP before `keepalive-timeout` expires.
- **MikroTik `limit-uptime` for expiry**: Rejected because `limit-uptime` counts only connected time, which would pause wall-clock plans whenever a **User** disconnects.

## Consequences

- Existing **Routers** provisioned before this change will fail **Router Readiness** until re-configured to add `mac` to `login-by`.
- `/ip/hotspot/user` entries are keyed by uppercase **MAC Binding**, so **Fulfillment** and **Free Trial** activation must upsert existing entries rather than assuming `/add` is always on a fresh username.
- `sessionToken` remains unchanged on `Session` for checkout/connect flows and admin views, with no Prisma schema migration required.
