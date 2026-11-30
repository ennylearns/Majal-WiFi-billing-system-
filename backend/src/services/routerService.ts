import crypto from 'crypto';
import { PrismaClient, Router } from '@prisma/client';
import wireguardService, { WireguardClient } from './wireguardService';
import { generateWireguardKeyPair, allocateWireguardTunnelIp } from './wireguardUtils';
import { MikrotikService, MikrotikCredentials, UserSession } from './mikrotikService';
import {
  appendProvisioningSelfCleanup,
  buildProvisioningOneLiner,
  generateProvisioningScript,
  ProvisioningRouterInfo,
  ProvisioningScriptOptions,
  resolveProvisionBaseUrl,
  signProvisioningToken,
  verifyProvisioningToken,
} from './provisioningScriptService';
import { prisma as defaultPrisma } from '../database/db';

export { ProvisioningScriptOptions };

export type DeleteRouterResult =
  | { outcome: 'deactivated'; router: Router }
  | { outcome: 'deleted' };

export type TestConnectionStatus = 'online' | 'tunnel_offline' | 'auth_failed' | 'unreachable';

export type RouterProvisioningStatus = 'online' | 'pending' | 'offline' | 'inactive';

export type RouterWithStatus = Router & {
  tunnelConnected: boolean;
  lastHandshakeAt: string | null;
  provisioningStatus: RouterProvisioningStatus;
};

export interface TestConnectionResult {
  success: boolean;
  status: TestConnectionStatus;
  message?: string;
  error?: string;
}

export interface RouterStatusResult {
  activeUsers: number;
  users: UserSession[];
}

export type MikrotikServiceFactory = (credentials: MikrotikCredentials) => MikrotikService;

export type ProvisioningScriptGenerator = (
  router: ProvisioningRouterInfo,
  options?: ProvisioningScriptOptions
) => string;

export interface CreateRouterInput {
  name: string;
  location: string;
  port?: number;
  username?: string;
  password?: string;
  host?: string;
}

export interface UpdateRouterInput {
  name?: string;
  location?: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  isActive?: boolean;
}

export interface ProvisioningConfig {
  jwtSecret?: string;
  portalDomain?: string;
  apiDomain?: string;
  serverEndpoint?: string;
  serverPublicKey?: string;
  serverIp?: string;
  tunnelSubnet?: string;
}

export interface ProvisioningBundle {
  script: string;
  oneLiner: string;
  token: string;
}

export class ProvisioningTokenError extends Error {
  constructor(message = 'Invalid or expired provisioning token') {
    super(message);
    this.name = 'ProvisioningTokenError';
  }
}

export class RouterInactiveError extends Error {
  constructor(message = 'Router is inactive') {
    super(message);
    this.name = 'RouterInactiveError';
  }
}

const defaultMikrotikFactory: MikrotikServiceFactory = (creds) => new MikrotikService(creds);

export class RouterService {
  private prisma: PrismaClient;
  private wireguard: WireguardClient;
  private mikrotikFactory: MikrotikServiceFactory;
  private provisioningScriptGenerator: ProvisioningScriptGenerator;
  private provisioningConfig?: ProvisioningConfig;

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    wireguardClient: WireguardClient = wireguardService,
    mikrotikFactory: MikrotikServiceFactory = defaultMikrotikFactory,
    provisioningScriptGenerator: ProvisioningScriptGenerator = generateProvisioningScript,
    provisioningConfig?: ProvisioningConfig
  ) {
    this.prisma = prismaClient;
    this.wireguard = wireguardClient;
    this.mikrotikFactory = mikrotikFactory;
    this.provisioningScriptGenerator = provisioningScriptGenerator;
    this.provisioningConfig = provisioningConfig;
  }

  async listRouters(): Promise<RouterWithStatus[]> {
    const routers = await this.prisma.router.findMany({
      orderBy: { createdAt: 'desc' },
    });

    const handshakes = await this.wireguard.getAllPeerHandshakes();

    return routers.map((router) => {
      if (!router.isActive) {
        return {
          ...router,
          tunnelConnected: false,
          lastHandshakeAt: null,
          provisioningStatus: 'inactive' as const,
        };
      }

      if (!router.wgPublicKey) {
        return {
          ...router,
          tunnelConnected: false,
          lastHandshakeAt: null,
          provisioningStatus: 'online' as const,
        };
      }

      const status = handshakes.get(router.wgPublicKey);
      if (status?.isConnected) {
        return {
          ...router,
          tunnelConnected: true,
          lastHandshakeAt: status.lastHandshakeTime ? status.lastHandshakeTime.toISOString() : null,
          provisioningStatus: 'online' as const,
        };
      }

      if (status?.lastHandshakeTime) {
        return {
          ...router,
          tunnelConnected: false,
          lastHandshakeAt: status.lastHandshakeTime.toISOString(),
          provisioningStatus: 'offline' as const,
        };
      }

      return {
        ...router,
        tunnelConnected: false,
        lastHandshakeAt: null,
        provisioningStatus: 'pending' as const,
      };
    });
  }

  async getRouterById(id: string): Promise<Router | null> {
    return await this.prisma.router.findUnique({
      where: { id },
    });
  }

  async createRouter(data: CreateRouterInput): Promise<Router> {
    const username: string =
      data.username || `router_${crypto.randomBytes(4).toString('hex')}`;
    const password: string =
      data.password || crypto.randomBytes(16).toString('hex');

    const keyPair = generateWireguardKeyPair();

    const existingRouters = await this.prisma.router.findMany({
      select: { wgTunnelIp: true },
    });
    const usedIps = existingRouters
      .map((r) => r.wgTunnelIp)
      .filter((ip): ip is string => ip !== null);

    const tunnelIp = allocateWireguardTunnelIp(this.wireguard.getSubnet(), usedIps);
    const host = data.host || tunnelIp;
    const port = data.port !== undefined ? Number(data.port) : 8728;

    const routerRecord = await this.prisma.router.create({
      data: {
        name: data.name,
        location: data.location,
        host,
        port,
        username,
        password,
        wgPublicKey: keyPair.publicKey,
        wgPrivateKey: keyPair.privateKey,
        wgTunnelIp: tunnelIp,
      },
    });

    try {
      await this.wireguard.addPeer(keyPair.publicKey, tunnelIp);
    } catch (wgErr) {
      await this.prisma.router.delete({ where: { id: routerRecord.id } });
      throw wgErr;
    }

    return routerRecord;
  }

  async updateRouter(id: string, data: UpdateRouterInput): Promise<Router> {
    const existingRouter = await this.prisma.router.findUnique({ where: { id } });
    if (!existingRouter) {
      throw new Error('Router not found');
    }

    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.location !== undefined) updateData.location = data.location;
    if (data.host !== undefined) updateData.host = data.host;
    if (data.port !== undefined) updateData.port = Number(data.port);
    if (data.username !== undefined) updateData.username = data.username;
    if (data.password !== undefined) updateData.password = data.password;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    return await this.prisma.router.update({
      where: { id },
      data: updateData,
    });
  }

  async deleteRouter(id: string): Promise<DeleteRouterResult> {
    const existingRouter = await this.prisma.router.findUnique({ where: { id } });
    if (!existingRouter) {
      throw new Error(`Router not found: ${id}`);
    }

    const activeSessionsCount = await this.prisma.session.count({
      where: { routerId: id, status: 'ACTIVE' },
    });

    if (activeSessionsCount > 0) {
      const router = await this.prisma.router.update({
        where: { id },
        data: { isActive: false },
      });
      return { outcome: 'deactivated', router };
    }

    if (existingRouter.wgPublicKey) {
      await this.wireguard.removePeer(existingRouter.wgPublicKey);
    }

    await this.prisma.router.delete({ where: { id } });
    return { outcome: 'deleted' };
  }

  async testConnection(id: string): Promise<TestConnectionResult> {
    const routerRecord = await this.prisma.router.findUnique({ where: { id } });
    if (!routerRecord) {
      throw new Error('Router not found');
    }

    if (routerRecord.wgPublicKey) {
      const handshake = await this.wireguard.getPeerHandshake(routerRecord.wgPublicKey);
      if (!handshake.isConnected) {
        return {
          success: false,
          status: 'tunnel_offline',
          error: 'WireGuard tunnel offline (no recent handshake from router)',
        };
      }
    }

    const mikrotik = this.mikrotikFactory({
      host: routerRecord.host,
      port: routerRecord.port,
      username: routerRecord.username,
      password: routerRecord.password,
    });

    try {
      await mikrotik.connect();
      await mikrotik.disconnect();
      return {
        success: true,
        status: 'online',
        message: 'Router connected successfully',
      };
    } catch (connErr: any) {
      const message = connErr?.message || '';
      const isAuthError =
        message.toLowerCase().includes('cannot log in') ||
        message.toLowerCase().includes('invalid user') ||
        message.toLowerCase().includes('auth') ||
        message.toLowerCase().includes('login') ||
        message.toLowerCase().includes('wrong password') ||
        message.toLowerCase().includes('access denied');

      return {
        success: false,
        status: isAuthError ? 'auth_failed' : 'unreachable',
        error: message || (isAuthError ? 'Authentication failed' : 'Router unreachable'),
      };
    }
  }

  async getActiveUsers(id: string): Promise<UserSession[]> {
    const routerRecord = await this.prisma.router.findUnique({ where: { id } });
    if (!routerRecord) {
      throw new Error('Router not found');
    }

    const mikrotik = this.mikrotikFactory({
      host: routerRecord.host,
      port: routerRecord.port,
      username: routerRecord.username,
      password: routerRecord.password,
    });

    return await mikrotik.getActiveUsers();
  }

  async getRouterStatus(id: string): Promise<RouterStatusResult> {
    const users = await this.getActiveUsers(id);
    return {
      activeUsers: users.length,
      users,
    };
  }

  private resolveProvisioningConfig(): ProvisioningConfig {
    if (this.provisioningConfig !== undefined) {
      return this.provisioningConfig;
    }
    return {
      jwtSecret: process.env.JWT_SECRET,
      portalDomain: process.env.PORTAL_DOMAIN,
      apiDomain: process.env.API_DOMAIN,
    };
  }

  private buildProvisioningScriptOptions(
    overrides?: ProvisioningScriptOptions
  ): ProvisioningScriptOptions {
    const config = this.resolveProvisioningConfig();
    const serverEndpoint =
      overrides?.serverEndpoint ??
      config.serverEndpoint ??
      (this.wireguard.getServerEndpoint() || undefined);
    const serverPublicKey =
      overrides?.serverPublicKey ??
      config.serverPublicKey ??
      (this.wireguard.getServerPublicKey() || undefined);
    const serverIp =
      overrides?.serverIp ??
      config.serverIp ??
      (this.wireguard.getServerIp() || undefined);
    const tunnelSubnet =
      overrides?.tunnelSubnet ??
      config.tunnelSubnet ??
      (this.wireguard.getSubnet() || undefined);
    const portalDomain = overrides?.portalDomain ?? config.portalDomain;
    const apiDomain = overrides?.apiDomain ?? config.apiDomain;

    return {
      ...(serverEndpoint !== undefined ? { serverEndpoint } : {}),
      ...(serverPublicKey !== undefined ? { serverPublicKey } : {}),
      ...(serverIp !== undefined ? { serverIp } : {}),
      ...(tunnelSubnet !== undefined ? { tunnelSubnet } : {}),
      ...(portalDomain !== undefined ? { portalDomain } : {}),
      ...(apiDomain !== undefined ? { apiDomain } : {}),
    };
  }

  async generateProvisioningScript(
    id: string,
    options?: ProvisioningScriptOptions
  ): Promise<string> {
    const routerRecord = await this.prisma.router.findUnique({ where: { id } });
    if (!routerRecord) {
      throw new Error('Router not found');
    }

    return this.provisioningScriptGenerator(
      routerRecord,
      this.buildProvisioningScriptOptions(options)
    );
  }

  async getProvisioningBundle(
    id: string,
    fallbackBaseUrl = '',
    options?: ProvisioningScriptOptions
  ): Promise<ProvisioningBundle> {
    const routerRecord = await this.prisma.router.findUnique({ where: { id } });
    if (!routerRecord) {
      throw new Error('Router not found');
    }

    const config = this.resolveProvisioningConfig();
    const script = this.provisioningScriptGenerator(
      routerRecord,
      this.buildProvisioningScriptOptions(options)
    );
    const token = signProvisioningToken(routerRecord.id, config.jwtSecret);
    const apiDomain = options?.apiDomain ?? config.apiDomain ?? '';
    const baseUrl = resolveProvisionBaseUrl(fallbackBaseUrl, apiDomain);
    const oneLiner = buildProvisioningOneLiner(baseUrl, token);

    return {
      script,
      oneLiner,
      token,
    };
  }

  async redeemProvisioningToken(
    token: string,
    options?: ProvisioningScriptOptions
  ): Promise<string> {
    const config = this.resolveProvisioningConfig();
    let routerId: string;
    try {
      const payload = verifyProvisioningToken(token, config.jwtSecret);
      routerId = payload.routerId;
    } catch (err: any) {
      if (err?.message === 'JWT_SECRET not configured') {
        throw err;
      }
      throw new ProvisioningTokenError();
    }

    const routerRecord = await this.prisma.router.findUnique({ where: { id: routerId } });
    if (!routerRecord) {
      throw new Error('Router not found');
    }

    if (!routerRecord.isActive) {
      throw new RouterInactiveError();
    }

    const script = this.provisioningScriptGenerator(
      routerRecord,
      this.buildProvisioningScriptOptions(options)
    );
    return appendProvisioningSelfCleanup(script);
  }
}

export const defaultRouterService = new RouterService(
  defaultPrisma,
  wireguardService,
  defaultMikrotikFactory,
  generateProvisioningScript
);
export default defaultRouterService;

