import { exec } from 'child_process';
import { promisify } from 'util';
import { getWireguardServerIp } from './wireguardUtils';

const execAsync = promisify(exec);
const HANDSHAKE_WINDOW_MS = 3 * 60 * 1000;

export interface PeerHandshakeStatus {
  isConnected: boolean;
  lastHandshakeTime: Date | null;
}

export interface WireguardPeerRecord {
  publicKey: string;
  tunnelIp: string;
  allowedIps: string;
  addedAt: Date;
  lastHandshakeTime?: Date | null;
}

export interface WireguardHealthResult {
  status: 'ok' | 'error';
  message: string;
}

export type CommandExecFn = (command: string) => Promise<{ stdout: string; stderr: string }>;

export interface WireguardClientConfig {
  interfaceName?: string;
  serverEndpoint?: string;
  serverPublicKey?: string;
  subnet?: string;
}

export interface SystemWireguardConfig extends WireguardClientConfig {
  execFn?: CommandExecFn;
}

export interface WireguardClientEnv {
  [key: string]: string | undefined;
  MOCK_WIREGUARD?: string;
  WIREGUARD_INTERFACE?: string;
  WIREGUARD_SERVER_ENDPOINT?: string;
  WIREGUARD_SERVER_PUBLIC_KEY?: string;
  WIREGUARD_SUBNET?: string;
}

export interface WireguardClient {
  getInterfaceName(): string;
  getServerEndpoint(): string;
  getServerPublicKey(): string;
  getServerIp(): string;
  getSubnet(): string;
  addPeer(publicKey: string, tunnelIp: string): Promise<void>;
  removePeer(publicKey: string): Promise<void>;
  getPeerHandshake(publicKey: string): Promise<PeerHandshakeStatus>;
  getAllPeerHandshakes(): Promise<Map<string, PeerHandshakeStatus>>;
  checkHealth(): Promise<WireguardHealthResult>;
}

function isHandshakeRecent(handshakeTime: Date, nowMs: number): boolean {
  const diffMs = nowMs - handshakeTime.getTime();
  return diffMs >= 0 && diffMs <= HANDSHAKE_WINDOW_MS;
}

function parseLatestHandshakes(stdout: string, nowMs: number): Map<string, PeerHandshakeStatus> {
  const handshakes = new Map<string, PeerHandshakeStatus>();
  const lines = stdout.trim().split('\n').filter(Boolean);

  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] && parts[1] !== undefined) {
      const epochSeconds = parseInt(parts[1], 10);
      if (epochSeconds > 0) {
        const handshakeTime = new Date(epochSeconds * 1000);
        handshakes.set(parts[0], {
          isConnected: isHandshakeRecent(handshakeTime, nowMs),
          lastHandshakeTime: handshakeTime,
        });
      } else {
        handshakes.set(parts[0], { isConnected: false, lastHandshakeTime: null });
      }
    }
  }

  return handshakes;
}

function isMissingWgCliError(error: any): boolean {
  const msg = error?.message || String(error);
  const code = error?.code;
  return (
    code === 'ENOENT' ||
    code === 127 ||
    msg.includes('not recognized') ||
    msg.includes('command not found') ||
    msg.includes('wg command not available') ||
    msg.includes('No such file or directory')
  );
}

export class SystemWireguard implements WireguardClient {
  private readonly interfaceName: string;
  private readonly serverEndpoint: string;
  private readonly serverPublicKey: string;
  private readonly subnet: string;
  private readonly execFn: CommandExecFn;

  constructor(config?: SystemWireguardConfig) {
    this.interfaceName = config?.interfaceName || 'wg0';
    this.serverEndpoint = config?.serverEndpoint || '';
    this.serverPublicKey = config?.serverPublicKey || '';
    this.subnet = config?.subnet || '10.250.0.0/24';
    this.execFn = config?.execFn ?? execAsync;
  }

  public getInterfaceName(): string {
    return this.interfaceName;
  }

  public getServerEndpoint(): string {
    return this.serverEndpoint;
  }

  public getServerPublicKey(): string {
    return this.serverPublicKey;
  }

  public getSubnet(): string {
    return this.subnet;
  }

  public getServerIp(): string {
    return getWireguardServerIp(this.subnet);
  }

  private async executeCommand(command: string): Promise<{ stdout: string; stderr: string }> {
    try {
      return await this.execFn(command);
    } catch (error: any) {
      if (isMissingWgCliError(error)) {
        throw new Error(
          'wg binary not found and MOCK_WIREGUARD is not set to "true". ' +
          'Install the wg CLI for production use, or set MOCK_WIREGUARD=true for local development.'
        );
      }
      throw error;
    }
  }

  public async addPeer(publicKey: string, tunnelIp: string): Promise<void> {
    const cleanIp = tunnelIp.split('/')[0].trim();
    const allowedIps = `${cleanIp}/32`;
    const command = `wg set ${this.interfaceName} peer "${publicKey}" allowed-ips "${allowedIps}"`;
    await this.executeCommand(command);
  }

  public async removePeer(publicKey: string): Promise<void> {
    const command = `wg set ${this.interfaceName} peer "${publicKey}" remove`;
    await this.executeCommand(command);
  }

  public async getPeerHandshake(publicKey: string): Promise<PeerHandshakeStatus> {
    const handshakes = await this.getAllPeerHandshakes();
    return handshakes.get(publicKey) ?? { isConnected: false, lastHandshakeTime: null };
  }

  public async getAllPeerHandshakes(): Promise<Map<string, PeerHandshakeStatus>> {
    const command = `wg show ${this.interfaceName} latest-handshakes`;
    const result = await this.executeCommand(command);
    return parseLatestHandshakes(result.stdout || '', Date.now());
  }

  public async checkHealth(): Promise<WireguardHealthResult> {
    try {
      await this.executeCommand('wg show');
      return {
        status: 'ok',
        message: 'Interface active',
      };
    } catch (error: any) {
      return {
        status: 'error',
        message: error?.message || 'WireGuard check failed',
      };
    }
  }
}

export class FakeWireguard implements WireguardClient {
  private readonly interfaceName: string;
  private readonly serverEndpoint: string;
  private readonly serverPublicKey: string;
  private readonly subnet: string;
  private readonly peers = new Map<string, WireguardPeerRecord>();
  private healthResult: WireguardHealthResult = {
    status: 'ok',
    message: 'Interface active',
  };
  private failAddPeerError: Error | null = null;
  private failRemovePeerError: Error | null = null;
  private failGetPeerHandshakeError: Error | null = null;
  private failGetAllPeerHandshakesError: Error | null = null;

  constructor(config?: WireguardClientConfig) {
    this.interfaceName = config?.interfaceName || 'wg0';
    this.serverEndpoint = config?.serverEndpoint || '';
    this.serverPublicKey = config?.serverPublicKey || '';
    this.subnet = config?.subnet || '10.250.0.0/24';
  }

  public getInterfaceName(): string {
    return this.interfaceName;
  }

  public getServerEndpoint(): string {
    return this.serverEndpoint;
  }

  public getServerPublicKey(): string {
    return this.serverPublicKey;
  }

  public getSubnet(): string {
    return this.subnet;
  }

  public getServerIp(): string {
    return getWireguardServerIp(this.subnet);
  }

  public async addPeer(publicKey: string, tunnelIp: string): Promise<void> {
    if (this.failAddPeerError) {
      throw this.failAddPeerError;
    }

    const cleanIp = tunnelIp.split('/')[0].trim();
    const allowedIps = `${cleanIp}/32`;

    this.peers.set(publicKey, {
      publicKey,
      tunnelIp: cleanIp,
      allowedIps,
      addedAt: new Date(),
      lastHandshakeTime: new Date(),
    });
  }

  public async removePeer(publicKey: string): Promise<void> {
    if (this.failRemovePeerError) {
      throw this.failRemovePeerError;
    }

    this.peers.delete(publicKey);
  }

  public async getPeerHandshake(publicKey: string): Promise<PeerHandshakeStatus> {
    if (this.failGetPeerHandshakeError) {
      throw this.failGetPeerHandshakeError;
    }

    const peer = this.peers.get(publicKey);
    if (peer?.lastHandshakeTime) {
      return {
        isConnected: isHandshakeRecent(peer.lastHandshakeTime, Date.now()),
        lastHandshakeTime: peer.lastHandshakeTime,
      };
    }
    return { isConnected: false, lastHandshakeTime: null };
  }

  public async getAllPeerHandshakes(): Promise<Map<string, PeerHandshakeStatus>> {
    if (this.failGetAllPeerHandshakesError) {
      throw this.failGetAllPeerHandshakesError;
    }

    const now = Date.now();
    const handshakes = new Map<string, PeerHandshakeStatus>();

    for (const [publicKey, peer] of this.peers.entries()) {
      if (peer.lastHandshakeTime) {
        handshakes.set(publicKey, {
          isConnected: isHandshakeRecent(peer.lastHandshakeTime, now),
          lastHandshakeTime: peer.lastHandshakeTime,
        });
      } else {
        handshakes.set(publicKey, { isConnected: false, lastHandshakeTime: null });
      }
    }

    return handshakes;
  }

  public async checkHealth(): Promise<WireguardHealthResult> {
    return { ...this.healthResult };
  }

  public getPeer(publicKey: string): WireguardPeerRecord | undefined {
    return this.peers.get(publicKey);
  }

  public getPeers(): Map<string, WireguardPeerRecord> {
    return new Map(this.peers);
  }

  public setHandshake(publicKey: string, time: Date | null): void {
    const peer = this.peers.get(publicKey);
    if (peer) {
      peer.lastHandshakeTime = time;
    } else {
      this.peers.set(publicKey, {
        publicKey,
        tunnelIp: '',
        allowedIps: '',
        addedAt: new Date(),
        lastHandshakeTime: time,
      });
    }
  }

  public setHealth(health: WireguardHealthResult): void {
    this.healthResult = { ...health };
  }

  public setFailAddPeer(error: Error | string | null): void {
    this.failAddPeerError = typeof error === 'string' ? new Error(error) : error;
  }

  public setFailRemovePeer(error: Error | string | null): void {
    this.failRemovePeerError = typeof error === 'string' ? new Error(error) : error;
  }

  public setFailGetPeerHandshake(error: Error | string | null): void {
    this.failGetPeerHandshakeError = typeof error === 'string' ? new Error(error) : error;
  }

  public setFailGetAllPeerHandshakes(error: Error | string | null): void {
    this.failGetAllPeerHandshakesError = typeof error === 'string' ? new Error(error) : error;
  }

  public clear(): void {
    this.peers.clear();
    this.healthResult = { status: 'ok', message: 'Interface active' };
    this.failAddPeerError = null;
    this.failRemovePeerError = null;
    this.failGetPeerHandshakeError = null;
    this.failGetAllPeerHandshakesError = null;
  }
}

export function createWireguardClient(
  env: WireguardClientEnv = process.env,
  execFn?: CommandExecFn
): WireguardClient {
  const config: WireguardClientConfig = {
    interfaceName: env.WIREGUARD_INTERFACE || 'wg0',
    serverEndpoint: env.WIREGUARD_SERVER_ENDPOINT || '',
    serverPublicKey: env.WIREGUARD_SERVER_PUBLIC_KEY || '',
    subnet: env.WIREGUARD_SUBNET || '10.250.0.0/24',
  };

  if (env.MOCK_WIREGUARD === 'true') {
    return new FakeWireguard(config);
  }

  return new SystemWireguard({ ...config, execFn });
}
