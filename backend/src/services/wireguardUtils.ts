import crypto from 'crypto';

export interface WireguardKeyPair {
  publicKey: string;
  privateKey: string;
}

export interface WireguardSubnetDetails {
  networkInt: number;
  serverIpInt: number;
  firstRouterIpInt: number;
  lastRouterIpInt: number;
  serverIp: string;
}

const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');

export function generateWireguardKeyPair(): WireguardKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const pubDer = publicKey.export({ format: 'der', type: 'spki' });
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' });

  const rawPub = pubDer.subarray(pubDer.length - 32);
  const rawPriv = privDer.subarray(privDer.length - 32);

  return {
    publicKey: rawPub.toString('base64'),
    privateKey: rawPriv.toString('base64'),
  };
}

export function deriveWireguardPublicKey(privateKeyBase64: string): string {
  const rawPriv = Buffer.from(privateKeyBase64, 'base64');
  if (rawPriv.length !== 32) {
    throw new Error('Invalid WireGuard private key length: expected 32 bytes');
  }

  const der = Buffer.concat([X25519_PKCS8_PREFIX, rawPriv]);
  const privKeyObj = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const pubDer = crypto.createPublicKey(privKeyObj).export({ format: 'der', type: 'spki' });
  return pubDer.subarray(pubDer.length - 32).toString('base64');
}

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
}

function intToIp(int: number): string {
  return [
    (int >>> 24) & 255,
    (int >>> 16) & 255,
    (int >>> 8) & 255,
    int & 255,
  ].join('.');
}

export function parseWireguardSubnet(subnet: string): WireguardSubnetDetails {
  const parts = subnet.split('/');
  const baseIp = parts[0].trim();
  const prefix = parts[1] ? parseInt(parts[1].trim(), 10) : 24;

  const hostBits = 32 - prefix;
  const networkInt = ((ipToInt(baseIp) >>> hostBits) << hostBits) >>> 0;
  const serverIpInt = (networkInt + 1) >>> 0;
  const firstRouterIpInt = (networkInt + 2) >>> 0;
  const lastRouterIpInt = (networkInt + 2 ** hostBits - 2) >>> 0;

  return {
    networkInt,
    serverIpInt,
    firstRouterIpInt,
    lastRouterIpInt,
    serverIp: intToIp(serverIpInt),
  };
}

export function getWireguardServerIp(subnet: string = '10.250.0.0/24'): string {
  return parseWireguardSubnet(subnet).serverIp;
}

export function allocateWireguardTunnelIp(subnet: string, usedIps: string[] = []): string {
  const { serverIp, firstRouterIpInt, lastRouterIpInt } = parseWireguardSubnet(subnet);

  const unavailableSet = new Set<string>();
  unavailableSet.add(serverIp);

  for (const ip of usedIps) {
    if (ip) {
      unavailableSet.add(ip.trim().split('/')[0]);
    }
  }

  for (let currentInt = firstRouterIpInt; currentInt <= lastRouterIpInt; currentInt++) {
    const candidateIp = intToIp(currentInt);
    if (!unavailableSet.has(candidateIp)) {
      return candidateIp;
    }
  }

  throw new Error(`No available IP addresses remaining in tunnel subnet ${subnet}`);
}
