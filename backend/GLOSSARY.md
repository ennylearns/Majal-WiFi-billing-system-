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
Generating and delivering a signed, time-limited RouterOS setup script that configures a **Router**'s **WireGuard Tunnel**, API credentials, and captive-portal redirect.
_Avoid_: Onboarding script, bootstrap

**Hotspot**:
The captive-portal WiFi service on a **Router** that controls user access, speed limits, and active connections.
_Avoid_: MikroTik client, hotspot gateway, router API
