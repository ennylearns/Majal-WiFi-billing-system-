# Frontend

Public captive portal and admin dashboard UI for the Majal WiFi Billing System.

## Language

**Captive Portal**:
The public web entry point where a **User** selects a **Router**, activates a **Free Trial**, or purchases a plan to start a **Session**.
_Avoid_: Customer portal, hotspot page, landing page

**Guest Contact**:
The phone number and email address collected from a **User** in the **Captive Portal** prior to **Payment** initiation.
_Avoid_: Customer identity, guest profile, contact form

**Tunnel Diagnostic**:
The result of a live connection check against a **Router**, showing whether its **WireGuard Tunnel** and management credentials are working or why the connection failed.
_Avoid_: Test result, ping status, health check
