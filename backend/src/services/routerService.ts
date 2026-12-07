import crypto from 'crypto';
import { PrismaClient, Router } from '@prisma/client';
import wireguardService from './wireguardService';
import { PeerHandshakeStatus, WireguardClient } from './wireguardClient';
import { generateWireguardKeyPair, allocateWireguardTunnelIp } from './wireguardUtils';
import {
  HotspotClientFactory,
  RouterInterfaceInfo,
  UserSession,
  defaultHotspotClientFactory,
  toHotspotCredentials,
} from './hotspotClient';
import {
  appendProvisioningSelfCleanup,
  buildProvisioningOneLiner,
  generateProvisioningScript,
  ProvisioningConfigError,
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

export type TestConnectionStatus =
  | 'online'
  | 'unconfigured'
  | 'tunnel_offline'
  | 'auth_failed'
  | 'unreachable';

export type RouterProvisioningStatus =
  | 'online'
  | 'unconfigured'
  | 'pending'
  | 'offline'
  | 'inactive';

export type RouterWithStatus = Router & {
  tunnelConnected: boolean;
  lastHandshakeAt: string | null;
  provisioningStatus: RouterProvisioningStatus;
  portalUrl?: string;
};

export interface ReadinessCheckItem {
  passed: boolean;
  detail: string;
}

export interface ReadinessApiCheckItem extends ReadinessCheckItem {
  boardModel: string | null;
  routerOsVersion: string | null;
}

export interface RouterReadinessChecks {
  tunnel: ReadinessCheckItem;
  api: ReadinessApiCheckItem;
  hotspot: ReadinessCheckItem;
  redirect: ReadinessCheckItem;
  loginPage: ReadinessCheckItem;
}

export interface RouterReadinessResult {
  success: boolean;
  ready: boolean;
  status: TestConnectionStatus;
  boardModel: string | null;
  routerOsVersion: string | null;
  checks: RouterReadinessChecks;
  portalUrl?: string;
  message?: string;
  error?: string;
}

export type TestConnectionResult = RouterReadinessResult;

export interface RouterStatusResult {
  activeUsers: number;
  users: UserSession[];
}

export type ProvisioningScriptGenerator = (
  router: ProvisioningRouterInfo,
  options?: ProvisioningScriptOptions
) => string;

export interface CreateRouterInput {
  operatorId: string;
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
}

export class RouterNotFoundError extends Error {
  constructor(message = 'Router not found') {
    super(message);
    this.name = 'RouterNotFoundError';
  }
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

export class RouterLimitReachedError extends Error {
  constructor(message = 'Router limit reached') {
    super(message);
    this.name = 'RouterLimitReachedError';
  }
}

export class HotspotValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HotspotValidationError';
  }
}

export interface ConfigureRouterHotspotInput {
  ports: string[];
  antiShare?: boolean;
}

export function resolveProvisioningConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): ProvisioningConfig {
  return {
    jwtSecret: env.JWT_SECRET,
    portalDomain: env.PORTAL_DOMAIN,
    apiDomain: env.API_DOMAIN,
    serverEndpoint: env.WIREGUARD_SERVER_ENDPOINT,
    serverPublicKey: env.WIREGUARD_SERVER_PUBLIC_KEY,
    tunnelSubnet: env.WIREGUARD_SUBNET,
  };
}

export function resolvePortalDomain(portalDomain?: string): string {
  const trimmed = portalDomain?.trim();
  return trimmed ? trimmed : 'wifi.majal.example.com';
}

export function buildRouterPortalUrl(routerId: string, portalDomain?: string): string | undefined {
  const trimmed = portalDomain?.trim();
  if (!trimmed) {
    return undefined;
  }
  const withoutTrailingSlash = trimmed.replace(/\/+$/, '');
  const baseUrl = /^https?:\/\//i.test(withoutTrailingSlash)
    ? withoutTrailingSlash
    : `https://${withoutTrailingSlash}`;
  return `${baseUrl}/?routerId=${encodeURIComponent(routerId)}`;
}

function buildFailedReadinessChecks(
  tunnelCheck: ReadinessCheckItem,
  apiDetail: string,
  skippedDetail: string
): RouterReadinessChecks {
  return {
    tunnel: tunnelCheck,
    api: {
      passed: false,
      detail: apiDetail,
      boardModel: null,
      routerOsVersion: null,
    },
    hotspot: { passed: false, detail: skippedDetail },
    redirect: { passed: false, detail: skippedDetail },
    loginPage: { passed: false, detail: skippedDetail },
  };
}

export class RouterService {
  private prisma: PrismaClient;
  private wireguard: WireguardClient;
  private hotspotClientFactory: HotspotClientFactory;
  private provisioningScriptGenerator: ProvisioningScriptGenerator;
  private provisioningConfig: ProvisioningConfig;

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    wireguardClient: WireguardClient = wireguardService,
    hotspotClientFactory: HotspotClientFactory = defaultHotspotClientFactory,
    provisioningScriptGenerator: ProvisioningScriptGenerator = generateProvisioningScript,
    provisioningConfig: ProvisioningConfig = {}
  ) {
    this.prisma = prismaClient;
    this.wireguard = wireguardClient;
    this.hotspotClientFactory = hotspotClientFactory;
    this.provisioningScriptGenerator = provisioningScriptGenerator;
    this.provisioningConfig = provisioningConfig;
  }

  async listRouters(operatorId?: string): Promise<RouterWithStatus[]> {
    const routers = await this.prisma.router.findMany({
      ...(operatorId ? { where: { operatorId } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    let handshakes = new Map<string, PeerHandshakeStatus>();
    try {
      handshakes = await this.wireguard.getAllPeerHandshakes();
    } catch {
    }

    return routers.map((router) => {
      const portalUrl = buildRouterPortalUrl(router.id, this.provisioningConfig.portalDomain);
      const portalPatch = portalUrl ? { portalUrl } : {};
      if (!router.isActive) {
        return {
          ...router,
          ...portalPatch,
          tunnelConnected: false,
          lastHandshakeAt: null,
          provisioningStatus: 'inactive' as const,
        };
      }

      const configuredStatus: RouterProvisioningStatus = router.configuredAt
        ? 'online'
        : 'unconfigured';

      if (!router.wgPublicKey) {
        return {
          ...router,
          ...portalPatch,
          tunnelConnected: false,
          lastHandshakeAt: null,
          provisioningStatus: configuredStatus,
        };
      }

      const status = handshakes.get(router.wgPublicKey);
      if (status?.isConnected) {
        return {
          ...router,
          ...portalPatch,
          tunnelConnected: true,
          lastHandshakeAt: status.lastHandshakeTime ? status.lastHandshakeTime.toISOString() : null,
          provisioningStatus: configuredStatus,
        };
      }

      if (status?.lastHandshakeTime) {
        return {
          ...router,
          ...portalPatch,
          tunnelConnected: false,
          lastHandshakeAt: status.lastHandshakeTime.toISOString(),
          provisioningStatus: 'offline' as const,
        };
      }

      return {
        ...router,
        ...portalPatch,
        tunnelConnected: false,
        lastHandshakeAt: null,
        provisioningStatus: 'pending' as const,
      };
    });
  }

  async getRouterById(id: string, operatorId?: string): Promise<Router | null> {
    const routerRecord = await this.prisma.router.findUnique({
      where: { id },
    });
    if (!routerRecord || (operatorId && routerRecord.operatorId !== operatorId)) {
      return null;
    }
    return routerRecord;
  }

  async createRouter(data: CreateRouterInput): Promise<Router> {
    const operator =
      this.prisma.operator && typeof this.prisma.operator.findUnique === 'function'
        ? await this.prisma.operator.findUnique({
            where: { id: data.operatorId },
            select: { id: true, maxRouters: true },
          })
        : null;
    if (operator) {
      const existingCount = await this.prisma.router.count({
        where: { operatorId: data.operatorId },
      });
      if (existingCount >= operator.maxRouters) {
        throw new RouterLimitReachedError(
          `Router limit reached (${operator.maxRouters} routers max). Contact support or upgrade to add more routers.`
        );
      }
    }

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
        operatorId: data.operatorId,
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

  async updateRouter(id: string, data: UpdateRouterInput, operatorId?: string): Promise<Router> {
    await this.requireRouter(id, operatorId);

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

  async deleteRouter(id: string, operatorId?: string): Promise<DeleteRouterResult> {
    const existingRouter = await this.prisma.router.findUnique({ where: { id } });
    if (!existingRouter || (operatorId && existingRouter.operatorId !== operatorId)) {
      throw new RouterNotFoundError(`Router not found: ${id}`);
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

  async checkReadiness(id: string, operatorId?: string): Promise<RouterReadinessResult> {
    const routerRecord = await this.requireRouter(id, operatorId);
    const portalUrl = buildRouterPortalUrl(routerRecord.id, this.provisioningConfig.portalDomain);
    const portalPatch = portalUrl ? { portalUrl } : {};

    let tunnelCheck: ReadinessCheckItem = {
      passed: true,
      detail: 'Direct management connection (no WireGuard key configured)',
    };

    if (routerRecord.wgPublicKey) {
      let isConnected: boolean;
      let lastHandshakeTime: Date | null = null;
      try {
        const handshake = await this.wireguard.getPeerHandshake(routerRecord.wgPublicKey);
        isConnected = handshake.isConnected;
        lastHandshakeTime = handshake.lastHandshakeTime;
      } catch {
        isConnected = false;
      }
      if (!isConnected) {
        const errorMessage = 'WireGuard tunnel offline (no recent handshake from router)';
        return {
          success: false,
          ready: false,
          status: 'tunnel_offline',
          boardModel: null,
          routerOsVersion: null,
          ...portalPatch,
          error: errorMessage,
          checks: buildFailedReadinessChecks(
            { passed: false, detail: errorMessage },
            'Skipped: WireGuard tunnel offline',
            'Skipped: WireGuard tunnel offline'
          ),
        };
      }
      tunnelCheck = {
        passed: true,
        detail: lastHandshakeTime
          ? `WireGuard tunnel active (last handshake ${lastHandshakeTime.toISOString()})`
          : 'WireGuard tunnel active',
      };
    }

    const hotspot = this.hotspotClientFactory(toHotspotCredentials(routerRecord));
    const portalDomain = resolvePortalDomain(this.provisioningConfig.portalDomain);
    const expectedPorts =
      Array.isArray(routerRecord.hotspotPorts) && routerRecord.hotspotPorts.length > 0
        ? routerRecord.hotspotPorts
        : undefined;

    try {
      const inspection = await hotspot.inspectReadiness({
        routerId: routerRecord.id,
        portalDomain,
        apiDomain: this.provisioningConfig.apiDomain,
        expectedPorts,
      });

      const apiDetail =
        inspection.boardModel && inspection.routerOsVersion
          ? `Connected to ${inspection.boardModel} (RouterOS ${inspection.routerOsVersion})`
          : inspection.boardModel
            ? `Connected to ${inspection.boardModel}`
            : 'RouterOS API login succeeded';

      const checks: RouterReadinessChecks = {
        tunnel: tunnelCheck,
        api: {
          passed: true,
          detail: apiDetail,
          boardModel: inspection.boardModel,
          routerOsVersion: inspection.routerOsVersion,
        },
        hotspot: inspection.hotspot,
        redirect: inspection.redirect,
        loginPage: inspection.loginPage,
      };

      const allPassed =
        checks.tunnel.passed &&
        checks.api.passed &&
        checks.hotspot.passed &&
        checks.redirect.passed &&
        checks.loginPage.passed;

      const failedDetails = [checks.hotspot, checks.redirect, checks.loginPage]
        .filter((check) => !check.passed)
        .map((check) => check.detail);

      return {
        success: allPassed,
        ready: allPassed,
        status: allPassed ? 'online' : 'unconfigured',
        boardModel: inspection.boardModel,
        routerOsVersion: inspection.routerOsVersion,
        ...portalPatch,
        checks,
        ...(allPassed
          ? { message: 'All 5 router readiness checks passed' }
          : { error: failedDetails.join('; ') || 'Router readiness checks failed' }),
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

      const errorMessage =
        message || (isAuthError ? 'Authentication failed' : 'Router unreachable');

      return {
        success: false,
        ready: false,
        status: isAuthError ? 'auth_failed' : 'unreachable',
        boardModel: null,
        routerOsVersion: null,
        ...portalPatch,
        error: errorMessage,
        checks: buildFailedReadinessChecks(
          tunnelCheck,
          errorMessage,
          'Skipped: RouterOS API unavailable'
        ),
      };
    }
  }

  async testConnection(id: string, operatorId?: string): Promise<TestConnectionResult> {
    const readiness = await this.checkReadiness(id, operatorId);
    if (readiness.checks.tunnel.passed && readiness.checks.api.passed) {
      return {
        ...readiness,
        success: true,
        status: 'online',
        message: 'Router connected successfully',
        error: undefined,
      };
    }
    return readiness;
  }

  async getActiveUsers(id: string, operatorId?: string): Promise<UserSession[]> {
    const routerRecord = await this.requireRouter(id, operatorId);
    const hotspot = this.hotspotClientFactory(toHotspotCredentials(routerRecord));

    return await hotspot.getActiveUsers();
  }

  async getRouterStatus(id: string, operatorId?: string): Promise<RouterStatusResult> {
    const users = await this.getActiveUsers(id, operatorId);
    return {
      activeUsers: users.length,
      users,
    };
  }

  async getRouterInterfaces(id: string, operatorId?: string): Promise<RouterInterfaceInfo[]> {
    const routerRecord = await this.requireRouter(id, operatorId);
    const hotspot = this.hotspotClientFactory(toHotspotCredentials(routerRecord));
    return await hotspot.listInterfaces();
  }

  async configureHotspot(
    id: string,
    input: ConfigureRouterHotspotInput,
    operatorId?: string
  ): Promise<Router & { portalUrl?: string }> {
    const routerRecord = await this.requireRouter(id, operatorId);
    const rawPorts = Array.isArray(input.ports) ? input.ports : [];
    const normalizedPorts = Array.from(
      new Set(
        rawPorts
          .filter((port): port is string => typeof port === 'string')
          .map((port) => port.trim())
          .filter(Boolean)
      )
    );

    if (normalizedPorts.length === 0) {
      throw new HotspotValidationError('At least one Hotspot port must be selected');
    }

    const hotspot = this.hotspotClientFactory(toHotspotCredentials(routerRecord));
    const liveInterfaces = await hotspot.listInterfaces();
    const interfaceByName = new Map(liveInterfaces.map((iface) => [iface.name, iface]));

    const unknownPorts: string[] = [];
    const wanPorts: string[] = [];
    for (const port of normalizedPorts) {
      const iface = interfaceByName.get(port);
      if (!iface) {
        unknownPorts.push(port);
      } else if (iface.isWan) {
        wanPorts.push(port);
      }
    }

    if (wanPorts.length > 0) {
      throw new HotspotValidationError(
        `Cannot configure WAN port(s) as Hotspot interfaces: ${wanPorts.join(', ')}`
      );
    }

    if (unknownPorts.length > 0) {
      throw new HotspotValidationError(
        `Unknown router interface(s): ${unknownPorts.join(', ')}`
      );
    }

    const antiShare = Boolean(input.antiShare);
    const portalDomain = resolvePortalDomain(this.provisioningConfig.portalDomain);

    await hotspot.configureHotspot({
      routerId: routerRecord.id,
      ports: normalizedPorts,
      antiShare,
      portalDomain,
      apiDomain: this.provisioningConfig.apiDomain,
    });

    const updated = await this.prisma.router.update({
      where: { id },
      data: {
        hotspotPorts: normalizedPorts,
        antiShare,
        configuredAt: new Date(),
      },
    });
    const portalUrl = buildRouterPortalUrl(updated.id, this.provisioningConfig.portalDomain);
    return portalUrl ? { ...updated, portalUrl } : updated;
  }

  private async requireRouter(id: string, operatorId?: string): Promise<Router> {
    const routerRecord = await this.prisma.router.findUnique({ where: { id } });
    if (!routerRecord || (operatorId && routerRecord.operatorId !== operatorId)) {
      throw new RouterNotFoundError();
    }
    return routerRecord;
  }

  private buildProvisioningScriptOptions(): ProvisioningScriptOptions {
    const config = this.provisioningConfig;
    return {
      serverEndpoint: config.serverEndpoint || this.wireguard.getServerEndpoint() || undefined,
      serverPublicKey: config.serverPublicKey || this.wireguard.getServerPublicKey() || undefined,
      serverIp: config.serverIp || this.wireguard.getServerIp() || undefined,
      tunnelSubnet: config.tunnelSubnet || this.wireguard.getSubnet() || undefined,
      portalDomain: config.portalDomain,
      apiDomain: config.apiDomain,
    };
  }

  private renderScriptFor(record: ProvisioningRouterInfo): string {
    return this.provisioningScriptGenerator(record, this.buildProvisioningScriptOptions());
  }

  async getProvisioningBundle(
    id: string,
    fallbackBaseUrl = '',
    operatorId?: string
  ): Promise<ProvisioningBundle> {
    const routerRecord = await this.requireRouter(id, operatorId);
    const script = this.renderScriptFor(routerRecord);
    const token = signProvisioningToken(routerRecord.id, this.provisioningConfig.jwtSecret);
    const baseUrl = resolveProvisionBaseUrl(fallbackBaseUrl, this.provisioningConfig.apiDomain ?? '');
    const oneLiner = buildProvisioningOneLiner(baseUrl, token);

    return {
      script,
      oneLiner,
    };
  }

  async redeemProvisioningToken(token: string): Promise<string> {
    let routerId: string;
    try {
      const payload = verifyProvisioningToken(token, this.provisioningConfig.jwtSecret);
      routerId = payload.routerId;
    } catch (err: any) {
      if (err instanceof ProvisioningConfigError) {
        throw err;
      }
      throw new ProvisioningTokenError();
    }

    const routerRecord = await this.requireRouter(routerId);
    if (!routerRecord.isActive) {
      throw new RouterInactiveError();
    }

    return appendProvisioningSelfCleanup(this.renderScriptFor(routerRecord));
  }
}

export const defaultRouterService = new RouterService(
  defaultPrisma,
  wireguardService,
  defaultHotspotClientFactory,
  generateProvisioningScript,
  resolveProvisioningConfigFromEnv()
);
export default defaultRouterService;

