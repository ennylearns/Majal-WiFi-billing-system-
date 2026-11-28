import { RouterOSAPI } from 'node-routeros';

export interface MikrotikCredentials {
  host: string;
  port?: number | string;
  username: string;
  password?: string;
}

export type MikrotikConfig = MikrotikCredentials;

export interface UserSession {
  sessionId: string;
  username: string;
  ipAddress: string;
  macAddress: string;
  bytesIn: number;
  bytesOut: number;
  uptime: string;
}

export class MikrotikService {
  public readonly api: RouterOSAPI;
  public readonly host: string;
  public readonly username: string;
  public readonly password: string;
  public readonly port: number;

  constructor(credentials: MikrotikCredentials, api?: RouterOSAPI) {
    if (!credentials || !credentials.host?.trim() || !credentials.username?.trim()) {
      throw new Error('MikrotikService requires explicit credentials (host and username are required)');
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
      port: this.port
    });
  }

  private isMockMode(): boolean {
    return process.env.MOCK_MIKROTIK === 'true';
  }

  async connect(): Promise<void> {
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Connected to ${this.host}:${this.port}`);
      return;
    }
    try {
      await this.api.connect();
      console.log('✅ Connected to MikroTik router');
    } catch (error) {
      console.error('❌ Failed to connect to MikroTik router:', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.isMockMode()) {
      return;
    }
    try {
      await this.api.close();
    } catch (error) {
      console.error('Error disconnecting from router:', error);
    }
  }

  async createHotspotUser(username: string, password: string, profile: string = 'default'): Promise<void> {
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Created hotspot user: ${username} (profile=${profile})`);
      return;
    }
    try {
      await this.connect();
      
      await this.api.write('/ip/hotspot/user/add', [
        `=name=${username}`,
        `=password=${password}`,
        `=profile=${profile}`,
        '=disabled=no'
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
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Removed hotspot user: ${username}`);
      return;
    }
    try {
      await this.connect();
      
      // Find user by name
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
    if (this.isMockMode()) {
      return [];
    }
    try {
      await this.connect();
      
      const activeSessions = await this.api.write('/ip/hotspot/active/print');
      
      return activeSessions.map((session: any) => ({
        sessionId: session['.id'],
        username: session.user || 'unknown',
        ipAddress: session.address || '',
        macAddress: session['mac-address'] || '',
        bytesIn: parseInt(session['bytes-in'] || '0'),
        bytesOut: parseInt(session['bytes-out'] || '0'),
        uptime: session.uptime || '0s'
      }));
    } catch (error) {
      console.error('❌ Failed to get active users:', error);
      return [];
    } finally {
      await this.disconnect();
    }
  }

  async disconnectUser(sessionId: string): Promise<void> {
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Disconnected user session: ${sessionId}`);
      return;
    }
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
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Created user profile: ${profileName} (${rateLimit}, ${sessionTimeout})`);
      return;
    }
    try {
      await this.connect();
      
      await this.api.write('/ip/hotspot/user/profile/add', [
        `=name=${profileName}`,
        `=rate-limit=${rateLimit}`,
        `=session-timeout=${sessionTimeout}`,
        '=shared-users=1',
        '=status-autorefresh=1m'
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
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Updated user profile for ${username} to ${profile}`);
      return;
    }
    try {
      await this.connect();
      
      const users = await this.api.write('/ip/hotspot/user/print', [`?name=${username}`]);
      
      if (users.length > 0) {
        const userId = users[0]['.id'];
        await this.api.write('/ip/hotspot/user/set', [
          `=.id=${userId}`,
          `=profile=${profile}`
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
    if (this.isMockMode()) {
      console.log(`🧪 [Mock MikroTik] Updated active rate-limit for ${username} to ${rateLimit}`);
      return;
    }
    try {
      await this.connect();

      // Check dynamic simple queues created by hotspot for the active user
      const queues = await this.api.write('/queue/simple/print', [`?name=<hotspot-${username}>`]);
      if (queues.length > 0) {
        const queueId = queues[0]['.id'];
        await this.api.write('/queue/simple/set', [
          `=.id=${queueId}`,
          `=max-limit=${rateLimit}`
        ]);
        console.log(`✅ Updated active simple queue rate-limit for ${username} to ${rateLimit}`);
      }
    } catch (error) {
      console.warn(`Could not dynamically adjust simple queue for ${username}:`, error);
    } finally {
      await this.disconnect();
    }
  }

  async getUserUsage(username: string): Promise<{ bytesIn: number; bytesOut: number; uptime: string } | null> {
    if (this.isMockMode()) {
      return null;
    }
    try {
      await this.connect();
      
      const activeSessions = await this.api.write('/ip/hotspot/active/print', [`?user=${username}`]);
      
      if (activeSessions.length > 0) {
        const session = activeSessions[0];
        return {
          bytesIn: parseInt(session['bytes-in'] || '0'),
          bytesOut: parseInt(session['bytes-out'] || '0'),
          uptime: session.uptime || '0s'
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

  // Helper method to convert speed to MikroTik format
  formatSpeedLimit(uploadSpeed: string, downloadSpeed: string): string {
    // Format: upload/download (e.g., "1M/5M" for 1Mbps up, 5Mbps down)
    return `${uploadSpeed}/${downloadSpeed}`;
  }

  // Helper method to convert time to seconds
  formatSessionTimeout(hours: number): string {
    return `${hours * 3600}s`;
  }
}
