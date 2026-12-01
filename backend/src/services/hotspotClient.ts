import { RouterOSAPI } from 'node-routeros';

export interface HotspotCredentials {
  host: string;
  port?: number | string;
  username: string;
  password?: string;
}

export interface HotspotRouterRecord {
  host: string;
  port: number;
  username: string;
  password: string;
}

export function toHotspotCredentials(router: HotspotRouterRecord): HotspotCredentials {
  return {
    host: router.host,
    port: router.port,
    username: router.username,
    password: router.password,
  };
}

export interface UserSession {
  sessionId: string;
  username: string;
  ipAddress: string;
  macAddress: string;
  bytesIn: number;
  bytesOut: number;
  uptime: string;
}

export interface UserUsage {
  bytesIn: number;
  bytesOut: number;
  uptime: string;
}

export interface HotspotClient {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  createHotspotUser(username: string, password: string, profile?: string): Promise<void>;
  removeHotspotUser(username: string): Promise<void>;
  getActiveUsers(): Promise<UserSession[]>;
  disconnectUser(sessionId: string): Promise<void>;
  createUserProfile(profileName: string, rateLimit: string, sessionTimeout: string): Promise<void>;
  updateUserProfile(username: string, profile: string): Promise<void>;
  updateActiveUserRateLimit(username: string, rateLimit: string): Promise<void>;
  getUserUsage(username: string): Promise<UserUsage | null>;
  formatSpeedLimit(uploadSpeed: string, downloadSpeed: string): string;
  formatSessionTimeout(hours: number): string;
}

export type HotspotClientFactory = (credentials: HotspotCredentials) => HotspotClient;

export interface RouterOSTransport {
  connect(): Promise<unknown>;
  close(): Promise<unknown>;
  write(command: string, ...params: string[][]): Promise<any[]>;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
}

export function formatSpeedLimit(uploadSpeed: string, downloadSpeed: string): string {
  return `${uploadSpeed}/${downloadSpeed}`;
}

export function formatSessionTimeout(hours: number): string {
  return `${hours * 3600}s`;
}

export class MikrotikHotspot implements HotspotClient {
  public readonly api: RouterOSTransport;
  public readonly host: string;
  public readonly username: string;
  public readonly password: string;
  public readonly port: number;

  constructor(credentials: HotspotCredentials, api?: RouterOSTransport) {
    if (!credentials || !credentials.host?.trim() || !credentials.username?.trim()) {
      throw new Error('MikrotikHotspot requires explicit credentials (host and username are required)');
    }

    this.host = credentials.host.trim();
    this.username = credentials.username.trim();
    this.password = credentials.password ?? '';
    this.port = typeof credentials.port === 'string'
      ? parseInt(credentials.port, 10)
      : (credentials.port ?? 8728);

    this.api = api || new RouterOSAPI({
      host: this.host,
      user: this.username,
      password: this.password,
      port: this.port,
    });
  }

  async connect(): Promise<void> {
    try {
      await this.api.connect();
      console.log('✅ Connected to MikroTik router');
    } catch (error) {
      console.error('❌ Failed to connect to MikroTik router:', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.api.close();
    } catch (error) {
      console.error('Error disconnecting from router:', error);
    }
  }

  async createHotspotUser(username: string, password: string, profile: string = 'default'): Promise<void> {
    try {
      await this.connect();

      await this.api.write('/ip/hotspot/user/add', [
        `=name=${username}`,
        `=password=${password}`,
        `=profile=${profile}`,
        '=disabled=no',
      ]);

      console.log(`✅ Created hotspot user: ${username}`);
    } catch (error) {
      console.error('❌ Failed to create hotspot user:', error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async removeHotspotUser(username: string): Promise<void> {
    try {
      await this.connect();

      const users = await this.api.write('/ip/hotspot/user/print', [`?name=${username}`]);

      if (users.length > 0) {
        const userId = users[0]['.id'];
        await this.api.write('/ip/hotspot/user/remove', [`=.id=${userId}`]);
        console.log(`✅ Removed hotspot user: ${username}`);
      }
    } catch (error) {
      console.error('❌ Failed to remove hotspot user:', error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async getActiveUsers(): Promise<UserSession[]> {
    try {
      await this.connect();

      const activeSessions = await this.api.write('/ip/hotspot/active/print');

      return activeSessions.map((session: any) => ({
        sessionId: session['.id'],
        username: session.user || 'unknown',
        ipAddress: session.address || '',
        macAddress: session['mac-address'] || '',
        bytesIn: parseInt(session['bytes-in'] || '0', 10),
        bytesOut: parseInt(session['bytes-out'] || '0', 10),
        uptime: session.uptime || '0s',
      }));
    } catch (error) {
      console.error('❌ Failed to get active users:', error);
      return [];
    } finally {
      await this.disconnect();
    }
  }

  async disconnectUser(sessionId: string): Promise<void> {
    try {
      await this.connect();

      await this.api.write('/ip/hotspot/active/remove', [`=.id=${sessionId}`]);
      console.log(`✅ Disconnected user session: ${sessionId}`);
    } catch (error) {
      console.error('❌ Failed to disconnect user:', error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async createUserProfile(profileName: string, rateLimit: string, sessionTimeout: string): Promise<void> {
    try {
      await this.connect();

      await this.api.write('/ip/hotspot/user/profile/add', [
        `=name=${profileName}`,
        `=rate-limit=${rateLimit}`,
        `=session-timeout=${sessionTimeout}`,
        '=shared-users=1',
        '=status-autorefresh=1m',
      ]);

      console.log(`✅ Created user profile: ${profileName}`);
    } catch (error) {
      console.error('❌ Failed to create user profile:', error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async updateUserProfile(username: string, profile: string): Promise<void> {
    try {
      await this.connect();

      const users = await this.api.write('/ip/hotspot/user/print', [`?name=${username}`]);

      if (users.length > 0) {
        const userId = users[0]['.id'];
        await this.api.write('/ip/hotspot/user/set', [
          `=.id=${userId}`,
          `=profile=${profile}`,
        ]);
        console.log(`✅ Updated user profile for ${username} to ${profile}`);
      }
    } catch (error) {
      console.error('❌ Failed to update user profile:', error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async updateActiveUserRateLimit(username: string, rateLimit: string): Promise<void> {
    try {
      await this.connect();

      const queues = await this.api.write('/queue/simple/print', [`?name=<hotspot-${username}>`]);
      if (queues.length > 0) {
        const queueId = queues[0]['.id'];
        await this.api.write('/queue/simple/set', [
          `=.id=${queueId}`,
          `=max-limit=${rateLimit}`,
        ]);
        console.log(`✅ Updated active simple queue rate-limit for ${username} to ${rateLimit}`);
      }
    } catch (error) {
      console.warn(`Could not dynamically adjust simple queue for ${username}:`, error);
    } finally {
      await this.disconnect();
    }
  }

  async getUserUsage(username: string): Promise<UserUsage | null> {
    try {
      await this.connect();

      const activeSessions = await this.api.write('/ip/hotspot/active/print', [`?user=${username}`]);

      if (activeSessions.length > 0) {
        const session = activeSessions[0];
        return {
          bytesIn: parseInt(session['bytes-in'] || '0', 10),
          bytesOut: parseInt(session['bytes-out'] || '0', 10),
          uptime: session.uptime || '0s',
        };
      }

      return null;
    } catch (error) {
      console.error('❌ Failed to get user usage:', error);
      return null;
    } finally {
      await this.disconnect();
    }
  }

  formatSpeedLimit(uploadSpeed: string, downloadSpeed: string): string {
    return formatSpeedLimit(uploadSpeed, downloadSpeed);
  }

  formatSessionTimeout(hours: number): string {
    return formatSessionTimeout(hours);
  }
}

export interface FakeHotspotUser {
  username: string;
  password: string;
  profile: string;
  disabled: boolean;
}

export interface FakeHotspotProfile {
  name: string;
  rateLimit: string;
  sessionTimeout: string;
}

export type FakeHotspotOperation =
  | 'createHotspotUser'
  | 'removeHotspotUser'
  | 'getActiveUsers'
  | 'disconnectUser'
  | 'createUserProfile'
  | 'updateUserProfile'
  | 'updateActiveUserRateLimit'
  | 'getUserUsage';

export class FakeHotspot implements HotspotClient {
  public readonly host: string;
  public readonly username: string;
  public readonly password: string;
  public readonly port: number;

  public connected = false;
  public connectCount = 0;
  public disconnectCount = 0;

  public readonly users = new Map<string, FakeHotspotUser>();
  public readonly profiles = new Map<string, FakeHotspotProfile>();
  public readonly activeSessions = new Map<string, UserSession>();
  public readonly rateLimits = new Map<string, string>();

  private connectError: Error | null = null;
  private readonly operationErrors = new Map<FakeHotspotOperation, Error>();

  constructor(credentials?: HotspotCredentials) {
    this.host = credentials?.host?.trim() || 'fake-hotspot.local';
    this.username = credentials?.username?.trim() || 'fake-admin';
    this.password = credentials?.password ?? '';
    this.port = typeof credentials?.port === 'string'
      ? parseInt(credentials.port, 10)
      : (credentials?.port ?? 8728);
  }

  setConnectError(error: Error | null): void {
    this.connectError = error;
  }

  setOperationError(operation: FakeHotspotOperation, error: Error | null): void {
    if (error === null) {
      this.operationErrors.delete(operation);
    } else {
      this.operationErrors.set(operation, error);
    }
  }

  seedActiveSession(session: UserSession): void {
    this.activeSessions.set(session.sessionId, { ...session });
  }

  reset(): void {
    this.connected = false;
    this.connectCount = 0;
    this.disconnectCount = 0;
    this.users.clear();
    this.profiles.clear();
    this.activeSessions.clear();
    this.rateLimits.clear();
    this.connectError = null;
    this.operationErrors.clear();
  }

  private throwIfOperationFailed(operation: FakeHotspotOperation): void {
    const error = this.operationErrors.get(operation);
    if (error) {
      throw error;
    }
  }

  async connect(): Promise<void> {
    this.connectCount++;
    if (this.connectError) {
      throw this.connectError;
    }
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.disconnectCount++;
    this.connected = false;
  }

  async createHotspotUser(username: string, password: string, profile: string = 'default'): Promise<void> {
    this.throwIfOperationFailed('createHotspotUser');
    this.users.set(username, {
      username,
      password,
      profile,
      disabled: false,
    });
  }

  async removeHotspotUser(username: string): Promise<void> {
    this.throwIfOperationFailed('removeHotspotUser');
    this.users.delete(username);
    this.rateLimits.delete(username);
  }

  async getActiveUsers(): Promise<UserSession[]> {
    this.throwIfOperationFailed('getActiveUsers');
    return Array.from(this.activeSessions.values()).map((session) => ({ ...session }));
  }

  async disconnectUser(sessionId: string): Promise<void> {
    this.throwIfOperationFailed('disconnectUser');
    this.activeSessions.delete(sessionId);
  }

  async createUserProfile(profileName: string, rateLimit: string, sessionTimeout: string): Promise<void> {
    this.throwIfOperationFailed('createUserProfile');
    this.profiles.set(profileName, {
      name: profileName,
      rateLimit,
      sessionTimeout,
    });
  }

  async updateUserProfile(username: string, profile: string): Promise<void> {
    this.throwIfOperationFailed('updateUserProfile');
    const existing = this.users.get(username);
    if (existing) {
      this.users.set(username, { ...existing, profile });
    }
  }

  async updateActiveUserRateLimit(username: string, rateLimit: string): Promise<void> {
    this.throwIfOperationFailed('updateActiveUserRateLimit');
    this.rateLimits.set(username, rateLimit);
  }

  async getUserUsage(username: string): Promise<UserUsage | null> {
    this.throwIfOperationFailed('getUserUsage');
    for (const session of this.activeSessions.values()) {
      if (session.username === username) {
        return {
          bytesIn: session.bytesIn,
          bytesOut: session.bytesOut,
          uptime: session.uptime,
        };
      }
    }
    return null;
  }

  formatSpeedLimit(uploadSpeed: string, downloadSpeed: string): string {
    return formatSpeedLimit(uploadSpeed, downloadSpeed);
  }

  formatSessionTimeout(hours: number): string {
    return formatSessionTimeout(hours);
  }
}

export function createDefaultHotspotClientFactory(
  env: NodeJS.ProcessEnv = process.env
): HotspotClientFactory {
  const useFake = env.MOCK_MIKROTIK === 'true' || env.MOCK_SERVICES === 'true';

  if (useFake) {
    const instances = new Map<string, FakeHotspot>();
    return (credentials: HotspotCredentials): HotspotClient => {
      const key = `${credentials.host.trim()}:${credentials.port ?? 8728}`;
      let instance = instances.get(key);
      if (!instance) {
        instance = new FakeHotspot(credentials);
        instances.set(key, instance);
      }
      return instance;
    };
  }

  return (credentials: HotspotCredentials): HotspotClient => new MikrotikHotspot(credentials);
}

export const defaultHotspotClientFactory: HotspotClientFactory = createDefaultHotspotClientFactory();
