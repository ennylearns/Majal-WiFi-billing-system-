# Voucher Sessions and Single-Device Handover

## Context

**Operators** want to sell prepaid **Vouchers** offline that **Users** redeem on the **Captive Portal** without going through an online **Payment Gateway**. Because MAJAL uses **Router**-side `login-by=mac` authentication (ADR-0006) and **Anti-Share** (`shared-users=1`), we must decide when **Hotspot** entries are created and how a **Voucher** behaves when a **User** moves to a second device.

## Decision

1. **DB-only until redemption**: Unused **Vouchers** live only in PostgreSQL and do not pre-create `/ip/hotspot/user` entries on the **Router**. On first redemption, the backend creates a standard wall-clock **Session** (or upgrades an active **Free Trial** in-place) bound to the redeeming device's **MAC Binding** and logs it into the **Hotspot**.
2. **Single-device-at-a-time handover (kick & transfer)**: A redeemed **Voucher** can be used on multiple devices, one at a time, while its **Session** is `ACTIVE` (`endTime > now`). When a second device enters the same **Voucher** code on the same **Router**, the backend disconnects the previous device from `/ip/hotspot/active`, removes its `/ip/hotspot/user` **MAC Binding** entry so `login-by=mac` cannot auto-reconnect it, updates the existing **Session** to the new device's **MAC Binding** and IP, and logs the new device in with the remaining wall-clock `endTime`.
3. **Wall-clock continuity & separate accounting**: Device handover never resets `endTime`. Once a **Voucher**'s **Session** is `EXPIRED` or admin-`TERMINATED`, the **Voucher** cannot be redeemed again. **Voucher** value is tracked separately from online **Payments** (no synthetic **Payment** rows), and **Soft Lock** blocks new **Voucher** generation and new redemptions while allowing active **Sessions** to resume.

## Considered Options

- **Pre-creating inactive Hotspot users on generation**: Rejected because unused batches (hundreds of codes) would bloat MikroTik `/ip/hotspot/user` tables and fail when a **Router** is temporarily offline.
- **Rejecting a second device until the first disconnects**: Rejected because MikroTik `keepalive-timeout` (~2 minutes) and lack of manual logout buttons make switching devices frustrating for **Users**.
- **Permanent lock to first MAC Binding**: Rejected because **Operators** want **Users** to move an active **Voucher** between phone and laptop one device at a time.

## Consequences

- Switching devices requires the **Router**'s **WireGuard Tunnel** and RouterOS API to be reachable so the previous **MAC Binding** is evicted cleanly before the new device logs in.
- **Voucher** redemption requires no phone or email (`Session.userId` may be `null`), and admin revocation of a redeemed **Voucher** works by terminating its linked **Session**.
