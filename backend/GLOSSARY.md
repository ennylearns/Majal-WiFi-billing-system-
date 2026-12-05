# Majal WiFi Billing System

Billing and captive portal management system for micro-ISP and hotspot operations.

## Language

**Payment**:
A financial transaction record tracking the user's purchase of an internet plan from initiation through gateway settlement.
_Avoid_: Transaction, checkout record

**Payment Gateway**:
An external payment processing adapter that processes customer funds and provides settlement notifications.
_Avoid_: Payment provider, billing aggregator

**Fulfillment**:
The automated process of activating network access (creating or upgrading an active session) once **Payment** settlement is confirmed.
_Avoid_: Activation, completion flow

**User**:
A person with an account in the system, either a WiFi customer or an administrator.
_Avoid_: Customer, account, member, subscriber

**MAC Binding**:
A normalized device MAC address associated with a **User** across their sessions and **Payments**.
_Avoid_: Device record, hardware link

**Router**:
A managed MikroTik network device serving captive-portal WiFi at a physical location.
_Avoid_: AP, node, box

**WireGuard Tunnel**:
An encrypted VPN link between the backend server and a **Router** carrying management traffic.
_Avoid_: VPN, peer link

**Provisioning**:
The two-stage setup of a **Router**: first delivering a signed, time-limited RouterOS 1-line script that configures its **WireGuard Tunnel** and API credentials, then remotely building its **Hotspot**, walled garden, and **Captive Portal** redirect over the RouterOS API on admin-selected ports.
_Avoid_: Onboarding script, bootstrap

**Hotspot**:
The captive-portal WiFi service on a **Router** that controls user access, speed limits, and active connections.
_Avoid_: MikroTik client, hotspot gateway, router API

**Anti-Share**:
Per-**Router** enforcement on a **Hotspot** (single-device login limit plus TTL=1 tethering block) that prevents one active **Session** from being shared across multiple devices.
_Avoid_: Tethering block, sharing lock, TTL limit

**Session**:
A time-bounded network access grant on a **Router**'s **Hotspot**, identified by a session token, that is either paid (linked to a plan) or a **Free Trial**.
_Avoid_: Connection, login record, voucher

**Free Trial**:
A 10-minute unpaid **Session** tied to a **MAC Binding** that can be upgraded in-place to a paid **Session** during **Fulfillment**.
_Avoid_: Trial pass, demo access

**Trial Cooldown**:
The 24-hour waiting period per **MAC Binding** after a **Free Trial** starts before that device is eligible for another **Free Trial**.
_Avoid_: Rate limit, lockout
