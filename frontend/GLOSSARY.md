# Frontend

Public captive portal and admin dashboard UI for the Majal WiFi Billing System.

## Language

**Captive Portal**:
The public web entry point where a **User** selects a **Router**, activates a **Free Trial**, or purchases a plan to start a **Session**.
_Avoid_: Customer portal, hotspot page, landing page

**Guest Contact**:
The phone number and email address collected from a **User** in the **Captive Portal** prior to **Payment** initiation.
_Avoid_: Customer identity, guest profile, contact form

**Router Readiness**:
The result of five live verification checks against a **Router**—**WireGuard Tunnel**, RouterOS API and board model, **Hotspot** configuration, **Captive Portal** redirect, and login page match—used in both the **Provisioning** wizard and the router fleet list.
_Avoid_: Tunnel Diagnostic, test result, ping status, health check
