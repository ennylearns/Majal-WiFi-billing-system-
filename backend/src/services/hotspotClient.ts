import { Channel, RouterOSAPI } from "node-routeros";

const ROUTEROS_EMPTY_REPLY_PATCHED = Symbol("routerOsEmptyReplyPatched");

interface PatchableChannelPrototype {
  processPacket: (packet: string[]) => void;
  [ROUTEROS_EMPTY_REPLY_PATCHED]?: boolean;
}

export function patchRouterOsEmptyReplySupport(
  channelPrototype: PatchableChannelPrototype = Channel.prototype as unknown as PatchableChannelPrototype
): void {
  if (channelPrototype[ROUTEROS_EMPTY_REPLY_PATCHED]) {
    return;
  }

  const originalProcessPacket = channelPrototype.processPacket;
  channelPrototype.processPacket = function processPacketWithEmptyReply(
    this: unknown,
    packet: string[]
  ): void {
    if (Array.isArray(packet) && packet[0] === "!empty") {
      return;
    }
    originalProcessPacket.call(this, packet);
  };
  channelPrototype[ROUTEROS_EMPTY_REPLY_PATCHED] = true;
}

patchRouterOsEmptyReplySupport();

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

export function toHotspotCredentials(
  router: HotspotRouterRecord
): HotspotCredentials {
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

export interface RouterInterfaceInfo {
  name: string;
  type: string;
  running: boolean;
  isWan: boolean;
  currentBridge: string | null;
}

export interface ConfigureHotspotInput {
  routerId: string;
  ports: string[];
  antiShare: boolean;
  portalDomain: string;
  apiDomain?: string;
}

export interface ConfigureHotspotResult {
  bridgeName: string;
  subnet: string;
  ports: string[];
  antiShare: boolean;
}

export interface InspectReadinessExpected {
  routerId: string;
  portalDomain: string;
  apiDomain?: string;
  expectedPorts?: string[];
}

export interface HotspotReadinessCheckResult {
  passed: boolean;
  detail: string;
}

export interface HotspotReadinessInspection {
  boardModel: string | null;
  routerOsVersion: string | null;
  hotspot: HotspotReadinessCheckResult;
  redirect: HotspotReadinessCheckResult;
  loginPage: HotspotReadinessCheckResult;
}

export interface ProvisionHotspotSessionInput {
  profileName: string;
  rateLimit: string;
  sessionTimeout: string;
  username: string;
  password: string;
  ipAddress?: string | null;
  macAddress?: string | null;
}

export interface UpgradeHotspotSessionInput {
  profileName: string;
  rateLimit: string;
  sessionTimeout: string;
  username: string;
  password: string;
  previousUsername?: string | null;
  ipAddress?: string | null;
  macAddress?: string | null;
}

export interface HotspotProfileConfig {
  profileName: string;
  rateLimit: string;
  sessionTimeout: string;
}

export interface TransferHotspotSessionInput {
  previousUsername: string;
  username: string;
  password: string;
  profile?: HotspotProfileConfig | null;
  ipAddress?: string | null;
  macAddress?: string | null;
}

export interface ReconnectHotspotSessionInput {
  username: string;
  password: string;
  ipAddress: string;
  macAddress?: string | null;
  disconnectBeforeLogin?: boolean;
}

export interface HotspotClient {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  listInterfaces(): Promise<RouterInterfaceInfo[]>;
  configureHotspot(
    config: ConfigureHotspotInput
  ): Promise<ConfigureHotspotResult>;
  inspectReadiness(
    expected: InspectReadinessExpected
  ): Promise<HotspotReadinessInspection>;
  createHotspotUser(
    username: string,
    password: string,
    profile?: string
  ): Promise<void>;
  removeHotspotUser(username: string): Promise<void>;
  loginHotspotUser(
    username: string,
    password: string,
    ipAddress: string,
    macAddress?: string
  ): Promise<void>;
  disconnectHotspotUser(username: string): Promise<void>;
  provisionHotspotSession(input: ProvisionHotspotSessionInput): Promise<void>;
  upgradeHotspotSession(input: UpgradeHotspotSessionInput): Promise<void>;
  transferHotspotSession(input: TransferHotspotSessionInput): Promise<void>;
  reconnectHotspotSession(input: ReconnectHotspotSessionInput): Promise<void>;
  revokeHotspotSession(username: string): Promise<void>;
  getActiveUsers(): Promise<UserSession[]>;
  createUserProfile(
    profileName: string,
    rateLimit: string,
    sessionTimeout: string
  ): Promise<void>;
  updateUserProfile(username: string, profile: string): Promise<void>;
  updateActiveUserRateLimit(username: string, rateLimit: string): Promise<void>;
  formatSessionTimeout(hours: number): string;
}

export type HotspotClientFactory = (
  credentials: HotspotCredentials
) => HotspotClient;

export interface RouterOSTransport {
  connect(): Promise<unknown>;
  close(): Promise<unknown>;
  write(command: string, ...params: string[][]): Promise<any[]>;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
}

export function formatSessionTimeout(hours: number): string {
  return `${hours * 3600}s`;
}

export const HOTSPOT_BRIDGE_NAME = "bridge-majal-hotspot";
export const HOTSPOT_SUBNET = "10.5.50.0/24";
const HOTSPOT_GATEWAY_CIDR = "10.5.50.1/24";
const HOTSPOT_GATEWAY_IP = "10.5.50.1";
const HOTSPOT_NETWORK = "10.5.50.0";
const HOTSPOT_POOL_NAME = "majal-hotspot-pool";
const HOTSPOT_POOL_RANGES = "10.5.50.2-10.5.50.254";
const HOTSPOT_DHCP_NAME = "majal-hotspot-dhcp";
export const HOTSPOT_SERVER_NAME = "majal-hotspot";
const HOTSPOT_LOGIN_BY = "http-chap,http-pap,mac";
const HOTSPOT_NAT_COMMENT = "majal-hotspot-nat";
export const ANTI_SHARE_MANGLE_COMMENT = "majal-anti-share-ttl";

function isRouterOsTrue(value: unknown): boolean {
  return value === true || value === "true" || value === "yes";
}

function hasMacLoginBy(loginBy: unknown): boolean {
  if (typeof loginBy !== "string") {
    return false;
  }
  return loginBy
    .split(",")
    .map((method) => method.trim().toLowerCase())
    .includes("mac");
}

function isPhysicalInterfaceType(type: unknown): boolean {
  if (typeof type !== "string") {
    return false;
  }
  const normalized = type.trim().toLowerCase();
  return (
    normalized === "ether" ||
    normalized === "wlan" ||
    normalized === "wifi" ||
    normalized === "wireless" ||
    normalized.startsWith("wifi-")
  );
}

function extractRouteInterfaceTargets(value: unknown): string[] {
  if (typeof value !== "string") {
    return [];
  }
  const targets: string[] = [];
  for (const part of value.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.includes("%")) {
      const iface = trimmed.split("%")[1]?.trim();
      if (iface) {
        targets.push(iface);
      }
      continue;
    }
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) {
      targets.push(trimmed);
    }
  }
  return targets;
}

export function evaluateHotspotCheck(
  bridges: any[],
  bridgePorts: any[],
  hotspotServers: any[],
  expectedPorts?: string[]
): HotspotReadinessCheckResult {
  const bridgeExists = bridges.some((b: any) => b.name === HOTSPOT_BRIDGE_NAME);
  if (!bridgeExists) {
    return {
      passed: false,
      detail: `Bridge ${HOTSPOT_BRIDGE_NAME} not found`,
    };
  }

  const server = hotspotServers.find(
    (s: any) => s.name === HOTSPOT_SERVER_NAME
  );
  if (!server) {
    return {
      passed: false,
      detail: `Hotspot server ${HOTSPOT_SERVER_NAME} not found`,
    };
  }
  if (isRouterOsTrue(server.disabled)) {
    return {
      passed: false,
      detail: `Hotspot server ${HOTSPOT_SERVER_NAME} is disabled`,
    };
  }
  if (server.interface !== HOTSPOT_BRIDGE_NAME) {
    return {
      passed: false,
      detail: `Hotspot server ${HOTSPOT_SERVER_NAME} is bound to ${server.interface || "none"} instead of ${HOTSPOT_BRIDGE_NAME}`,
    };
  }

  const attachedPorts = bridgePorts
    .filter(
      (p: any) =>
        p.bridge === HOTSPOT_BRIDGE_NAME && typeof p.interface === "string"
    )
    .map((p: any) => p.interface as string);

  if (attachedPorts.length === 0) {
    return {
      passed: false,
      detail: `No ports attached to ${HOTSPOT_BRIDGE_NAME}`,
    };
  }

  if (expectedPorts && expectedPorts.length > 0) {
    const attachedSet = new Set(attachedPorts);
    const missingPorts = expectedPorts.filter((port) => !attachedSet.has(port));
    if (missingPorts.length > 0) {
      return {
        passed: false,
        detail: `Bridge ${HOTSPOT_BRIDGE_NAME} missing expected port(s): ${missingPorts.join(", ")}`,
      };
    }
  }

  return {
    passed: true,
    detail: `${HOTSPOT_SERVER_NAME} active on ${HOTSPOT_BRIDGE_NAME} (${attachedPorts.join(", ")})`,
  };
}

export function evaluateRedirectCheck(
  hotspotProfiles: any[],
  walledGardenEntries: any[],
  portalDomain: string,
  apiDomain?: string,
  walledGardenIpEntries?: any[]
): { result: HotspotReadinessCheckResult; htmlDirectory: string | null } {
  const profile = hotspotProfiles.find(
    (p: any) => p.name === HOTSPOT_SERVER_NAME
  );
  const htmlDirectory =
    typeof profile?.["html-directory"] === "string" &&
    profile["html-directory"].trim() !== ""
      ? profile["html-directory"].trim()
      : null;

  const requiredHosts = buildWalledGardenHosts(portalDomain, apiDomain);
  const allowedHosts = new Set(
    walledGardenEntries
      .filter(
        (entry: any) =>
          entry.action === "allow" && !isRouterOsTrue(entry.disabled)
      )
      .map((entry: any) => entry["dst-host"])
      .filter((host: unknown): host is string => typeof host === "string")
  );
  const missingHosts = requiredHosts.filter((host) => !allowedHosts.has(host));

  const requiredIpHosts = buildWalledGardenIpHosts(portalDomain, apiDomain);
  const missingIpHosts = walledGardenIpEntries
    ? (() => {
        const acceptedIpHosts = new Set(
          walledGardenIpEntries
            .filter(
              (entry: any) =>
                entry.action === "accept" &&
                !isRouterOsTrue(entry.disabled) &&
                !isRouterOsTrue(entry.invalid)
            )
            .map((entry: any) => entry["dst-host"])
            .filter(
              (entryHost: unknown): entryHost is string =>
                typeof entryHost === "string"
            )
        );
        return requiredIpHosts.filter((host) => !acceptedIpHosts.has(host));
      })()
    : [];

  const issues: string[] = [];
  if (!profile) {
    issues.push(`Hotspot profile ${HOTSPOT_SERVER_NAME} not found`);
  } else {
    if (!htmlDirectory) {
      issues.push(
        `Hotspot profile ${HOTSPOT_SERVER_NAME} missing html-directory`
      );
    }
    if (!hasMacLoginBy(profile["login-by"])) {
      issues.push(
        `Hotspot profile ${HOTSPOT_SERVER_NAME} missing mac in login-by`
      );
    }
  }
  if (missingHosts.length > 0) {
    issues.push(`Walled garden missing: ${missingHosts.join(", ")}`);
  }
  if (missingIpHosts.length > 0) {
    issues.push(`HTTPS IP walled garden missing: ${missingIpHosts.join(", ")}`);
  }

  if (issues.length > 0) {
    return {
      result: {
        passed: false,
        detail: issues.join("; "),
      },
      htmlDirectory,
    };
  }

  return {
    result: {
      passed: true,
      detail: `Walled garden allows ${requiredHosts.join(", ")}; html-directory=${htmlDirectory}`,
    },
    htmlDirectory,
  };
}

export function evaluateLoginPageCheck(
  files: any[],
  htmlDirectory: string | null,
  portalDomain: string,
  routerId: string
): HotspotReadinessCheckResult {
  const portalHost = normalizeDomainHost(portalDomain);
  const candidatePaths = htmlDirectory
    ? [`${htmlDirectory}/login.html`]
    : ["flash/hotspot/login.html", "hotspot/login.html"];

  const loginFile = files.find(
    (f: any) => typeof f.name === "string" && candidatePaths.includes(f.name)
  );

  if (!loginFile) {
    return {
      passed: false,
      detail: `${candidatePaths[0]} not found on router`,
    };
  }

  const contents =
    typeof loginFile.contents === "string" ? loginFile.contents : "";
  if (!contents.includes(portalHost) || !contents.includes(routerId)) {
    return {
      passed: false,
      detail: `${loginFile.name} does not match ${portalHost} and routerId ${routerId}`,
    };
  }

  return {
    passed: true,
    detail: `${loginFile.name} redirects to ${portalHost} for router ${routerId}`,
  };
}

function normalizeDomainHost(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
}

export function buildHotspotLoginHtml(
  portalDomain: string,
  routerId: string
): string {
  const host = normalizeDomainHost(portalDomain);
  const targetUrl = `https://${host}/?routerId=${routerId}&router=$(identity)&mac=$(mac)&ip=$(ip)`;
  return `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=${targetUrl}"><script>window.location.href='${targetUrl}';</script></head><body>Redirecting to portal...</body></html>`;
}

export function buildWalledGardenHosts(
  portalDomain: string,
  apiDomain?: string
): string[] {
  const portalHost = normalizeDomainHost(portalDomain);
  const apiHost = apiDomain ? normalizeDomainHost(apiDomain) : "";
  const hosts = [portalHost];
  if (apiHost && apiHost !== portalHost) {
    hosts.push(apiHost);
  }
  hosts.push("*.paystack.com", "*.paystack.co", "*.bachs.io");
  return hosts;
}

export function buildWalledGardenIpHosts(
  portalDomain: string,
  apiDomain?: string
): string[] {
  const portalHost = normalizeDomainHost(portalDomain);
  const apiHost = apiDomain ? normalizeDomainHost(apiDomain) : "";
  const hosts = [portalHost];
  if (apiHost && apiHost !== portalHost) {
    hosts.push(apiHost);
  }
  hosts.push(
    "checkout.paystack.com",
    "js.paystack.co",
    "standard.paystack.co",
    "api.paystack.co",
    "checkout.bachs.io",
    "api.bachs.io",
    "sandbox-checkout.bachs.io",
    "bachs.io"
  );
  return hosts;
}

export class MikrotikHotspot implements HotspotClient {
  public readonly api: RouterOSTransport;
  public readonly host: string;
  public readonly username: string;
  public readonly password: string;
  public readonly port: number;

  constructor(credentials: HotspotCredentials, api?: RouterOSTransport) {
    if (
      !credentials ||
      !credentials.host?.trim() ||
      !credentials.username?.trim()
    ) {
      throw new Error(
        "MikrotikHotspot requires explicit credentials (host and username are required)"
      );
    }

    this.host = credentials.host.trim();
    this.username = credentials.username.trim();
    this.password = credentials.password ?? "";
    this.port =
      typeof credentials.port === "string"
        ? parseInt(credentials.port, 10)
        : (credentials.port ?? 8728);

    this.api =
      api ||
      new RouterOSAPI({
        host: this.host,
        user: this.username,
        password: this.password,
        port: this.port,
      });
  }

  async connect(): Promise<void> {
    try {
      await this.api.connect();
      console.log("✅ Connected to MikroTik router");
    } catch (error) {
      console.error("❌ Failed to connect to MikroTik router:", error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.api.close();
    } catch (error) {
      console.error("Error disconnecting from router:", error);
    }
  }

  async listInterfaces(): Promise<RouterInterfaceInfo[]> {
    try {
      await this.connect();

      const [
        interfaces,
        bridgePorts,
        routes,
        dhcpClients,
        pppoeClients,
        vlans,
      ] = await Promise.all([
        this.api.write("/interface/print"),
        this.api.write("/interface/bridge/port/print"),
        this.api.write("/ip/route/print", ["?dst-address=0.0.0.0/0"]),
        this.api.write("/ip/dhcp-client/print"),
        this.api.write("/interface/pppoe-client/print"),
        this.api.write("/interface/vlan/print"),
      ]);

      const bridgeByInterface = new Map<string, string>();
      for (const port of bridgePorts) {
        if (
          typeof port.interface === "string" &&
          typeof port.bridge === "string"
        ) {
          bridgeByInterface.set(port.interface, port.bridge);
        }
      }

      const defaultRoutes = routes.filter(
        (route: any) =>
          route["dst-address"] === "0.0.0.0/0" &&
          !isRouterOsTrue(route.disabled)
      );
      const activeDefaultRoutes = defaultRoutes.filter((route: any) =>
        isRouterOsTrue(route.active)
      );
      const effectiveDefaultRoutes =
        activeDefaultRoutes.length > 0
          ? activeDefaultRoutes
          : defaultRoutes.filter(
              (route: any) => route.active !== false && route.active !== "false"
            );

      const wanTargets = new Set<string>();
      for (const route of effectiveDefaultRoutes) {
        const candidates = [
          ...extractRouteInterfaceTargets(route["immediate-gw"]),
          ...extractRouteInterfaceTargets(route.interface),
          ...extractRouteInterfaceTargets(route.gateway),
        ];
        for (const candidate of candidates) {
          wanTargets.add(candidate);
        }
      }

      for (const client of dhcpClients) {
        if (isRouterOsTrue(client.disabled)) {
          continue;
        }
        if (
          typeof client.interface === "string" &&
          client.interface.trim() !== ""
        ) {
          wanTargets.add(client.interface.trim());
        }
      }

      const parentByLogicalInterface = new Map<string, string>();
      for (const logical of [...pppoeClients, ...vlans]) {
        if (isRouterOsTrue(logical.disabled)) {
          continue;
        }
        if (
          typeof logical.name === "string" &&
          typeof logical.interface === "string"
        ) {
          const child = logical.name.trim();
          const parent = logical.interface.trim();
          if (child && parent) {
            parentByLogicalInterface.set(child, parent);
          }
        }
      }

      const pendingResolution = Array.from(wanTargets);
      while (pendingResolution.length > 0) {
        const current = pendingResolution.pop()!;
        const parent = parentByLogicalInterface.get(current);
        if (parent && !wanTargets.has(parent)) {
          wanTargets.add(parent);
          pendingResolution.push(parent);
        }
      }

      return interfaces
        .filter(
          (iface: any) =>
            typeof iface.name === "string" &&
            isPhysicalInterfaceType(iface.type)
        )
        .map((iface: any) => {
          const name = iface.name as string;
          const currentBridge = bridgeByInterface.get(name) ?? null;
          const isWan =
            wanTargets.has(name) ||
            (currentBridge !== null && wanTargets.has(currentBridge));
          return {
            name,
            type: String(iface.type),
            running: isRouterOsTrue(iface.running),
            isWan,
            currentBridge,
          };
        });
    } finally {
      await this.disconnect();
    }
  }

  async configureHotspot(
    config: ConfigureHotspotInput
  ): Promise<ConfigureHotspotResult> {
    try {
      await this.connect();

      await this.ensureBridgeAndPorts(config.ports);
      await this.ensureHotspotIpAndDhcp();
      await this.ensureHotspotNat();
      const htmlDir = await this.resolveHtmlDirectory();
      await this.ensureHotspotServerAndProfile(htmlDir);
      await this.ensureWalledGarden(config.portalDomain, config.apiDomain);
      await this.ensureLoginHtml(htmlDir, config.portalDomain, config.routerId);
      await this.ensureAntiShare(config.antiShare);

      return {
        bridgeName: HOTSPOT_BRIDGE_NAME,
        subnet: HOTSPOT_SUBNET,
        ports: [...config.ports],
        antiShare: config.antiShare,
      };
    } finally {
      await this.disconnect();
    }
  }

  async inspectReadiness(
    expected: InspectReadinessExpected
  ): Promise<HotspotReadinessInspection> {
    try {
      await this.connect();

      const [
        resources,
        bridges,
        bridgePorts,
        hotspotServers,
        hotspotProfiles,
        walledGardenEntries,
        walledGardenIpEntries,
        files,
      ] = await Promise.all([
        this.api.write("/system/resource/print"),
        this.api.write("/interface/bridge/print"),
        this.api.write("/interface/bridge/port/print"),
        this.api.write("/ip/hotspot/print"),
        this.api.write("/ip/hotspot/profile/print"),
        this.api.write("/ip/hotspot/walled-garden/print"),
        this.api.write("/ip/hotspot/walled-garden/ip/print"),
        this.api.write("/file/print"),
      ]);

      const resource = resources[0] ?? {};
      const boardModel =
        typeof resource["board-name"] === "string" &&
        resource["board-name"].trim() !== ""
          ? resource["board-name"].trim()
          : typeof resource.platform === "string" &&
              resource.platform.trim() !== ""
            ? resource.platform.trim()
            : null;
      const routerOsVersion =
        typeof resource.version === "string" && resource.version.trim() !== ""
          ? resource.version.trim()
          : null;

      const hotspot = evaluateHotspotCheck(
        bridges,
        bridgePorts,
        hotspotServers,
        expected.expectedPorts
      );

      const { result: redirect, htmlDirectory } = evaluateRedirectCheck(
        hotspotProfiles,
        walledGardenEntries,
        expected.portalDomain,
        expected.apiDomain,
        walledGardenIpEntries
      );

      const loginPage = evaluateLoginPageCheck(
        files,
        htmlDirectory,
        expected.portalDomain,
        expected.routerId
      );

      return {
        boardModel,
        routerOsVersion,
        hotspot,
        redirect,
        loginPage,
      };
    } finally {
      await this.disconnect();
    }
  }

  private async ensureBridgeAndPorts(selectedPorts: string[]): Promise<void> {
    const bridges = await this.api.write("/interface/bridge/print");
    const existingBridge = bridges.find(
      (b: any) => b.name === HOTSPOT_BRIDGE_NAME
    );
    if (!existingBridge) {
      await this.api.write("/interface/bridge/add", [
        `=name=${HOTSPOT_BRIDGE_NAME}`,
        `=comment=${HOTSPOT_SERVER_NAME}`,
      ]);
    }

    const bridgePorts = await this.api.write("/interface/bridge/port/print");
    const selectedSet = new Set(selectedPorts);

    for (const port of bridgePorts) {
      if (
        port.bridge === HOTSPOT_BRIDGE_NAME &&
        !selectedSet.has(port.interface)
      ) {
        await this.api.write("/interface/bridge/port/remove", [
          `=.id=${port[".id"]}`,
        ]);
      }
    }

    for (const portName of selectedPorts) {
      const existingPort = bridgePorts.find(
        (p: any) => p.interface === portName
      );
      if (existingPort && existingPort.bridge === HOTSPOT_BRIDGE_NAME) {
        continue;
      }
      if (existingPort) {
        await this.api.write("/interface/bridge/port/remove", [
          `=.id=${existingPort[".id"]}`,
        ]);
      }
      await this.api.write("/interface/bridge/port/add", [
        `=bridge=${HOTSPOT_BRIDGE_NAME}`,
        `=interface=${portName}`,
        `=comment=${HOTSPOT_SERVER_NAME}`,
      ]);
    }
  }

  private async ensureHotspotIpAndDhcp(): Promise<void> {
    const addresses = await this.api.write("/ip/address/print");
    const existingAddr = addresses.find(
      (a: any) => a.interface === HOTSPOT_BRIDGE_NAME
    );
    if (!existingAddr) {
      await this.api.write("/ip/address/add", [
        `=address=${HOTSPOT_GATEWAY_CIDR}`,
        `=interface=${HOTSPOT_BRIDGE_NAME}`,
        `=network=${HOTSPOT_NETWORK}`,
        `=comment=${HOTSPOT_SERVER_NAME}`,
      ]);
    } else if (existingAddr.address !== HOTSPOT_GATEWAY_CIDR) {
      await this.api.write("/ip/address/set", [
        `=.id=${existingAddr[".id"]}`,
        `=address=${HOTSPOT_GATEWAY_CIDR}`,
        `=network=${HOTSPOT_NETWORK}`,
      ]);
    }

    const pools = await this.api.write("/ip/pool/print");
    const existingPool = pools.find((p: any) => p.name === HOTSPOT_POOL_NAME);
    if (!existingPool) {
      await this.api.write("/ip/pool/add", [
        `=name=${HOTSPOT_POOL_NAME}`,
        `=ranges=${HOTSPOT_POOL_RANGES}`,
      ]);
    } else if (existingPool.ranges !== HOTSPOT_POOL_RANGES) {
      await this.api.write("/ip/pool/set", [
        `=.id=${existingPool[".id"]}`,
        `=ranges=${HOTSPOT_POOL_RANGES}`,
      ]);
    }

    const networks = await this.api.write("/ip/dhcp-server/network/print");
    const existingNetwork = networks.find(
      (n: any) => n.address === HOTSPOT_SUBNET
    );
    if (!existingNetwork) {
      await this.api.write("/ip/dhcp-server/network/add", [
        `=address=${HOTSPOT_SUBNET}`,
        `=gateway=${HOTSPOT_GATEWAY_IP}`,
        `=dns-server=${HOTSPOT_GATEWAY_IP},8.8.8.8`,
        `=comment=${HOTSPOT_SERVER_NAME}`,
      ]);
    } else if (existingNetwork.gateway !== HOTSPOT_GATEWAY_IP) {
      await this.api.write("/ip/dhcp-server/network/set", [
        `=.id=${existingNetwork[".id"]}`,
        `=gateway=${HOTSPOT_GATEWAY_IP}`,
        `=dns-server=${HOTSPOT_GATEWAY_IP},8.8.8.8`,
      ]);
    }

    const dhcpServers = await this.api.write("/ip/dhcp-server/print");
    const existingDhcp = dhcpServers.find(
      (d: any) => d.name === HOTSPOT_DHCP_NAME
    );
    if (!existingDhcp) {
      await this.api.write("/ip/dhcp-server/add", [
        `=name=${HOTSPOT_DHCP_NAME}`,
        `=interface=${HOTSPOT_BRIDGE_NAME}`,
        `=address-pool=${HOTSPOT_POOL_NAME}`,
        "=disabled=no",
      ]);
    } else if (
      existingDhcp.interface !== HOTSPOT_BRIDGE_NAME ||
      existingDhcp["address-pool"] !== HOTSPOT_POOL_NAME ||
      isRouterOsTrue(existingDhcp.disabled)
    ) {
      await this.api.write("/ip/dhcp-server/set", [
        `=.id=${existingDhcp[".id"]}`,
        `=interface=${HOTSPOT_BRIDGE_NAME}`,
        `=address-pool=${HOTSPOT_POOL_NAME}`,
        "=disabled=no",
      ]);
    }
  }

  private async ensureHotspotNat(): Promise<void> {
    const natRules = await this.api.write("/ip/firewall/nat/print");
    const matchingNats = natRules.filter(
      (n: any) =>
        n.comment === HOTSPOT_NAT_COMMENT ||
        (n.chain === "srcnat" &&
          n["src-address"] === HOTSPOT_SUBNET &&
          n.action === "masquerade")
    );
    const activeNat = matchingNats.find(
      (n: any) =>
        !isRouterOsTrue(n.disabled) &&
        n.chain === "srcnat" &&
        n["src-address"] === HOTSPOT_SUBNET &&
        n.action === "masquerade"
    );
    if (activeNat) {
      return;
    }
    if (matchingNats.length > 0) {
      await this.api.write("/ip/firewall/nat/set", [
        `=.id=${matchingNats[0][".id"]}`,
        "=chain=srcnat",
        `=src-address=${HOTSPOT_SUBNET}`,
        "=action=masquerade",
        "=disabled=no",
      ]);
      return;
    }
    await this.api.write("/ip/firewall/nat/add", [
      "=chain=srcnat",
      `=src-address=${HOTSPOT_SUBNET}`,
      "=action=masquerade",
      `=comment=${HOTSPOT_NAT_COMMENT}`,
    ]);
  }

  private async resolveHtmlDirectory(): Promise<string> {
    const files = await this.api.write("/file/print");
    const hasFlashHotspot = files.some((f: any) => f.name === "flash/hotspot");
    return hasFlashHotspot ? "flash/hotspot" : "hotspot";
  }

  private async ensureHotspotServerAndProfile(htmlDir: string): Promise<void> {
    const profiles = await this.api.write("/ip/hotspot/profile/print");
    const existingProfile = profiles.find(
      (p: any) => p.name === HOTSPOT_SERVER_NAME
    );
    if (!existingProfile) {
      await this.api.write("/ip/hotspot/profile/add", [
        `=name=${HOTSPOT_SERVER_NAME}`,
        `=hotspot-address=${HOTSPOT_GATEWAY_IP}`,
        `=html-directory=${htmlDir}`,
        `=login-by=${HOTSPOT_LOGIN_BY}`,
      ]);
    } else if (
      existingProfile["hotspot-address"] !== HOTSPOT_GATEWAY_IP ||
      existingProfile["html-directory"] !== htmlDir ||
      !hasMacLoginBy(existingProfile["login-by"])
    ) {
      await this.api.write("/ip/hotspot/profile/set", [
        `=.id=${existingProfile[".id"]}`,
        `=hotspot-address=${HOTSPOT_GATEWAY_IP}`,
        `=html-directory=${htmlDir}`,
        `=login-by=${HOTSPOT_LOGIN_BY}`,
      ]);
    }

    const servers = await this.api.write("/ip/hotspot/print");
    const existingServer = servers.find(
      (s: any) => s.name === HOTSPOT_SERVER_NAME
    );
    if (!existingServer) {
      await this.api.write("/ip/hotspot/add", [
        `=name=${HOTSPOT_SERVER_NAME}`,
        `=interface=${HOTSPOT_BRIDGE_NAME}`,
        `=address-pool=${HOTSPOT_POOL_NAME}`,
        `=profile=${HOTSPOT_SERVER_NAME}`,
        "=disabled=no",
      ]);
    } else if (
      existingServer.interface !== HOTSPOT_BRIDGE_NAME ||
      existingServer["address-pool"] !== HOTSPOT_POOL_NAME ||
      existingServer.profile !== HOTSPOT_SERVER_NAME ||
      isRouterOsTrue(existingServer.disabled)
    ) {
      await this.api.write("/ip/hotspot/set", [
        `=.id=${existingServer[".id"]}`,
        `=interface=${HOTSPOT_BRIDGE_NAME}`,
        `=address-pool=${HOTSPOT_POOL_NAME}`,
        `=profile=${HOTSPOT_SERVER_NAME}`,
        "=disabled=no",
      ]);
    }
  }

  private async ensureWalledGardenList(
    basePath: "/ip/hotspot/walled-garden" | "/ip/hotspot/walled-garden/ip",
    action: "allow" | "accept",
    requiredHosts: string[]
  ): Promise<void> {
    const entries = await this.api.write(`${basePath}/print`);
    for (const host of requiredHosts) {
      const matchingEntries = entries.filter(
        (entry: any) => entry["dst-host"] === host && entry.action === action
      );
      if (
        matchingEntries.some((entry: any) => !isRouterOsTrue(entry.disabled))
      ) {
        continue;
      }
      if (matchingEntries.length > 0) {
        await this.api.write(`${basePath}/set`, [
          `=.id=${matchingEntries[0][".id"]}`,
          "=disabled=no",
        ]);
        continue;
      }
      await this.api.write(`${basePath}/add`, [
        `=dst-host=${host}`,
        `=action=${action}`,
        `=comment=${HOTSPOT_SERVER_NAME}`,
      ]);
    }
  }

  private async ensureWalledGarden(
    portalDomain: string,
    apiDomain?: string
  ): Promise<void> {
    const requiredHosts = buildWalledGardenHosts(portalDomain, apiDomain);
    const requiredIpHosts = buildWalledGardenIpHosts(portalDomain, apiDomain);
    await this.ensureWalledGardenList(
      "/ip/hotspot/walled-garden",
      "allow",
      requiredHosts
    );
    const existingIpEntries = await this.api.write(
      "/ip/hotspot/walled-garden/ip/print"
    );
    for (const entry of existingIpEntries) {
      if (
        entry.comment === HOTSPOT_SERVER_NAME &&
        typeof entry["dst-host"] === "string" &&
        entry["dst-host"].includes("*") &&
        entry[".id"]
      ) {
        await this.api.write("/ip/hotspot/walled-garden/ip/remove", [
          `=.id=${entry[".id"]}`,
        ]);
      }
    }
    await this.ensureWalledGardenList(
      "/ip/hotspot/walled-garden/ip",
      "accept",
      requiredIpHosts
    );
  }

  private async ensureLoginHtml(
    htmlDir: string,
    portalDomain: string,
    routerId: string
  ): Promise<void> {
    const loginPath = `${htmlDir}/login.html`;
    const htmlContent = buildHotspotLoginHtml(portalDomain, routerId);
    const files = await this.api.write("/file/print");
    const existingFile = files.find((f: any) => f.name === loginPath);
    if (existingFile) {
      await this.api.write("/file/set", [
        `=.id=${existingFile[".id"]}`,
        `=contents=${htmlContent}`,
      ]);
    } else {
      await this.api.write("/file/add", [
        `=name=${loginPath}`,
        `=contents=${htmlContent}`,
      ]);
    }
  }

  private async ensureAntiShare(enabled: boolean): Promise<void> {
    const targetSharedUsers = enabled ? "1" : "unlimited";
    const userProfiles = await this.api.write("/ip/hotspot/user/profile/print");
    const defaultProfile = userProfiles.find((p: any) => p.name === "default");
    if (
      defaultProfile &&
      defaultProfile["shared-users"] !== targetSharedUsers
    ) {
      await this.api.write("/ip/hotspot/user/profile/set", [
        `=.id=${defaultProfile[".id"]}`,
        `=shared-users=${targetSharedUsers}`,
      ]);
    }

    const mangleRules = await this.api.write("/ip/firewall/mangle/print");
    const existingRules = mangleRules.filter(
      (r: any) => r.comment === ANTI_SHARE_MANGLE_COMMENT
    );

    if (enabled) {
      if (existingRules.length === 0) {
        await this.api.write("/ip/firewall/mangle/add", [
          "=chain=postrouting",
          `=out-interface=${HOTSPOT_BRIDGE_NAME}`,
          "=action=change-ttl",
          "=new-ttl=set:1",
          "=passthrough=yes",
          `=comment=${ANTI_SHARE_MANGLE_COMMENT}`,
        ]);
      } else {
        const first = existingRules[0];
        if (
          first.chain !== "postrouting" ||
          first["out-interface"] !== HOTSPOT_BRIDGE_NAME ||
          first.action !== "change-ttl" ||
          first["new-ttl"] !== "set:1" ||
          isRouterOsTrue(first.disabled)
        ) {
          await this.api.write("/ip/firewall/mangle/set", [
            `=.id=${first[".id"]}`,
            "=chain=postrouting",
            `=out-interface=${HOTSPOT_BRIDGE_NAME}`,
            "=action=change-ttl",
            "=new-ttl=set:1",
            "=passthrough=yes",
            "=disabled=no",
          ]);
        }
      }
      return;
    }

    for (const rule of existingRules) {
      await this.api.write("/ip/firewall/mangle/remove", [
        `=.id=${rule[".id"]}`,
      ]);
    }
  }

  private isAlreadyLoggedInError(error: unknown): boolean {
    const message =
      error instanceof Error ? error.message : String(error ?? "");
    return /already logged in/i.test(message);
  }

  private isAlreadyExistsError(error: unknown): boolean {
    const message =
      error instanceof Error ? error.message : String(error ?? "");
    return (
      /already (?:have|exists?)/i.test(message) ||
      /failure:.*already/i.test(message)
    );
  }

  private async ensureUserProfile(
    profileName: string,
    rateLimit: string,
    sessionTimeout: string
  ): Promise<void> {
    try {
      await this.writeCreateUserProfile(profileName, rateLimit, sessionTimeout);
    } catch (error) {
      if (this.isAlreadyExistsError(error)) {
        return;
      }
      throw error;
    }
  }

  private async writeRemoveHotspotUserEntry(username: string): Promise<void> {
    const users = await this.api.write("/ip/hotspot/user/print", [
      `?name=${username}`,
    ]);
    if (users.length > 0 && users[0][".id"]) {
      await this.api.write("/ip/hotspot/user/remove", [
        `=.id=${users[0][".id"]}`,
      ]);
    }
  }

  private async writeRemoveHotspotUser(username: string): Promise<void> {
    await this.writeDisconnectHotspotUser(username);
    await this.writeRemoveHotspotUserEntry(username);
  }

  private async writeUpdateActiveUserRateLimit(
    username: string,
    rateLimit: string
  ): Promise<void> {
    const queues = await this.api.write("/queue/simple/print", [
      `?name=<hotspot-${username}>`,
    ]);
    if (queues.length > 0 && queues[0][".id"]) {
      await this.api.write("/queue/simple/set", [
        `=.id=${queues[0][".id"]}`,
        `=max-limit=${rateLimit}`,
      ]);
    }
  }
  private async writeCreateUserProfile(
    profileName: string,
    rateLimit: string,
    sessionTimeout: string
  ): Promise<void> {
    await this.api.write("/ip/hotspot/user/profile/add", [
      `=name=${profileName}`,
      `=rate-limit=${rateLimit}`,
      `=session-timeout=${sessionTimeout}`,
      "=shared-users=1",
      "=status-autorefresh=1m",
    ]);
  }

  private async writeCreateHotspotUser(
    username: string,
    password: string,
    profile: string
  ): Promise<void> {
    const existingUsers = await this.api.write("/ip/hotspot/user/print", [
      `?name=${username}`,
    ]);
    if (existingUsers.length > 0 && existingUsers[0][".id"]) {
      await this.api.write("/ip/hotspot/user/set", [
        `=.id=${existingUsers[0][".id"]}`,
        `=password=${password}`,
        `=profile=${profile}`,
        "=disabled=no",
      ]);
      return;
    }

    await this.api.write("/ip/hotspot/user/add", [
      `=name=${username}`,
      `=password=${password}`,
      `=profile=${profile}`,
      "=disabled=no",
    ]);
  }

  private async writeLoginHotspotUser(
    username: string,
    password: string,
    ipAddress: string,
    macAddress?: string
  ): Promise<void> {
    const params = [
      `=user=${username}`,
      `=password=${password}`,
      `=ip=${ipAddress}`,
    ];
    if (macAddress) {
      params.push(`=mac-address=${macAddress}`);
    }
    try {
      await this.api.write("/ip/hotspot/active/login", params);
    } catch (error) {
      if (this.isAlreadyLoggedInError(error)) {
        return;
      }
      throw error;
    }
  }

  private async writeDisconnectHotspotUser(username: string): Promise<void> {
    const activeSessions = await this.api.write("/ip/hotspot/active/print", [
      `?user=${username}`,
    ]);
    for (const active of activeSessions) {
      if (active[".id"]) {
        await this.api.write("/ip/hotspot/active/remove", [
          `=.id=${active[".id"]}`,
        ]);
      }
    }
  }

  async createHotspotUser(
    username: string,
    password: string,
    profile: string = "default"
  ): Promise<void> {
    try {
      await this.connect();
      await this.writeCreateHotspotUser(username, password, profile);
      console.log(`✅ Created hotspot user: ${username}`);
    } catch (error) {
      console.error("❌ Failed to create hotspot user:", error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async loginHotspotUser(
    username: string,
    password: string,
    ipAddress: string,
    macAddress?: string
  ): Promise<void> {
    try {
      await this.connect();
      await this.writeLoginHotspotUser(
        username,
        password,
        ipAddress,
        macAddress
      );
      console.log(`✅ Logged in hotspot user: ${username} (${ipAddress})`);
    } catch (error) {
      console.error("❌ Failed to login hotspot user:", error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async disconnectHotspotUser(username: string): Promise<void> {
    try {
      await this.connect();
      await this.writeDisconnectHotspotUser(username);
      console.log(`✅ Disconnected active hotspot user: ${username}`);
    } catch (error) {
      console.error("❌ Failed to disconnect hotspot user:", error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async provisionHotspotSession(
    input: ProvisionHotspotSessionInput
  ): Promise<void> {
    try {
      await this.connect();
      try {
        await this.writeCreateUserProfile(
          input.profileName,
          input.rateLimit,
          input.sessionTimeout
        );
      } catch {
        console.log("Profile might already exist, continuing...");
      }
      await this.writeCreateHotspotUser(
        input.username,
        input.password,
        input.profileName
      );
      if (input.ipAddress) {
        await this.writeLoginHotspotUser(
          input.username,
          input.password,
          input.ipAddress,
          input.macAddress ?? undefined
        );
      }
    } finally {
      await this.disconnect();
    }
  }

  async upgradeHotspotSession(
    input: UpgradeHotspotSessionInput
  ): Promise<void> {
    try {
      await this.connect();
      await this.ensureUserProfile(
        input.profileName,
        input.rateLimit,
        input.sessionTimeout
      );
      await this.writeCreateHotspotUser(
        input.username,
        input.password,
        input.profileName
      );
      if (input.previousUsername && input.previousUsername !== input.username) {
        await this.writeRemoveHotspotUser(input.previousUsername);
      }
      if (input.ipAddress) {
        await this.writeDisconnectHotspotUser(input.username);
        await this.writeLoginHotspotUser(
          input.username,
          input.password,
          input.ipAddress,
          input.macAddress ?? undefined
        );
      } else {
        await this.writeUpdateActiveUserRateLimit(
          input.username,
          input.rateLimit
        );
      }
    } finally {
      await this.disconnect();
    }
  }

  async transferHotspotSession(
    input: TransferHotspotSessionInput
  ): Promise<void> {
    try {
      await this.connect();
      await this.writeRemoveHotspotUser(input.previousUsername);
      if (input.profile) {
        await this.ensureUserProfile(
          input.profile.profileName,
          input.profile.rateLimit,
          input.profile.sessionTimeout
        );
      }
      const profileName = input.profile?.profileName ?? "default";
      await this.writeCreateHotspotUser(
        input.username,
        input.password,
        profileName
      );
      if (input.ipAddress) {
        await this.writeDisconnectHotspotUser(input.username);
        await this.writeLoginHotspotUser(
          input.username,
          input.password,
          input.ipAddress,
          input.macAddress ?? undefined
        );
      }
    } finally {
      await this.disconnect();
    }
  }

  async reconnectHotspotSession(
    input: ReconnectHotspotSessionInput
  ): Promise<void> {
    try {
      await this.connect();
      if (input.disconnectBeforeLogin) {
        await this.writeDisconnectHotspotUser(input.username);
      }
      await this.writeLoginHotspotUser(
        input.username,
        input.password,
        input.ipAddress,
        input.macAddress ?? undefined
      );
    } finally {
      await this.disconnect();
    }
  }

  async revokeHotspotSession(username: string): Promise<void> {
    try {
      await this.connect();
      await this.writeRemoveHotspotUser(username);
    } finally {
      await this.disconnect();
    }
  }

  async removeHotspotUser(username: string): Promise<void> {
    try {
      await this.connect();

      await this.writeDisconnectHotspotUser(username);

      const users = await this.api.write("/ip/hotspot/user/print", [
        `?name=${username}`,
      ]);

      if (users.length > 0) {
        const userId = users[0][".id"];
        await this.api.write("/ip/hotspot/user/remove", [`=.id=${userId}`]);
        console.log(`✅ Removed hotspot user: ${username}`);
      }
    } catch (error) {
      console.error("❌ Failed to remove hotspot user:", error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async getActiveUsers(): Promise<UserSession[]> {
    try {
      await this.connect();

      const activeSessions = await this.api.write("/ip/hotspot/active/print");

      return activeSessions.map((session: any) => ({
        sessionId: session[".id"],
        username: session.user || "unknown",
        ipAddress: session.address || "",
        macAddress: session["mac-address"] || "",
        bytesIn: parseInt(session["bytes-in"] || "0", 10),
        bytesOut: parseInt(session["bytes-out"] || "0", 10),
        uptime: session.uptime || "0s",
      }));
    } catch (error) {
      console.error("❌ Failed to get active users:", error);
      return [];
    } finally {
      await this.disconnect();
    }
  }

  async createUserProfile(
    profileName: string,
    rateLimit: string,
    sessionTimeout: string
  ): Promise<void> {
    try {
      await this.connect();

      await this.writeCreateUserProfile(profileName, rateLimit, sessionTimeout);

      console.log(`✅ Created user profile: ${profileName}`);
    } catch (error) {
      console.error("❌ Failed to create user profile:", error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async updateUserProfile(username: string, profile: string): Promise<void> {
    try {
      await this.connect();

      const users = await this.api.write("/ip/hotspot/user/print", [
        `?name=${username}`,
      ]);

      if (users.length > 0) {
        const userId = users[0][".id"];
        await this.api.write("/ip/hotspot/user/set", [
          `=.id=${userId}`,
          `=profile=${profile}`,
        ]);
        console.log(`✅ Updated user profile for ${username} to ${profile}`);
      }
    } catch (error) {
      console.error("❌ Failed to update user profile:", error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }

  async updateActiveUserRateLimit(
    username: string,
    rateLimit: string
  ): Promise<void> {
    try {
      await this.connect();

      const queues = await this.api.write("/queue/simple/print", [
        `?name=<hotspot-${username}>`,
      ]);
      if (queues.length > 0) {
        const queueId = queues[0][".id"];
        await this.api.write("/queue/simple/set", [
          `=.id=${queueId}`,
          `=max-limit=${rateLimit}`,
        ]);
        console.log(
          `✅ Updated active simple queue rate-limit for ${username} to ${rateLimit}`
        );
      }
    } catch (error) {
      console.warn(
        `Could not dynamically adjust simple queue for ${username}:`,
        error
      );
    } finally {
      await this.disconnect();
    }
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
  | "listInterfaces"
  | "configureHotspot"
  | "inspectReadiness"
  | "createHotspotUser"
  | "removeHotspotUser"
  | "loginHotspotUser"
  | "disconnectHotspotUser"
  | "provisionHotspotSession"
  | "upgradeHotspotSession"
  | "transferHotspotSession"
  | "reconnectHotspotSession"
  | "revokeHotspotSession"
  | "getActiveUsers"
  | "createUserProfile"
  | "updateUserProfile"
  | "updateActiveUserRateLimit";

export interface FakeHotspotConfiguredState {
  bridgeName: string;
  subnet: string;
  ports: string[];
  walledGarden: string[];
  loginHtml: string | null;
  antiShareMangleRule: boolean;
  sharedUsers: string | null;
  loginBy: string;
}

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
  public interfaces: RouterInterfaceInfo[] = FakeHotspot.defaultInterfaces();
  public hotspotState: FakeHotspotConfiguredState | null = null;
  public configureHotspotCalls: ConfigureHotspotInput[] = [];
  public boardModel: string | null = "RB750Gr3";
  public routerOsVersion: string | null = "7.16.2 (stable)";
  public htmlDirectory: string | null = "flash/hotspot";

  private connectError: Error | null = null;
  private readonly operationErrors = new Map<FakeHotspotOperation, Error>();
  private nextActiveSessionId = 1;

  private static defaultInterfaces(): RouterInterfaceInfo[] {
    return [
      {
        name: "ether1",
        type: "ether",
        running: true,
        isWan: true,
        currentBridge: null,
      },
      {
        name: "ether2",
        type: "ether",
        running: true,
        isWan: false,
        currentBridge: "bridge",
      },
      {
        name: "ether3",
        type: "ether",
        running: false,
        isWan: false,
        currentBridge: null,
      },
      {
        name: "wlan1",
        type: "wlan",
        running: true,
        isWan: false,
        currentBridge: null,
      },
    ];
  }

  constructor(credentials?: HotspotCredentials) {
    this.host = credentials?.host?.trim() || "fake-hotspot.local";
    this.username = credentials?.username?.trim() || "fake-admin";
    this.password = credentials?.password ?? "";
    this.port =
      typeof credentials?.port === "string"
        ? parseInt(credentials.port, 10)
        : (credentials?.port ?? 8728);
  }

  setConnectError(error: Error | null): void {
    this.connectError = error;
  }

  setOperationError(
    operation: FakeHotspotOperation,
    error: Error | null
  ): void {
    if (error === null) {
      this.operationErrors.delete(operation);
    } else {
      this.operationErrors.set(operation, error);
    }
  }

  seedActiveSession(session: UserSession): void {
    this.activeSessions.set(session.sessionId, { ...session });
  }

  seedInterfaces(interfaces: RouterInterfaceInfo[]): void {
    this.interfaces = interfaces.map((iface) => ({ ...iface }));
  }

  reset(): void {
    this.connected = false;
    this.connectCount = 0;
    this.disconnectCount = 0;
    this.users.clear();
    this.profiles.clear();
    this.activeSessions.clear();
    this.rateLimits.clear();
    this.interfaces = FakeHotspot.defaultInterfaces();
    this.hotspotState = null;
    this.configureHotspotCalls = [];
    this.boardModel = "RB750Gr3";
    this.routerOsVersion = "7.16.2 (stable)";
    this.htmlDirectory = "flash/hotspot";
    this.connectError = null;
    this.operationErrors.clear();
    this.nextActiveSessionId = 1;
  }

  setSystemResource(
    boardModel: string | null,
    routerOsVersion: string | null
  ): void {
    this.boardModel = boardModel;
    this.routerOsVersion = routerOsVersion;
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

  async listInterfaces(): Promise<RouterInterfaceInfo[]> {
    this.throwIfOperationFailed("listInterfaces");
    return this.interfaces.map((iface) => ({ ...iface }));
  }

  async configureHotspot(
    config: ConfigureHotspotInput
  ): Promise<ConfigureHotspotResult> {
    this.throwIfOperationFailed("configureHotspot");
    this.configureHotspotCalls.push({ ...config, ports: [...config.ports] });
    const selectedSet = new Set(config.ports);
    this.interfaces = this.interfaces.map((iface) => {
      if (selectedSet.has(iface.name)) {
        return { ...iface, currentBridge: HOTSPOT_BRIDGE_NAME };
      }
      if (iface.currentBridge === HOTSPOT_BRIDGE_NAME) {
        return { ...iface, currentBridge: null };
      }
      return iface;
    });
    this.hotspotState = {
      bridgeName: HOTSPOT_BRIDGE_NAME,
      subnet: HOTSPOT_SUBNET,
      ports: [...config.ports],
      walledGarden: buildWalledGardenHosts(
        config.portalDomain,
        config.apiDomain
      ),
      loginHtml: buildHotspotLoginHtml(config.portalDomain, config.routerId),
      antiShareMangleRule: config.antiShare,
      sharedUsers: config.antiShare ? "1" : "unlimited",
      loginBy: HOTSPOT_LOGIN_BY,
    };
    return {
      bridgeName: HOTSPOT_BRIDGE_NAME,
      subnet: HOTSPOT_SUBNET,
      ports: [...config.ports],
      antiShare: config.antiShare,
    };
  }

  async inspectReadiness(
    expected: InspectReadinessExpected
  ): Promise<HotspotReadinessInspection> {
    this.throwIfOperationFailed("inspectReadiness");
    await this.connect();
    try {
      const state = this.hotspotState;
      const bridges = state ? [{ name: state.bridgeName }] : [];
      const bridgePorts = state
        ? state.ports.map((port) => ({
            bridge: state.bridgeName,
            interface: port,
          }))
        : [];
      const hotspotServers = state
        ? [
            {
              name: HOTSPOT_SERVER_NAME,
              interface: state.bridgeName,
              disabled: "false",
            },
          ]
        : [];
      const hotspotProfiles = state
        ? [
            {
              name: HOTSPOT_SERVER_NAME,
              "html-directory": this.htmlDirectory ?? "",
              "login-by": state.loginBy,
            },
          ]
        : [];
      const walledGardenEntries = state
        ? state.walledGarden.map((host) => ({
            "dst-host": host,
            action: "allow",
            disabled: "false",
          }))
        : [];

      const hotspot = evaluateHotspotCheck(
        bridges,
        bridgePorts,
        hotspotServers,
        expected.expectedPorts
      );

      const { result: redirect, htmlDirectory } = evaluateRedirectCheck(
        hotspotProfiles,
        walledGardenEntries,
        expected.portalDomain,
        expected.apiDomain
      );

      const files = state?.loginHtml
        ? [
            {
              name: `${htmlDirectory ?? this.htmlDirectory ?? "hotspot"}/login.html`,
              contents: state.loginHtml,
            },
          ]
        : [];

      const loginPage = evaluateLoginPageCheck(
        files,
        htmlDirectory,
        expected.portalDomain,
        expected.routerId
      );

      return {
        boardModel: this.boardModel,
        routerOsVersion: this.routerOsVersion,
        hotspot,
        redirect,
        loginPage,
      };
    } finally {
      await this.disconnect();
    }
  }

  async createHotspotUser(
    username: string,
    password: string,
    profile: string = "default"
  ): Promise<void> {
    this.throwIfOperationFailed("createHotspotUser");
    this.users.set(username, {
      username,
      password,
      profile,
      disabled: false,
    });
  }

  async removeHotspotUser(username: string): Promise<void> {
    this.throwIfOperationFailed("removeHotspotUser");
    this.users.delete(username);
    this.rateLimits.delete(username);
    for (const [sessionId, session] of this.activeSessions.entries()) {
      if (session.username === username) {
        this.activeSessions.delete(sessionId);
      }
    }
  }

  async loginHotspotUser(
    username: string,
    _password: string,
    ipAddress: string,
    macAddress?: string
  ): Promise<void> {
    this.throwIfOperationFailed("loginHotspotUser");
    for (const existing of this.activeSessions.values()) {
      if (existing.username === username && existing.ipAddress === ipAddress) {
        return;
      }
    }
    const sessionId = `*active-${this.nextActiveSessionId++}`;
    this.activeSessions.set(sessionId, {
      sessionId,
      username,
      ipAddress,
      macAddress: macAddress ?? "",
      bytesIn: 0,
      bytesOut: 0,
      uptime: "0s",
    });
  }

  async disconnectHotspotUser(username: string): Promise<void> {
    this.throwIfOperationFailed("disconnectHotspotUser");
    for (const [sessionId, session] of this.activeSessions.entries()) {
      if (session.username === username) {
        this.activeSessions.delete(sessionId);
      }
    }
  }

  async provisionHotspotSession(
    input: ProvisionHotspotSessionInput
  ): Promise<void> {
    this.throwIfOperationFailed("provisionHotspotSession");
    try {
      await this.createUserProfile(
        input.profileName,
        input.rateLimit,
        input.sessionTimeout
      );
    } catch {
      console.log("Profile might already exist, continuing...");
    }
    await this.createHotspotUser(
      input.username,
      input.password,
      input.profileName
    );
    if (input.ipAddress) {
      await this.loginHotspotUser(
        input.username,
        input.password,
        input.ipAddress,
        input.macAddress ?? undefined
      );
    }
  }

  async upgradeHotspotSession(
    input: UpgradeHotspotSessionInput
  ): Promise<void> {
    this.throwIfOperationFailed("upgradeHotspotSession");
    await this.connect();
    try {
      this.profiles.set(input.profileName, {
        name: input.profileName,
        rateLimit: input.rateLimit,
        sessionTimeout: input.sessionTimeout,
      });
      this.users.set(input.username, {
        username: input.username,
        password: input.password,
        profile: input.profileName,
        disabled: false,
      });
      if (input.previousUsername && input.previousUsername !== input.username) {
        for (const [sessionId, session] of this.activeSessions.entries()) {
          if (session.username === input.previousUsername) {
            this.activeSessions.delete(sessionId);
          }
        }
        this.users.delete(input.previousUsername);
        this.rateLimits.delete(input.previousUsername);
      }
      if (input.ipAddress) {
        for (const [sessionId, session] of this.activeSessions.entries()) {
          if (session.username === input.username) {
            this.activeSessions.delete(sessionId);
          }
        }
        const sessionId = `*active-${this.nextActiveSessionId++}`;
        this.activeSessions.set(sessionId, {
          sessionId,
          username: input.username,
          ipAddress: input.ipAddress,
          macAddress: input.macAddress ?? "",
          bytesIn: 0,
          bytesOut: 0,
          uptime: "0s",
        });
      } else {
        this.rateLimits.set(input.username, input.rateLimit);
      }
    } finally {
      await this.disconnect();
    }
  }

  async reconnectHotspotSession(
    input: ReconnectHotspotSessionInput
  ): Promise<void> {
    this.throwIfOperationFailed("reconnectHotspotSession");
    if (input.disconnectBeforeLogin) {
      for (const [sessionId, session] of this.activeSessions.entries()) {
        if (session.username === input.username) {
          this.activeSessions.delete(sessionId);
        }
      }
    }
    for (const existing of this.activeSessions.values()) {
      if (
        existing.username === input.username &&
        existing.ipAddress === input.ipAddress
      ) {
        return;
      }
    }
    const sessionId = `*active-${this.nextActiveSessionId++}`;
    this.activeSessions.set(sessionId, {
      sessionId,
      username: input.username,
      ipAddress: input.ipAddress,
      macAddress: input.macAddress ?? "",
      bytesIn: 0,
      bytesOut: 0,
      uptime: "0s",
    });
  }

  async revokeHotspotSession(username: string): Promise<void> {
    this.throwIfOperationFailed("revokeHotspotSession");
    this.users.delete(username);
    this.rateLimits.delete(username);
    for (const [sessionId, session] of this.activeSessions.entries()) {
      if (session.username === username) {
        this.activeSessions.delete(sessionId);
      }
    }
  }

  async transferHotspotSession(
    input: TransferHotspotSessionInput
  ): Promise<void> {
    this.throwIfOperationFailed("transferHotspotSession");
    await this.removeHotspotUser(input.previousUsername);
    if (input.profile) {
      await this.createUserProfile(
        input.profile.profileName,
        input.profile.rateLimit,
        input.profile.sessionTimeout
      );
    }
    const profileName = input.profile?.profileName ?? "default";
    await this.createHotspotUser(input.username, input.password, profileName);
    if (input.ipAddress) {
      await this.disconnectHotspotUser(input.username);
      await this.loginHotspotUser(
        input.username,
        input.password,
        input.ipAddress,
        input.macAddress ?? undefined
      );
    }
  }

  async getActiveUsers(): Promise<UserSession[]> {
    this.throwIfOperationFailed("getActiveUsers");
    return Array.from(this.activeSessions.values()).map((session) => ({
      ...session,
    }));
  }

  async createUserProfile(
    profileName: string,
    rateLimit: string,
    sessionTimeout: string
  ): Promise<void> {
    this.throwIfOperationFailed("createUserProfile");
    this.profiles.set(profileName, {
      name: profileName,
      rateLimit,
      sessionTimeout,
    });
  }

  async updateUserProfile(username: string, profile: string): Promise<void> {
    this.throwIfOperationFailed("updateUserProfile");
    const existing = this.users.get(username);
    if (existing) {
      this.users.set(username, { ...existing, profile });
    }
  }

  async updateActiveUserRateLimit(
    username: string,
    rateLimit: string
  ): Promise<void> {
    this.throwIfOperationFailed("updateActiveUserRateLimit");
    this.rateLimits.set(username, rateLimit);
  }

  formatSessionTimeout(hours: number): string {
    return formatSessionTimeout(hours);
  }
}

export function createDefaultHotspotClientFactory(
  env: NodeJS.ProcessEnv = process.env
): HotspotClientFactory {
  const useFake = env.MOCK_MIKROTIK === "true";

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

  return (credentials: HotspotCredentials): HotspotClient =>
    new MikrotikHotspot(credentials);
}

export const defaultHotspotClientFactory: HotspotClientFactory =
  createDefaultHotspotClientFactory();
