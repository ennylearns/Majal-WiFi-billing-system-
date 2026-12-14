# Majal WiFi Billing System — Deployment Guide

Production architecture uses three managed/hosted layers:

- **Database**: Supabase PostgreSQL (applied via `prisma migrate deploy`)
- **Backend + WireGuard**: Hostinger Ubuntu VPS running `majalisp-backend` in PM2 **fork** mode behind host-level Nginx + Let's Encrypt HTTPS, with `wg0` (`10.250.0.1/24`, UDP `51820`)
- **Frontend**: Vercel SPA (`frontend/`), using `frontend/vercel.json` rewrites

---

## 1. Supabase PostgreSQL Setup

1. Create a Supabase project and open **Settings → Database → Connection string → URI**.
2. Use the direct/session-mode PostgreSQL URI on port `5432` for Prisma:
   ```env
   DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@db.YOUR_PROJECT.supabase.co:5432/postgres"
   ```
3. Schema changes are applied with committed migrations (`backend/prisma/migrations/`):
   ```bash
   cd backend
   npm run db:generate
   npm run db:migrate:deploy
   ```

---

## 2. Hostinger VPS Setup (Backend + Nginx + WireGuard)

### Prerequisites

- Ubuntu 22.04 LTS or newer with root/sudo access
- Public DNS `A` record pointing your API domain (e.g. `api.yourdomain.com`) to the VPS IP

### Install System Packages

```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs nginx wireguard certbot python3-certbot-nginx
sudo npm install -g pm2
```

### Configure WireGuard Server (`wg0`)

1. Enable IPv4 forwarding:
   ```bash
   sudo sysctl -w net.ipv4.ip_forward=1
   echo "net.ipv4.ip_forward=1" | sudo tee /etc/sysctl.d/99-wireguard.conf
   ```
2. Generate server keys:
   ```bash
   sudo mkdir -p /etc/wireguard
   cd /etc/wireguard
   umask 077
   wg genkey | sudo tee server.key | wg pubkey | sudo tee server.pub
   ```
3. Create `/etc/wireguard/wg0.conf`:
   ```ini
   [Interface]
   Address = 10.250.0.1/24
   ListenPort = 51820
   PrivateKey = <CONTENTS_OF_/etc/wireguard/server.key>
   SaveConfig = false
   ```
4. Enable `wg0` and open firewall ports:
   ```bash
   sudo systemctl enable --now wg-quick@wg0
   sudo ufw allow 22/tcp
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw allow 51820/udp
   sudo ufw --force enable
   ```
5. Ensure the Node.js process user can run `wg` (`wg set` / `wg show`) for dynamic peer registration when routers are added or removed in the Admin UI.

### Clone, Build, and Migrate Backend

```bash
git clone https://github.com/ennylearns/Majal-WiFi-billing-system-.git /var/www/majalisp
cd /var/www/majalisp/backend
npm install
cp .env.example .env
```

Edit `/var/www/majalisp/backend/.env` with production values:

```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@db.YOUR_PROJECT.supabase.co:5432/postgres"
JWT_SECRET="<openssl rand -hex 64>"
JWT_EXPIRES_IN="7d"
PORT=5000
NODE_ENV="production"

BACHS_API_KEY="sk_live_your-bachs-api-key"
BACHS_WEBHOOK_SECRET="your-bachs-webhook-secret"
BACHS_PAYMENT_METHODS="NGN_CARD,NGN_BANK_TRANSFER"
BACHS_SUCCESS_URL="https://wifi.yourdomain.com"
BACHS_CANCEL_URL="https://wifi.yourdomain.com?payment_cancelled=true"

WIREGUARD_INTERFACE="wg0"
WIREGUARD_SERVER_ENDPOINT="api.yourdomain.com:51820"
WIREGUARD_SERVER_PUBLIC_KEY="<CONTENTS_OF_/etc/wireguard/server.pub>"
WIREGUARD_SUBNET="10.250.0.0/24"

PORTAL_DOMAIN="wifi.yourdomain.com"
FRONTEND_URL="https://wifi.yourdomain.com"

ADMIN_EMAIL="admin@yourdomain.com"
ADMIN_PASSWORD="change-me-immediately"
```

Build and migrate:

```bash
npm run build
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
```

> Change the seeded admin password after your first login.

### Run Backend with PM2 (Fork Mode)

Use PM2 **fork** mode (`instances: 1`) so in-process fulfillment deduplication and cron session cleanup (`*/5 * * * *`) run cleanly on a single instance.

Create `/var/www/majalisp/ecosystem.config.js` (gitignored):

```javascript
module.exports = {
  apps: [
    {
      name: "majalisp-backend",
      script: "dist/server.js",
      cwd: "/var/www/majalisp/backend",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT: 5000,
      },
    },
  ],
};
```

Start and persist across reboots:

```bash
pm2 start /var/www/majalisp/ecosystem.config.js
pm2 save
pm2 startup
```

### Configure Host-Level Nginx + Let's Encrypt HTTPS

Create `/etc/nginx/sites-available/majalisp-api`:

```nginx
server {
    listen 80;
    server_name api.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable the site and issue TLS certificates:

```bash
sudo ln -s /etc/nginx/sites-available/majalisp-api /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d api.yourdomain.com
```

Verify health:

```bash
curl https://api.yourdomain.com/health
```

---

## 3. Vercel Frontend Deployment (`frontend/`)

1. Import the repository in Vercel with **Root Directory** set to `frontend`.
2. Framework preset: **Vite** (`npm run build`, output directory `dist`). `frontend/vercel.json` handles SPA routing rewrites to `/index.html`.
3. Configure environment variables in Vercel:
   - `VITE_API_URL` = `https://api.yourdomain.com/api`
   - `VITE_PORTAL_DOMAIN` = `wifi.yourdomain.com` (optional if served on the custom portal domain)
   - Optional branding vars: `VITE_BUSINESS_NAME`, `VITE_COMPANY_NAME`, `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`, `VITE_TIMEZONE`
4. Attach your custom domain (`wifi.yourdomain.com`) in Vercel and confirm `FRONTEND_URL` and `PORTAL_DOMAIN` in `backend/.env` match it.

---

## 4. Bachs.io Payment Gateway Setup

1. In your Bachs.io merchant dashboard, obtain your live API key (`sk_live_...`) and webhook secret.
2. Set `BACHS_API_KEY` and `BACHS_WEBHOOK_SECRET` in `backend/.env` and restart PM2 (`pm2 restart majalisp-backend`).
3. Register the webhook endpoint in Bachs.io:
   ```text
   https://api.yourdomain.com/api/public/payment/webhook
   ```
4. Ensure all published WiFi plans satisfy Bachs.io's NGN minimum checkout requirement (**₦100** minimum).

---

## 5. Two-Stage MikroTik Router Provisioning (RouterOS v7+)

Majal targets **RouterOS v7+** devices and requires no prior manual bridge, DHCP, or Hotspot configuration on the router.

### Stage 1: WireGuard Bootstrap (1-Liner)

1. Open the Admin Dashboard (`https://wifi.yourdomain.com/admin`) → **Routers** → **Add Router**.
2. Enter the router name and location. The backend allocates a tunnel IP (`10.250.0.x`), generates WireGuard keys, and registers the peer on `wg0`.
3. Open the provisioning wizard for the router and copy the signed `/tool fetch` 1-liner (valid for 30 minutes).
4. In **Winbox → New Terminal**, paste the 1-liner and press Enter.
   The router downloads `/api/public/provision/:token`, applies identity, `wg-majal`, firewall allow rule (`majal-wg-api`), and `billing-api` credentials (`10.250.0.1/32` only), then deletes the temporary `.rsc` file.

### Stage 2: Remote Hotspot Build

1. Once the WireGuard handshake is detected, proceed to port selection in the wizard.
2. The backend queries live router interfaces over the RouterOS API (`GET /api/admin/routers/:id/interfaces`) and automatically locks out the active WAN port so tunnel connectivity cannot be disrupted.
3. Select the LAN/WLAN Hotspot ports, optionally enable **Anti-Share** (`TTL=1` tethering block + `shared-users=1`), and run **Configure Hotspot**.
   The backend idempotently creates `bridge-majal-hotspot` (`10.5.50.0/24`), DHCP pool/server, NAT masquerade, `majal-hotspot` server/profile, walled garden rules (including `PORTAL_DOMAIN` and Bachs.io checkout), and `hotspot/login.html` redirect.

### Step 3: 5-Check Router Readiness

Run **Check Readiness** (`POST /api/admin/routers/:id/readiness`) in the wizard or router table to verify all five checks pass:

1. `tunnel` — Active WireGuard handshake on `wg0`
2. `api` — RouterOS API login + board model and RouterOS version
3. `hotspot` — `bridge-majal-hotspot` + `majal-hotspot` server + selected ports attached
4. `redirect` — Hotspot profile + walled garden allow entries
5. `loginPage` — `hotspot/login.html` matches expected portal redirect URL

---

## 6. Operations & Maintenance

### Updating the Backend on Hostinger VPS

```bash
cd /var/www/majalisp
git pull origin main
cd backend
npm install
npm run build
npm run db:generate
npm run db:migrate:deploy
pm2 restart majalisp-backend
```

### Logs & Diagnostics

On the VPS:

```bash
pm2 status
pm2 logs majalisp-backend --lines 50 --nostream
sudo wg show wg0
sudo tail -n 50 /var/log/nginx/error.log
```

From local (use your SSH host/alias, e.g. from `~/.ssh/config` or Brain):

```bash
curl -fsS https://api.yourdomain.com/health
ssh <vps-host> "pm2 status && pm2 logs majalisp-backend --lines 50 --nostream"
ssh <vps-host> "sudo wg show wg0 && sudo tail -n 50 /var/log/nginx/error.log"
```

### Troubleshooting

- **Router Readiness `tunnel_offline`**: Confirm UDP `51820` is open (`sudo ufw status`), `WIREGUARD_SERVER_ENDPOINT` resolves to the VPS public IP, and `wg0` is up (`sudo wg show wg0`).
- **Bachs webhook 401 / payment stuck in `PENDING`**: Confirm `BACHS_WEBHOOK_SECRET` matches the Bachs.io dashboard and the webhook URL is `https://api.yourdomain.com/api/public/payment/webhook`. Status polling (`GET /api/public/payment/status/:id`) also verifies against Bachs.io directly as a fallback.
- **Database migration failure**: Verify `DATABASE_URL` uses Supabase session mode on port `5432` (not transaction pooler port `6543` for Prisma migrations).
