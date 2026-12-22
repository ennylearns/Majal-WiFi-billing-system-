import crypto from "crypto";
import { Plan, PrismaClient, Router, Session, User } from "@prisma/client";
import {
  HotspotClientFactory,
  HotspotRouterRecord,
  defaultHotspotClientFactory,
  toHotspotCredentials,
} from "./hotspotClient";
import { prisma as defaultPrisma } from "../database/db";
import defaultSubscriptionService, {
  isLockedSubscriptionStatus,
  OperatorSubscriptionLockedError,
  SubscriptionService,
} from "./subscriptionService";

export { OperatorSubscriptionLockedError };

export function isValidMac(mac: string): boolean {
  if (!mac || typeof mac !== "string") return false;
  const cleaned = mac.trim().replace(/[:.-]/g, "");
  return cleaned.length === 12 && /^[0-9a-fA-F]{12}$/.test(cleaned);
}

export function normalizeMac(mac: string): string {
  if (!isValidMac(mac)) {
    throw new Error(`Invalid MAC address: ${mac}`);
  }
  const cleaned = mac.trim().toLowerCase().replace(/[:.-]/g, "");
  return cleaned.match(/.{1,2}/g)!.join(":");
}

export function normalizeValidMac(macAddress?: string | null): string | null {
  return macAddress && isValidMac(macAddress) ? normalizeMac(macAddress) : null;
}

export function toHotspotUserCredentials(
  sessionToken: string,
  macAddress?: string | null
): { username: string; password: string } {
  const normalizedMac = normalizeValidMac(macAddress);
  if (normalizedMac) {
    return {
      username: normalizedMac.toUpperCase(),
      password: "",
    };
  }
  return {
    username: sessionToken,
    password: sessionToken,
  };
}

export interface CooldownRemaining {
  remainingMs: number;
  remainingSeconds: number;
  remainingHours: number;
  remainingMinutes: number;
}

export function calculateCooldownRemaining(
  remainingMs: number
): CooldownRemaining {
  const safeMs = Math.max(0, remainingMs);
  return {
    remainingMs: safeMs,
    remainingSeconds: Math.ceil(safeMs / 1000),
    remainingHours: Math.floor(safeMs / (1000 * 60 * 60)),
    remainingMinutes: Math.floor((safeMs % (1000 * 60 * 60)) / (1000 * 60)),
  };
}

export class SessionNotFoundError extends Error {
  constructor(message = "Session not found") {
    super(message);
    this.name = "SessionNotFoundError";
  }
}

export class FreeTrialDisabledError extends Error {
  constructor(message = "Free trial is disabled for this operator") {
    super(message);
    this.name = "FreeTrialDisabledError";
  }
}

export class TrialStartInProgressError extends Error {
  constructor(
    message = "Trial activation is already in progress for this device"
  ) {
    super(message);
    this.name = "TrialStartInProgressError";
  }
}

export class TrialCooldownError extends Error {
  public readonly inCooldown = true;
  public readonly remainingMs: number;
  public readonly remainingHours: number;
  public readonly remainingMinutes: number;
  public readonly remainingSeconds: number;
  public readonly cooldownEndsAt: Date;

  constructor(cooldownEndsAt: Date) {
    const remainingMs = cooldownEndsAt.getTime() - Date.now();
    const {
      remainingHours,
      remainingMinutes,
      remainingSeconds,
      remainingMs: safeMs,
    } = calculateCooldownRemaining(remainingMs);

    super(
      `Trial cooldown active. Another free trial will be available in ${remainingHours}h ${remainingMinutes}m.`
    );
    this.name = "TrialCooldownError";
    this.remainingMs = safeMs;
    this.remainingHours = remainingHours;
    this.remainingMinutes = remainingMinutes;
    this.remainingSeconds = remainingSeconds;
    this.cooldownEndsAt = cooldownEndsAt;
  }
}

export interface StartTrialParams {
  routerId: string;
  macAddress: string;
  ipAddress?: string;
  phone?: string;
  email?: string;
}

export interface ResumeSessionParams {
  macAddress: string;
  routerId: string;
  ipAddress?: string;
}

export interface ResumedSessionSummary {
  id: string;
  kind: "trial" | "paid";
  planName: string;
  startTime: Date;
  endTime: Date | null;
  routerId: string | null;
}

export type ResumeSessionResult =
  { active: false } | { active: true; session: ResumedSessionSummary };

export interface TrialStatusResult {
  status: "ACTIVE" | "COOLDOWN" | "ELIGIBLE" | "DISABLED";
  isEligible: boolean;
  inCooldown: boolean;
  freeTrialEnabled?: boolean;
  durationMinutes?: number;
  remainingSeconds?: number;
  remainingHours?: number;
  remainingMinutes?: number;
  cooldownEndsAt?: string;
  session?: {
    id: string;
    sessionToken: string;
    startTime: Date;
    endTime: Date | null;
    routerId: string | null;
  };
}

export interface UserSessionPlanSummary {
  id: string;
  name: string;
  duration: number;
  price: number;
  speedLimit: string;
  dataLimit: string;
}

export interface UserSessionRouterSummary {
  id: string;
  name: string;
  location: string;
}

export interface UserSessionSummary {
  id: string;
  userId?: string | null;
  status: string;
  sessionToken?: string;
  startTime?: Date;
  endTime?: Date | null;
  plan?: UserSessionPlanSummary | null;
  router?: UserSessionRouterSummary | null;
}

export interface FulfillPaidSessionParams {
  userId: string;
  planId: string;
  macAddress?: string | null;
  ipAddress?: string | null;
  phone?: string;
  email?: string;
}

export interface FulfillPaidSessionResult {
  session: any;
  sessionToken: string;
  outcome: "reused" | "upgraded" | "created";
}

export interface ActivateVoucherSessionParams {
  operatorId: string;
  planId: string;
  routerId: string;
  macAddress?: string | null;
  ipAddress?: string | null;
  now?: Date;
}

export type VoucherSessionRecord = Session & {
  user?: User | null;
  plan?: Plan | null;
  router?: Router | null;
};

export interface ActivateVoucherSessionResult {
  session: VoucherSessionRecord;
  outcome: "upgraded" | "created";
}

export interface HandoverVoucherSessionParams {
  sessionId: string;
  routerId: string;
  macAddress?: string | null;
  ipAddress?: string | null;
  now?: Date;
}

export interface HandoverVoucherSessionResult {
  session: VoucherSessionRecord;
  transferred: boolean;
}

export interface UpgradeTrialSessionParams {
  sessionId: string;
  planId: string;
  userId?: string;
  phone?: string;
  email?: string;
  macAddress?: string | null;
  ipAddress?: string | null;
  overrideRouterId?: string;
  now?: Date;
}

export interface UserSessionRecord extends UserSessionSummary {
  userId: string | null;
  planId: string | null;
  routerId: string | null;
  macAddress: string | null;
  ipAddress: string | null;
  phone: string | null;
  email: string | null;
  startTime: Date;
  endTime: Date | null;
  sessionToken: string;
  isTrial: boolean;
  wasTrial: boolean;
  plan: UserSessionPlanSummary | null;
  router: UserSessionRouterSummary | null;
}
export interface ListSessionsParams {
  page?: number;
  limit?: number;
  status?: string;
  operatorId?: string;
}

export type SessionListItem = Session & {
  user: {
    phone: string;
  } | null;
  plan: {
    name: string;
    price: number;
  } | null;
};

export interface ListSessionsResult {
  sessions: SessionListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface SessionCleanupResult {
  inspected: number;
  cleaned: number;
  failed: number;
}

export class SessionService {
  private prisma: PrismaClient;
  private hotspotClientFactory: HotspotClientFactory;
  private subscriptionService: SubscriptionService;
  private readonly inFlightTrialStarts = new Set<string>();

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    hotspotClientFactory: HotspotClientFactory = defaultHotspotClientFactory,
    subscriptionService?: SubscriptionService
  ) {
    this.prisma = prismaClient;
    this.hotspotClientFactory = hotspotClientFactory;
    this.subscriptionService =
      subscriptionService ??
      (prismaClient === defaultPrisma
        ? defaultSubscriptionService
        : new SubscriptionService(prismaClient));
  }

  generateSessionToken(): string {
    return crypto.randomBytes(16).toString("hex");
  }

  async findActiveSessionForFulfillment(params: {
    userId: string;
    planId: string;
    macAddress?: string | null;
    operatorId?: string;
  }): Promise<any | null> {
    const { userId, planId, macAddress, operatorId } = params;
    const now = new Date();
    const matchClauses: any[] = [{ userId }];
    const normalizedMac = normalizeValidMac(macAddress);

    if (normalizedMac) {
      matchClauses.push({ macAddress: normalizedMac });
    }

    return this.prisma.session.findFirst({
      where: {
        planId,
        ...(operatorId ? { operatorId } : {}),
        status: "ACTIVE",
        AND: [
          { OR: matchClauses },
          { OR: [{ endTime: null }, { endTime: { gt: now } }] },
        ],
      },
      orderBy: { startTime: "desc" },
    });
  }

  async fulfillPaidSession(
    params: FulfillPaidSessionParams
  ): Promise<FulfillPaidSessionResult> {
    const { userId, planId, macAddress, ipAddress, phone, email } = params;
    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      select: { operatorId: true },
    });
    const operatorId = plan?.operatorId;

    const existingSession = await this.findActiveSessionForFulfillment({
      userId,
      planId,
      macAddress,
      operatorId,
    });

    if (existingSession) {
      return {
        session: existingSession,
        sessionToken: existingSession.sessionToken,
        outcome: "reused",
      };
    }

    const activeTrial = await this.findActiveTrialForFulfillment(
      userId,
      macAddress,
      operatorId
    );
    if (activeTrial) {
      const upgradedSession = await this.upgradeTrialSession(
        activeTrial.id,
        planId,
        userId,
        phone,
        email,
        macAddress,
        ipAddress
      );
      return {
        session: upgradedSession,
        sessionToken: upgradedSession.sessionToken,
        outcome: "upgraded",
      };
    }

    const sessionToken = this.generateSessionToken();
    const session = await this.createSession(
      userId,
      planId,
      sessionToken,
      phone,
      email,
      macAddress,
      ipAddress
    );

    return {
      session,
      sessionToken,
      outcome: "created",
    };
  }

  private async findActiveTrialForFulfillment(
    userId?: string,
    macAddress?: string | null,
    operatorId?: string
  ): Promise<any | null> {
    const now = new Date();
    const normalizedMac = normalizeValidMac(macAddress);

    if (normalizedMac) {
      const trialByMac = await this.prisma.session.findFirst({
        where: {
          macAddress: normalizedMac,
          ...(operatorId ? { operatorId } : {}),
          isTrial: true,
          status: "ACTIVE",
          endTime: {
            gt: now,
          },
        },
        orderBy: {
          startTime: "desc",
        },
      });
      if (trialByMac) {
        return trialByMac;
      }
    }

    if (userId) {
      return this.prisma.session.findFirst({
        where: {
          userId,
          ...(operatorId ? { operatorId } : {}),
          isTrial: true,
          status: "ACTIVE",
          endTime: {
            gt: now,
          },
        },
        orderBy: {
          startTime: "desc",
        },
      });
    }

    return null;
  }

  async createSession(
    userId: string,
    planId: string,
    sessionToken: string,
    phone?: string,
    email?: string,
    macAddress?: string | null,
    ipAddress?: string | null
  ): Promise<any> {
    try {
      const plan = await this.prisma.plan.findUnique({
        where: { id: planId },
        include: { router: true },
      });

      if (!plan) {
        throw new Error("Plan not found");
      }

      if (!plan.router) {
        throw new Error(`Plan ${planId} has no router assigned`);
      }

      const endTime = new Date();
      endTime.setHours(endTime.getHours() + plan.duration);

      let resolvedPhone = phone || null;
      let resolvedEmail = email || null;
      if ((!resolvedPhone || !resolvedEmail) && userId) {
        try {
          const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { phone: true, email: true },
          });
          if (user) {
            resolvedPhone = resolvedPhone || user.phone || null;
            resolvedEmail = resolvedEmail || user.email || null;
          }
        } catch {}
      }

      const normalizedMac = normalizeValidMac(macAddress);
      const normalizedIp = ipAddress?.trim() || null;

      const session = await this.prisma.session.create({
        data: {
          operatorId: plan.operatorId,
          userId,
          planId,
          routerId: plan.router.id,
          sessionToken,
          macAddress: normalizedMac,
          ipAddress: normalizedIp,
          phone: resolvedPhone,
          email: resolvedEmail,
          endTime,
          status: "ACTIVE",
        },
        include: {
          user: true,
          plan: true,
        },
      });

      const hotspot = this.hotspotClientFactory(
        toHotspotCredentials(plan.router)
      );
      await this.provisionHotspotForSession(hotspot, {
        sessionToken,
        profileName: `plan_${plan.id}`,
        rateLimit: this.parseSpeedLimit(plan.speedLimit),
        sessionTimeout: hotspot.formatSessionTimeout(plan.duration),
        macAddress: normalizedMac,
        ipAddress: normalizedIp,
      });

      return session;
    } catch (error) {
      console.error("Error creating session:", error);
      throw error;
    }
  }

  async getTrialStatus(
    macAddress: string,
    operatorId?: string
  ): Promise<TrialStatusResult> {
    const normalizedMac = normalizeMac(macAddress);
    const operatorConfig =
      operatorId && this.prisma.operator?.findUnique
        ? await this.prisma.operator.findUnique({
            where: { id: operatorId },
            select: { freeTrialEnabled: true, freeTrialDurationMinutes: true },
          })
        : null;

    if (operatorConfig && !operatorConfig.freeTrialEnabled) {
      return {
        status: "DISABLED",
        isEligible: false,
        inCooldown: false,
        freeTrialEnabled: false,
        durationMinutes: operatorConfig.freeTrialDurationMinutes,
      };
    }

    const durationMinutes = operatorConfig?.freeTrialDurationMinutes ?? 10;
    const now = new Date();
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const recentTrial = await this.prisma.session.findFirst({
      where: {
        macAddress: normalizedMac,
        ...(operatorId ? { operatorId } : {}),
        OR: [{ isTrial: true }, { wasTrial: true }],
        startTime: {
          gte: twentyFourHoursAgo,
        },
      },
      orderBy: {
        startTime: "desc",
      },
    });

    if (!recentTrial) {
      return {
        status: "ELIGIBLE",
        isEligible: true,
        inCooldown: false,
        freeTrialEnabled: true,
        durationMinutes,
      };
    }

    if (
      recentTrial.isTrial &&
      recentTrial.status === "ACTIVE" &&
      recentTrial.endTime &&
      recentTrial.endTime > now
    ) {
      const remainingSeconds = Math.max(
        0,
        Math.floor((recentTrial.endTime.getTime() - now.getTime()) / 1000)
      );
      const cooldownEndsAt = new Date(
        recentTrial.startTime.getTime() + 24 * 60 * 60 * 1000
      );
      return {
        status: "ACTIVE",
        isEligible: false,
        inCooldown: false,
        remainingSeconds,
        cooldownEndsAt: cooldownEndsAt.toISOString(),
        session: {
          id: recentTrial.id,
          sessionToken: recentTrial.sessionToken,
          startTime: recentTrial.startTime,
          endTime: recentTrial.endTime,
          routerId: recentTrial.routerId,
        },
      };
    }

    const cooldownEndsAt = new Date(
      recentTrial.startTime.getTime() + 24 * 60 * 60 * 1000
    );
    if (cooldownEndsAt > now) {
      const { remainingHours, remainingMinutes, remainingSeconds } =
        calculateCooldownRemaining(cooldownEndsAt.getTime() - now.getTime());

      return {
        status: "COOLDOWN",
        isEligible: false,
        inCooldown: true,
        remainingHours,
        remainingMinutes,
        remainingSeconds,
        cooldownEndsAt: cooldownEndsAt.toISOString(),
      };
    }

    return {
      status: "ELIGIBLE",
      isEligible: true,
      inCooldown: false,
      freeTrialEnabled: true,
      durationMinutes,
    };
  }

  async startTrialSession(
    params: StartTrialParams
  ): Promise<{ session: any; message: string; durationMinutes: number }> {
    const { routerId, macAddress, ipAddress, phone, email } = params;
    const normalizedMac = normalizeMac(macAddress);

    if (this.inFlightTrialStarts.has(normalizedMac)) {
      throw new TrialStartInProgressError();
    }

    this.inFlightTrialStarts.add(normalizedMac);
    try {
      const router = await this.prisma.router.findUnique({
        where: { id: routerId },
      });

      if (!router || !router.isActive) {
        throw new Error("Router not found or inactive");
      }

      const operatorConfig =
        router.operatorId && this.prisma.operator?.findUnique
          ? await this.prisma.operator.findUnique({
              where: { id: router.operatorId },
              select: {
                freeTrialEnabled: true,
                freeTrialDurationMinutes: true,
                billingExempt: true,
                subscriptionStatus: true,
                trialEndsAt: true,
                subscriptionExpiresAt: true,
                graceEndsAt: true,
              },
            })
          : null;

      if (operatorConfig) {
        const effectiveStatus =
          this.subscriptionService.evaluateStatus(operatorConfig);
        if (isLockedSubscriptionStatus(effectiveStatus)) {
          throw new OperatorSubscriptionLockedError(
            "Service temporarily unavailable"
          );
        }
        if (!operatorConfig.freeTrialEnabled) {
          throw new FreeTrialDisabledError();
        }
      }

      const trialStatus = await this.getTrialStatus(
        normalizedMac,
        router.operatorId
      );

      if (
        trialStatus.status === "ACTIVE" ||
        trialStatus.status === "COOLDOWN"
      ) {
        const cooldownEndsAt = trialStatus.cooldownEndsAt
          ? new Date(trialStatus.cooldownEndsAt)
          : trialStatus.session
            ? new Date(
                trialStatus.session.startTime.getTime() + 24 * 60 * 60 * 1000
              )
            : new Date(Date.now() + 24 * 60 * 60 * 1000);
        throw new TrialCooldownError(cooldownEndsAt);
      }

      const startTime = new Date();
      const durationMinutes = operatorConfig?.freeTrialDurationMinutes ?? 10;
      const endTime = new Date(
        startTime.getTime() + durationMinutes * 60 * 1000
      );
      const sessionToken = `trial_${crypto.randomBytes(4).toString("hex")}`;
      const normalizedIp = ipAddress?.trim() || null;

      const hotspot = this.hotspotClientFactory(toHotspotCredentials(router));
      await this.provisionHotspotForSession(hotspot, {
        sessionToken,
        profileName: `trial_${durationMinutes}m`,
        rateLimit: "2M/1M",
        sessionTimeout: `${durationMinutes}m`,
        macAddress: normalizedMac,
        ipAddress: normalizedIp,
      });

      const session = await this.prisma.session.create({
        data: {
          operatorId: router.operatorId,
          routerId: router.id,
          macAddress: normalizedMac,
          ipAddress: normalizedIp,
          phone: phone || null,
          email: email || null,
          sessionToken,
          startTime,
          endTime,
          status: "ACTIVE",
          isTrial: true,
          wasTrial: true,
        },
      });

      return {
        session,
        message: `${durationMinutes}-minute trial activated successfully`,
        durationMinutes,
      };
    } finally {
      this.inFlightTrialStarts.delete(normalizedMac);
    }
  }

  async activateVoucherSession(
    params: ActivateVoucherSessionParams
  ): Promise<ActivateVoucherSessionResult> {
    const { operatorId, planId, routerId, macAddress, ipAddress } = params;
    const currentTime = params.now ?? new Date();
    const normalizedMac = normalizeValidMac(macAddress);
    const normalizedIp = ipAddress?.trim() || null;

    if (normalizedMac) {
      const activeTrial = await this.prisma.session.findFirst({
        where: {
          macAddress: normalizedMac,
          operatorId,
          routerId,
          isTrial: true,
          status: "ACTIVE",
          endTime: {
            gt: currentTime,
          },
        },
        orderBy: {
          startTime: "desc",
        },
      });

      if (activeTrial) {
        const upgradedSession = await this.upgradeTrialSessionWithOptions({
          sessionId: activeTrial.id,
          planId,
          macAddress: normalizedMac,
          ipAddress: normalizedIp,
          overrideRouterId: routerId,
          now: currentTime,
        });
        return {
          session: upgradedSession,
          outcome: "upgraded",
        };
      }
    }

    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
    });

    if (!plan) {
      throw new Error("Plan not found");
    }

    const router = await this.prisma.router.findUnique({
      where: { id: routerId },
    });

    if (!router || !router.isActive) {
      throw new Error("Router not found or inactive");
    }

    const sessionToken = this.generateSessionToken();
    const endTime = new Date(
      currentTime.getTime() + plan.duration * 3600 * 1000
    );

    const hotspot = this.hotspotClientFactory(toHotspotCredentials(router));
    await this.provisionHotspotForSession(hotspot, {
      sessionToken,
      profileName: `plan_${plan.id}`,
      rateLimit: this.parseSpeedLimit(plan.speedLimit),
      sessionTimeout: hotspot.formatSessionTimeout(plan.duration),
      macAddress: normalizedMac,
      ipAddress: normalizedIp,
    });

    const session = await this.prisma.session.create({
      data: {
        operatorId,
        userId: null,
        planId: plan.id,
        routerId: router.id,
        sessionToken,
        macAddress: normalizedMac,
        ipAddress: normalizedIp,
        startTime: currentTime,
        endTime,
        status: "ACTIVE",
        isTrial: false,
        wasTrial: false,
      },
      include: {
        user: true,
        plan: true,
      },
    });

    return {
      session,
      outcome: "created",
    };
  }

  async handoverVoucherSession(
    params: HandoverVoucherSessionParams
  ): Promise<HandoverVoucherSessionResult> {
    const { sessionId, routerId, macAddress, ipAddress } = params;
    const currentTime = params.now ?? new Date();

    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: {
        plan: true,
        router: true,
      },
    });

    if (!session) {
      throw new SessionNotFoundError();
    }

    const router =
      (session.router as HotspotRouterRecord | null) ??
      (await this.prisma.router.findUnique({
        where: { id: routerId },
      }));

    if (!router || ("isActive" in router && !router.isActive)) {
      throw new Error("Router not found or inactive");
    }

    const remainingSeconds = session.endTime
      ? Math.max(
          1,
          Math.ceil((session.endTime.getTime() - currentTime.getTime()) / 1000)
        )
      : (session.plan?.duration ?? 1) * 3600;
    const sessionTimeout = `${remainingSeconds}s`;
    const profileName = session.plan ? `plan_${session.plan.id}` : "default";
    const rateLimit = session.plan
      ? this.parseSpeedLimit(session.plan.speedLimit)
      : "10M/10M";

    const previousMac = normalizeValidMac(session.macAddress);
    const incomingMac = normalizeValidMac(macAddress);
    const incomingIp = ipAddress?.trim() || null;

    if (previousMac && !incomingMac) {
      throw new Error(
        "Valid macAddress is required to transfer or resume a MAC-bound session"
      );
    }

    const hotspot = this.hotspotClientFactory(toHotspotCredentials(router));

    if (incomingMac && incomingMac !== previousMac) {
      const oldCredentials = toHotspotUserCredentials(
        session.sessionToken,
        previousMac
      );
      await hotspot.disconnectHotspotUser(oldCredentials.username);
      await hotspot.removeHotspotUser(oldCredentials.username);

      const updatedSession = await this.prisma.session.update({
        where: { id: session.id },
        data: {
          macAddress: incomingMac,
          ipAddress: incomingIp,
        },
        include: {
          user: true,
          plan: true,
        },
      });

      await this.provisionHotspotForSession(hotspot, {
        sessionToken: session.sessionToken,
        profileName,
        rateLimit,
        sessionTimeout,
        macAddress: incomingMac,
        ipAddress: incomingIp,
      });

      return {
        session: updatedSession,
        transferred: true,
      };
    }

    const effectiveMac = incomingMac ?? previousMac;
    const effectiveIp = incomingIp ?? session.ipAddress ?? null;
    const ipChanged = Boolean(
      incomingIp && session.ipAddress && incomingIp !== session.ipAddress
    );

    if (ipChanged && effectiveIp) {
      await this.provisionHotspotForSession(hotspot, {
        sessionToken: session.sessionToken,
        profileName,
        rateLimit,
        sessionTimeout,
        macAddress: effectiveMac,
        ipAddress: null,
      });
      const credentials = toHotspotUserCredentials(
        session.sessionToken,
        effectiveMac
      );
      await hotspot.reconnectHotspotSession({
        username: credentials.username,
        password: credentials.password,
        ipAddress: effectiveIp,
        macAddress: effectiveMac,
        disconnectBeforeLogin: true,
      });
    } else {
      await this.provisionHotspotForSession(hotspot, {
        sessionToken: session.sessionToken,
        profileName,
        rateLimit,
        sessionTimeout,
        macAddress: effectiveMac,
        ipAddress: effectiveIp,
      });
    }

    if (incomingIp && incomingIp !== session.ipAddress) {
      const updatedSession = await this.prisma.session.update({
        where: { id: session.id },
        data: { ipAddress: incomingIp },
        include: {
          user: true,
          plan: true,
        },
      });
      return {
        session: updatedSession,
        transferred: false,
      };
    }

    return {
      session,
      transferred: false,
    };
  }

  private async provisionHotspotForSession(
    hotspot: ReturnType<HotspotClientFactory>,
    params: {
      sessionToken: string;
      profileName: string;
      rateLimit: string;
      sessionTimeout: string;
      macAddress?: string | null;
      ipAddress?: string | null;
    }
  ): Promise<void> {
    const credentials = toHotspotUserCredentials(
      params.sessionToken,
      params.macAddress
    );
    await hotspot.provisionHotspotSession({
      profileName: params.profileName,
      rateLimit: params.rateLimit,
      sessionTimeout: params.sessionTimeout,
      username: credentials.username,
      password: credentials.password,
      ipAddress: params.ipAddress ?? null,
      macAddress: params.macAddress ?? null,
    });
  }

  async upgradeTrialSessionWithOptions(
    params: UpgradeTrialSessionParams
  ): Promise<VoucherSessionRecord> {
    return this.upgradeTrialSession(
      params.sessionId,
      params.planId,
      params.userId,
      params.phone,
      params.email,
      params.macAddress,
      params.ipAddress,
      params.overrideRouterId,
      params.now
    );
  }

  async upgradeTrialSession(
    sessionId: string,
    planId: string,
    userId?: string,
    phone?: string,
    email?: string,
    macAddress?: string | null,
    ipAddress?: string | null,
    overrideRouterId?: string,
    now?: Date
  ): Promise<VoucherSessionRecord> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { router: true },
    });

    if (!session) {
      throw new Error("Trial session not found");
    }

    if (!session.isTrial || session.status !== "ACTIVE") {
      throw new Error("Session is not an active trial session");
    }

    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      include: { router: true },
    });

    if (!plan) {
      throw new Error("Plan not found");
    }

    let routerRecord: HotspotRouterRecord | null = null;
    if (overrideRouterId) {
      routerRecord = await this.prisma.router.findUnique({
        where: { id: overrideRouterId },
      });
    }

    if (!routerRecord) {
      routerRecord =
        (plan.router as HotspotRouterRecord) ||
        (session.router as HotspotRouterRecord) ||
        null;
    }

    if (!routerRecord && (plan.routerId || session.routerId)) {
      routerRecord = await this.prisma.router.findUnique({
        where: { id: (plan.routerId || session.routerId) as string },
      });
    }

    if (!routerRecord) {
      throw new Error("No router associated with plan or session");
    }

    const upgradedAt = now ?? new Date();
    const endTime = new Date(
      upgradedAt.getTime() + plan.duration * 3600 * 1000
    );

    const hotspot = this.hotspotClientFactory(
      toHotspotCredentials(routerRecord)
    );
    const profileName = `plan_${plan.id}`;
    const speedLimit = this.parseSpeedLimit(plan.speedLimit);
    const sessionTimeout = hotspot.formatSessionTimeout(plan.duration);

    try {
      await hotspot.createUserProfile(profileName, speedLimit, sessionTimeout);
    } catch (profileError) {
      console.log("Profile might already exist, continuing...");
    }

    const normalizedMac = normalizeValidMac(macAddress);
    const effectiveIp = ipAddress?.trim() || session.ipAddress || null;
    const effectiveMac = session.macAddress || normalizedMac || undefined;
    const hotspotCredentials = toHotspotUserCredentials(
      session.sessionToken,
      effectiveMac
    );

    if (!session.macAddress && normalizedMac) {
      await hotspot.createHotspotUser(
        hotspotCredentials.username,
        hotspotCredentials.password,
        profileName
      );
      if (effectiveIp) {
        await hotspot.disconnectHotspotUser(session.sessionToken);
        await hotspot.disconnectHotspotUser(hotspotCredentials.username);
        await hotspot.loginHotspotUser(
          hotspotCredentials.username,
          hotspotCredentials.password,
          effectiveIp,
          effectiveMac
        );
      }
      await hotspot.removeHotspotUser(session.sessionToken);
    } else {
      await hotspot.updateUserProfile(hotspotCredentials.username, profileName);
      await hotspot.updateActiveUserRateLimit(
        hotspotCredentials.username,
        speedLimit
      );

      if (effectiveIp) {
        await hotspot.disconnectHotspotUser(hotspotCredentials.username);
        await hotspot.loginHotspotUser(
          hotspotCredentials.username,
          hotspotCredentials.password,
          effectiveIp,
          effectiveMac
        );
      }
    }

    let resolvedPhone = phone || (session as any).phone || null;
    let resolvedEmail = email || (session as any).email || null;
    if ((!resolvedPhone || !resolvedEmail) && (userId || session.userId)) {
      try {
        const u = await this.prisma.user.findUnique({
          where: { id: (userId || session.userId)! },
          select: { phone: true, email: true },
        });
        if (u) {
          resolvedPhone = resolvedPhone || u.phone || null;
          resolvedEmail = resolvedEmail || u.email || null;
        }
      } catch {}
    }

    const updatedSession = await this.prisma.session.update({
      where: { id: sessionId },
      data: {
        planId: plan.id,
        userId: userId || session.userId,
        routerId: (routerRecord as any).id,
        ...(session.macAddress === null && normalizedMac
          ? { macAddress: normalizedMac }
          : {}),
        ...(session.ipAddress === null && effectiveIp
          ? { ipAddress: effectiveIp }
          : {}),
        isTrial: false,
        wasTrial: true,
        startTime: upgradedAt,
        endTime,
        status: "ACTIVE",
        phone: resolvedPhone,
        email: resolvedEmail,
      },
      include: {
        user: true,
        plan: true,
      },
    });

    return updatedSession;
  }

  async terminateSession(
    sessionId: string,
    operatorId?: string
  ): Promise<void> {
    try {
      const session = await this.prisma.session.findUnique({
        where: { id: sessionId },
        include: {
          user: true,
          plan: {
            include: { router: true },
          },
        },
      });

      if (!session || (operatorId && session.operatorId !== operatorId)) {
        throw new SessionNotFoundError();
      }

      let router: HotspotRouterRecord | null = null;

      if (session.routerId) {
        router = await this.prisma.router.findUnique({
          where: { id: session.routerId },
        });
      }

      if (!router && session.plan?.router) {
        router = session.plan.router;
      }

      await this.prisma.session.update({
        where: { id: sessionId },
        data: {
          status: "TERMINATED",
          endTime: new Date(),
        },
      });

      if (router) {
        const hotspotUsername = toHotspotUserCredentials(
          session.sessionToken,
          session.macAddress
        ).username;
        try {
          const hotspot = this.hotspotClientFactory(
            toHotspotCredentials(router)
          );
          await hotspot.revokeHotspotSession(hotspotUsername);
        } catch (routerError) {
          console.warn(
            `⚠️ Failed to remove hotspot user ${hotspotUsername} on router ${router.host}:`,
            routerError
          );
        }
      } else {
        console.warn(
          `Session ${sessionId} has no router reference; skipping MikroTik cleanup`
        );
      }

      console.log(`✅ Session terminated: ${sessionId}`);
    } catch (error) {
      console.error("Error terminating session:", error);
      throw error;
    }
  }

  async getActiveSession(sessionToken: string): Promise<any> {
    try {
      const session = await this.prisma.session.findUnique({
        where: { sessionToken },
        include: {
          user: true,
          plan: true,
        },
      });

      if (!session || session.status !== "ACTIVE") {
        return null;
      }

      if (session.endTime && new Date() > session.endTime) {
        await this.terminateSession(session.id);
        return null;
      }

      return session;
    } catch (error) {
      console.error("Error getting active session:", error);
      return null;
    }
  }

  async connectSession(
    sessionToken: string,
    ipAddress?: string | null,
    macAddress?: string | null
  ): Promise<any> {
    const session = await this.getActiveSession(sessionToken);
    if (!session) {
      return null;
    }

    const normalizedIp = ipAddress?.trim() || null;
    const normalizedMac = normalizeValidMac(macAddress);
    const effectiveIp = normalizedIp || session.ipAddress || null;
    const effectiveMac = normalizedMac || session.macAddress || undefined;

    if (effectiveIp) {
      let router: HotspotRouterRecord | null = null;
      if (session.routerId) {
        router = await this.prisma.router.findUnique({
          where: { id: session.routerId },
        });
      }
      if (!router && session.plan?.routerId) {
        router = await this.prisma.router.findUnique({
          where: { id: session.plan.routerId },
        });
      }

      if (router) {
        const hotspot = this.hotspotClientFactory(toHotspotCredentials(router));
        const hotspotCredentials = toHotspotUserCredentials(
          session.sessionToken,
          effectiveMac
        );
        if (!session.macAddress && normalizedMac) {
          if (session.plan) {
            await hotspot.provisionHotspotSession({
              profileName: `plan_${session.plan.id}`,
              rateLimit: this.parseSpeedLimit(session.plan.speedLimit),
              sessionTimeout: hotspot.formatSessionTimeout(
                session.plan.duration
              ),
              username: hotspotCredentials.username,
              password: hotspotCredentials.password,
              ipAddress: effectiveIp,
              macAddress: effectiveMac,
            });
          } else {
            await hotspot.createHotspotUser(
              hotspotCredentials.username,
              hotspotCredentials.password,
              "default"
            );
            await hotspot.loginHotspotUser(
              hotspotCredentials.username,
              hotspotCredentials.password,
              effectiveIp,
              effectiveMac
            );
          }
          await hotspot.removeHotspotUser(session.sessionToken);
        } else {
          await hotspot.reconnectHotspotSession({
            username: hotspotCredentials.username,
            password: hotspotCredentials.password,
            ipAddress: effectiveIp,
            macAddress: effectiveMac ?? null,
            disconnectBeforeLogin: Boolean(
              session.ipAddress &&
                normalizedIp &&
                session.ipAddress !== normalizedIp
            ),
          });
        }
      }

      const updateData: Record<string, string> = {};
      if (normalizedIp && normalizedIp !== session.ipAddress) {
        updateData.ipAddress = normalizedIp;
      }
      if (!session.macAddress && normalizedMac) {
        updateData.macAddress = normalizedMac;
      }
      if (Object.keys(updateData).length > 0) {
        await this.prisma.session.update({
          where: { id: session.id },
          data: updateData,
        });
      }
    }

    return session;
  }

  async resumeSession(
    params: ResumeSessionParams
  ): Promise<ResumeSessionResult> {
    const normalizedMac = normalizeMac(params.macAddress);
    const routerId = params.routerId.trim();
    const normalizedIp = params.ipAddress?.trim() || null;

    const session = await this.prisma.session.findFirst({
      where: {
        macAddress: normalizedMac,
        routerId,
        status: "ACTIVE",
      },
      include: {
        plan: true,
      },
      orderBy: { startTime: "desc" },
    });

    if (!session) {
      return { active: false };
    }

    if (session.endTime && session.endTime.getTime() <= Date.now()) {
      await this.terminateSession(session.id);
      return { active: false };
    }

    if (normalizedIp) {
      await this.reconnectSessionOnRouter(
        session,
        routerId,
        normalizedMac,
        normalizedIp
      );
    }

    return {
      active: true,
      session: this.formatResumedSession(session),
    };
  }

  private async reconnectSessionOnRouter(
    session: Pick<Session, "id" | "sessionToken" | "macAddress" | "ipAddress">,
    routerId: string,
    normalizedMac: string,
    normalizedIp: string
  ): Promise<void> {
    const router = await this.prisma.router.findUnique({
      where: { id: routerId },
    });

    if (router) {
      const hotspot = this.hotspotClientFactory(toHotspotCredentials(router));
      const hotspotCredentials = toHotspotUserCredentials(
        session.sessionToken,
        session.macAddress ?? normalizedMac
      );

      await hotspot.reconnectHotspotSession({
        username: hotspotCredentials.username,
        password: hotspotCredentials.password,
        ipAddress: normalizedIp,
        macAddress: normalizedMac,
        disconnectBeforeLogin: Boolean(
          session.ipAddress && session.ipAddress !== normalizedIp
        ),
      });
    }

    if (session.ipAddress !== normalizedIp) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { ipAddress: normalizedIp },
      });
    }
  }

  private formatResumedSession(
    session: Session & { plan: { name: string } | null }
  ): ResumedSessionSummary {
    const trialDurationLabel =
      session.isTrial && session.startTime && session.endTime
        ? `${Math.max(1, Math.round((new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 60000))}-Minute Free Trial`
        : "Free Trial";

    return {
      id: session.id,
      kind: session.isTrial ? "trial" : "paid",
      planName:
        session.plan?.name ||
        (session.isTrial ? trialDurationLabel : "Active Plan"),
      startTime: session.startTime,
      endTime: session.endTime,
      routerId: session.routerId,
    };
  }

  async getUserActiveSessions(userId: string): Promise<any[]> {
    try {
      const sessions = await this.prisma.session.findMany({
        where: {
          userId,
          status: "ACTIVE",
          endTime: {
            gt: new Date(),
          },
        },
        include: {
          plan: true,
        },
        orderBy: {
          startTime: "desc",
        },
      });
      return sessions;
    } catch (error) {
      console.error("Error getting user sessions:", error);
      return [];
    }
  }

  async listSessions(
    params: ListSessionsParams = {}
  ): Promise<ListSessionsResult> {
    const page =
      params.page !== undefined &&
      Number.isFinite(params.page) &&
      params.page > 0
        ? Math.floor(params.page)
        : 1;
    const limit =
      params.limit !== undefined &&
      Number.isFinite(params.limit) &&
      params.limit > 0
        ? Math.floor(params.limit)
        : 20;
    const skip = (page - 1) * limit;
    const status = params.status?.trim();
    const where: any = {};
    if (params.operatorId) {
      where.operatorId = params.operatorId;
    }
    if (status) {
      where.status = status;
    }

    const [sessions, total] = await Promise.all([
      this.prisma.session.findMany({
        where,
        skip,
        take: limit,
        orderBy: { startTime: "desc" },
        include: {
          user: {
            select: {
              phone: true,
            },
          },
          plan: {
            select: {
              name: true,
              price: true,
            },
          },
        },
      }),
      this.prisma.session.count({ where }),
    ]);

    return {
      sessions,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async getSessionById(
    sessionId: string,
    operatorId?: string
  ): Promise<SessionListItem | null> {
    const trimmedId = typeof sessionId === "string" ? sessionId.trim() : "";
    if (!trimmedId) {
      return null;
    }

    const session = await this.prisma.session.findUnique({
      where: { id: trimmedId },
      include: {
        user: {
          select: {
            phone: true,
          },
        },
        plan: {
          select: {
            name: true,
            price: true,
          },
        },
      },
    });

    if (!session || (operatorId && session.operatorId !== operatorId)) {
      return null;
    }

    return session;
  }

  async listUserSessions(userId: string): Promise<UserSessionRecord[]> {
    const sessions = await this.prisma.session.findMany({
      where: { userId },
      orderBy: { startTime: "desc" },
      include: {
        plan: {
          select: {
            id: true,
            name: true,
            duration: true,
            price: true,
            speedLimit: true,
            dataLimit: true,
          },
        },
        router: {
          select: {
            id: true,
            name: true,
            location: true,
          },
        },
      },
    });

    return sessions;
  }

  async terminateActiveSessions(userId: string): Promise<number> {
    const activeSessions = await this.prisma.session.findMany({
      where: { userId, status: "ACTIVE" },
    });

    for (const session of activeSessions) {
      try {
        await this.terminateSession(session.id);
      } catch {
        await this.prisma.session.update({
          where: { id: session.id },
          data: { status: "TERMINATED", endTime: new Date() },
        });
      }
    }

    return activeSessions.length;
  }

  async cleanupExpiredSessions(): Promise<SessionCleanupResult> {
    try {
      const expiredSessions = await this.prisma.session.findMany({
        where: {
          status: "ACTIVE",
          endTime: {
            lt: new Date(),
          },
        },
      });

      let cleaned = 0;
      let failed = 0;

      for (const session of expiredSessions) {
        try {
          await this.terminateSession(session.id);
          cleaned++;
        } catch (sessionError) {
          failed++;
          console.error(
            `Failed to cleanup expired session ${session.id}:`,
            sessionError
          );
        }
      }

      if (expiredSessions.length > 0) {
        console.log(
          `🧹 Cleaned up ${cleaned}/${expiredSessions.length} expired sessions`
        );
      }

      return {
        inspected: expiredSessions.length,
        cleaned,
        failed,
      };
    } catch (error) {
      console.error("Error during session cleanup:", error);
      return {
        inspected: 0,
        cleaned: 0,
        failed: 0,
      };
    }
  }

  private parseSpeedLimit(speedLimit: string): string {
    const speed = speedLimit.replace(/[^\d]/g, "");
    const unit = speedLimit.includes("Gbps") ? "G" : "M";
    return `${speed}${unit}/${speed}${unit}`;
  }
}

const defaultSessionService = new SessionService();
export default defaultSessionService;
