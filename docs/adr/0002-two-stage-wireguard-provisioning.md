# Two-Stage WireGuard Provisioning and Remote Hotspot Build

## Context
Previously, Majal's single-stage **Provisioning** script configured the **WireGuard Tunnel**, API user, walled garden, and `login.html` in one pass, assuming the **Router** already had a working **Hotspot**, bridge, and DHCP server. Onboarding a fresh MikroTik router required manual Winbox setup beforehand, gave no live check-in feedback, and offered no end-to-end verification.

## Decision
1. **WireGuard-only (RouterOS v7+)**: Keep **WireGuard Tunnel** as the sole management tunnel rather than adding OpenVPN for RouterOS v6. Majal targets RouterOS v7+ hardware and already operates `wg0` on the VPS.
2. **Two-stage Provisioning**:
   - **Stage 1 (Bootstrap 1-liner)**: Sets system identity, **WireGuard Tunnel**, firewall allow rule, and dedicated API user—nothing Hotspot-specific.
   - **Stage 2 (Remote Hotspot Build)**: Once the backend verifies tunnel + RouterOS API check-in, it queries live interfaces over the API, auto-detects and hard-blocks the active WAN port, and idempotently builds a dedicated `bridge-majal-hotspot` (`10.5.50.0/24`), DHCP, NAT, **Hotspot** server/profile, walled garden, `login.html`, and optional **Anti-Share** (mangle TTL=1 + `shared-users=1`) on admin-selected ports.
3. **Hotspot-only scope**: Omit PPPoE; Majal's domain is **Captive Portal** WiFi (**Sessions** and **Free Trials**).
4. **Unified Router Readiness**: Both Wizard Step 4 and the fleet list run the same 5-check **Router Readiness** verification (tunnel, API + board model, **Hotspot**, redirect, `login.html` match).

## Consequences
- Fresh RouterOS v7+ routers can be onboarded end-to-end without manual bridge/DHCP/Hotspot setup in Winbox.
- Selecting ports in Stage 2 overwrites prior bridge membership on those ports (explicitly warned in UI); WAN auto-detection prevents accidental tunnel lockout.
- RouterOS v6 hardware is unsupported.
