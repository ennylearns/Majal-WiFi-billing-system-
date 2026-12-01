import jwt from 'jsonwebtoken';

export const PROVISION_FILE_NAME = 'majal-provision.rsc';
const PROVISIONING_TOKEN_PURPOSE = 'provision';
const PROVISIONING_TOKEN_EXPIRY = '30m';

export interface ProvisioningTokenPayload {
  routerId: string;
  purpose: 'provision';
}

export class ProvisioningConfigError extends Error {
  constructor(message = 'JWT_SECRET not configured') {
    super(message);
    this.name = 'ProvisioningConfigError';
  }
}

function resolveJwtSecret(jwtSecret?: string): string {
  if (!jwtSecret) {
    throw new ProvisioningConfigError('JWT_SECRET not configured');
  }
  return jwtSecret;
}

export function signProvisioningToken(routerId: string, jwtSecret?: string): string {
  if (!routerId) {
    throw new Error('routerId is required');
  }
  return jwt.sign(
    { routerId, purpose: PROVISIONING_TOKEN_PURPOSE },
    resolveJwtSecret(jwtSecret),
    { expiresIn: PROVISIONING_TOKEN_EXPIRY }
  );
}

export function verifyProvisioningToken(
  token: string,
  jwtSecret?: string
): ProvisioningTokenPayload {
  const decoded = jwt.verify(token, resolveJwtSecret(jwtSecret));
  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    decoded.purpose !== PROVISIONING_TOKEN_PURPOSE ||
    typeof decoded.routerId !== 'string' ||
    decoded.routerId.trim() === ''
  ) {
    throw new Error('Invalid provisioning token');
  }
  return {
    routerId: decoded.routerId,
    purpose: PROVISIONING_TOKEN_PURPOSE
  };
}

export function resolveProvisionBaseUrl(
  fallbackBaseUrl: string,
  apiDomain?: string
): string {
  if (apiDomain && apiDomain.trim() !== '') {
    const trimmed = apiDomain.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    return `https://${trimmed}`;
  }
  return fallbackBaseUrl.replace(/\/+$/, '');
}

export function buildProvisioningOneLiner(baseUrl: string, token: string): string {
  const cleanBaseUrl = baseUrl.replace(/\/+$/, '');
  return `/tool fetch mode=https check-certificate=no url="${cleanBaseUrl}/api/public/provision/${token}" dst-path=${PROVISION_FILE_NAME};:delay 2s;/import ${PROVISION_FILE_NAME}`;
}

export function appendProvisioningSelfCleanup(script: string): string {
  return `${script}\n/file remove [find name="${PROVISION_FILE_NAME}"]\n`;
}

export interface ProvisioningRouterInfo {
  id: string;
  name: string;
  username: string;
  password: string;
  wgPrivateKey?: string | null;
  wgTunnelIp?: string | null;
}

export interface ProvisioningScriptOptions {
  serverEndpoint?: string;
  serverPublicKey?: string;
  serverIp?: string;
  portalDomain?: string;
  apiDomain?: string;
  tunnelSubnet?: string;
}

function escapeRouterOsString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$');
}

function normalizeHost(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

export function generateProvisioningScript(
  router: ProvisioningRouterInfo,
  options?: ProvisioningScriptOptions
): string {
  const portalDomain = normalizeHost(
    options?.portalDomain || 'wifi.majal.example.com'
  );

  const apiDomain = normalizeHost(options?.apiDomain || '');

  const rawServerEndpoint =
    options?.serverEndpoint || 'vpn.majal.example.com:51820';

  let endpointAddress = rawServerEndpoint;
  let endpointPort = '51820';
  if (rawServerEndpoint.includes(':')) {
    const parts = rawServerEndpoint.split(':');
    endpointAddress = parts[0];
    endpointPort = parts[1] || '51820';
  }

  const serverPublicKey = options?.serverPublicKey || '';

  const serverIp = options?.serverIp || '10.250.0.1';

  const tunnelSubnet = options?.tunnelSubnet || '10.250.0.0/24';

  const wgPrivateKey = router.wgPrivateKey || '';
  const wgTunnelIp = router.wgTunnelIp || '10.250.0.2';
  const cleanTunnelIp = wgTunnelIp.split('/')[0];

  const safeName = escapeRouterOsString(router.name);
  const safeUsername = escapeRouterOsString(router.username);
  const safePassword = escapeRouterOsString(router.password);
  const safeEndpointAddress = escapeRouterOsString(endpointAddress);
  const safeServerPublicKey = escapeRouterOsString(serverPublicKey);
  const safeWgPrivateKey = escapeRouterOsString(wgPrivateKey);

  const htmlContent = `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=https://${portalDomain}/?routerId=${router.id}&router=$(identity)&mac=$(mac)&ip=$(ip)"><script>window.location.href='https://${portalDomain}/?routerId=${router.id}&router=$(identity)&mac=$(mac)&ip=$(ip)';</script></head><body>Redirecting to portal...</body></html>`;
  const escapedHtmlContent = escapeRouterOsString(htmlContent);

  const walledGardenHosts = [portalDomain];
  if (apiDomain && apiDomain !== portalDomain) {
    walledGardenHosts.push(apiDomain);
  }
  walledGardenHosts.push('*bachs.io*');

  const walledGardenBlock = walledGardenHosts
    .map((host) => {
      const safeHost = escapeRouterOsString(host);
      return `:if ([:len [/ip/hotspot/walled-garden find dst-host="${safeHost}"]] = 0) do={\n    /ip/hotspot/walled-garden add dst-host="${safeHost}" action=allow\n}`;
    })
    .join('\n');

  return `# --------------------------------------------------
# Majal WiFi Billing System - RouterOS v7 Provisioning Script
# Router Name: ${router.name}
# Router ID: ${router.id}
# Generated: ${new Date().toISOString()}
# --------------------------------------------------

# 1. System Identity
/system/identity set name="${safeName}"

# 2. WireGuard Client Interface & Address
:if ([:len [/interface/wireguard find name="wg-majal"]] = 0) do={
    /interface/wireguard add name="wg-majal" listen-port=13231 private-key="${safeWgPrivateKey}"
} else={
    /interface/wireguard set [find name="wg-majal"] private-key="${safeWgPrivateKey}" listen-port=13231
}

:if ([:len [/ip/address find interface="wg-majal"]] = 0) do={
    /ip/address add address="${cleanTunnelIp}/24" interface="wg-majal"
} else={
    /ip/address set [find interface="wg-majal"] address="${cleanTunnelIp}/24"
}

# 3. WireGuard Server Peer
:if ([:len [/interface/wireguard/peers find interface="wg-majal"]] = 0) do={
    /interface/wireguard/peers add interface="wg-majal" public-key="${safeServerPublicKey}" endpoint-address="${safeEndpointAddress}" endpoint-port=${endpointPort} allowed-address="${tunnelSubnet}" persistent-keepalive=25s
} else={
    /interface/wireguard/peers set [find interface="wg-majal"] public-key="${safeServerPublicKey}" endpoint-address="${safeEndpointAddress}" endpoint-port=${endpointPort} allowed-address="${tunnelSubnet}" persistent-keepalive=25s
}

# 4. API Service Lockdown & Firewall Allow Rule
/ip/service set api port=8728 address="${serverIp}/32" disabled=no
:if ([:len [/ip/firewall/filter find comment="majal-wg-api"]] = 0) do={
    /ip/firewall/filter add chain=input in-interface="wg-majal" src-address="${serverIp}" protocol=tcp dst-port=8728 action=accept comment="majal-wg-api" place-before=0
}

# 5. Dedicated API User and Group
:if ([:len [/user/group find name="billing-api"]] = 0) do={
    /user/group add name="billing-api" policy="api,read,write,policy,test"
} else={
    /user/group set [find name="billing-api"] policy="api,read,write,policy,test"
}

:if ([:len [/user find name="${safeUsername}"]] = 0) do={
    /user add name="${safeUsername}" group="billing-api" password="${safePassword}"
} else={
    /user set [find name="${safeUsername}"] group="billing-api" password="${safePassword}"
}

# 6. Hotspot Walled Garden (Portal, API & Bachs)
${walledGardenBlock}

# 7. Hotspot Profile & Captive Portal Redirect
{
    :local hsDir "hotspot"
    :if ([:len [/file find name="flash/hotspot"]] > 0) do={
        :set hsDir "flash/hotspot"
    }
    :local loginFile ($hsDir . "/login.html")
    /ip/hotspot/profile set [find default=yes] html-directory=$hsDir
    :if ([:len [/file find name=$loginFile]] > 0) do={
        /file set [find name=$loginFile] contents="${escapedHtmlContent}"
    } else={
        /file add name=$loginFile contents="${escapedHtmlContent}"
    }
}

:put "MAJAL provisioning completed successfully!"
`;
}

export default {
  generateProvisioningScript,
  signProvisioningToken,
  verifyProvisioningToken,
  resolveProvisionBaseUrl,
  buildProvisioningOneLiner,
  appendProvisioningSelfCleanup
};
