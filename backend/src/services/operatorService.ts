import { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../database/db";
import defaultLogoStorage, {
  LogoStorage,
  MAX_LOGO_SIZE_BYTES,
  normalizeLogoMimeType,
} from "./logoStorage";
import defaultSubscriptionService, {
  EffectiveSubscriptionStatus,
  isLockedSubscriptionStatus,
  OperatorNotFoundError,
  SubscriptionService,
} from "./subscriptionService";
import { RouterNotFoundError } from "./routerService";

export { OperatorNotFoundError, RouterNotFoundError };

export class PlanNotFoundError extends Error {
  constructor(message = "Plan not found") {
    super(message);
    this.name = "PlanNotFoundError";
  }
}

export class InvalidLogoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidLogoError";
  }
}

export class InvalidMaxRoutersError extends Error {
  constructor(message = "maxRouters must be an integer between 1 and 1000") {
    super(message);
    this.name = "InvalidMaxRoutersError";
  }
}

export const OPERATOR_SETTINGS_SELECT = {
  id: true,
  name: true,
  slug: true,
  supportPhone: true,
  logoUrl: true,
  freeTrialEnabled: true,
  freeTrialDurationMinutes: true,
} as const;

export const PUBLIC_OPERATOR_SELECT = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  supportPhone: true,
  freeTrialEnabled: true,
  freeTrialDurationMinutes: true,
  billingExempt: true,
  subscriptionStatus: true,
  trialEndsAt: true,
  subscriptionExpiresAt: true,
  graceEndsAt: true,
} as const;

export const OPERATOR_SUMMARY_SELECT = {
  id: true,
  name: true,
  slug: true,
  billingExempt: true,
  maxRouters: true,
  subscriptionStatus: true,
  trialEndsAt: true,
  subscriptionExpiresAt: true,
  graceEndsAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface OnboardingChecklist {
  gatewayConfigured: boolean;
  routerProvisioned: boolean;
  planCreated: boolean;
  completed: boolean;
  operatorSlug?: string;
}

export interface DashboardStats {
  totalUsers: number;
  activeUsers: number;
  totalRevenue: number;
  todayRevenue: number;
  activeSessions: number;
  totalSessions: number;
}

export interface OperatorSettings {
  id: string;
  name: string;
  slug: string;
  supportPhone: string | null;
  logoUrl: string | null;
  freeTrialEnabled: boolean;
  freeTrialDurationMinutes: number;
}

export interface UpdateOperatorSettingsInput {
  name?: string;
  supportPhone?: string | null;
  freeTrialEnabled?: boolean;
  freeTrialDurationMinutes?: number;
}

export interface UploadOperatorLogoInput {
  mimeType: string;
  buffer: Buffer;
  filename?: string;
}

export interface CreatePlanInput {
  operatorId: string;
  name: string;
  description?: string | null;
  price: number;
  duration: number;
  dataLimit: string;
  speedLimit: string;
  routerId: string;
}

export interface UpdatePlanInput {
  name?: string;
  description?: string | null;
  price?: number;
  duration?: number;
  dataLimit?: string;
  speedLimit?: string;
  routerId?: string;
  isActive?: boolean;
}

export interface DatabaseHealthResult {
  status: "ok" | "error";
  message: string;
}

export interface PublicOperatorLookupInput {
  operatorId?: string;
  slug?: string;
  routerId?: string;
}

export interface ListPublicPlansInput {
  operatorId?: string;
  routerId?: string;
  router?: string;
}

export interface PublicRouterSummary {
  id: string;
  name: string;
  location: string;
}

export interface ActiveRouterMatch extends PublicRouterSummary {
  operatorId: string;
  isActive: boolean;
}

export interface PublicOperatorRecord {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  supportPhone: string | null;
  freeTrialEnabled: boolean;
  freeTrialDurationMinutes: number;
  billingExempt: boolean;
  subscriptionStatus: string;
  trialEndsAt: Date | null;
  subscriptionExpiresAt: Date | null;
  graceEndsAt: Date | null;
}

export interface PortalBootstrapInput {
  slug?: string;
  routerId?: string;
  router?: string;
}

export interface PortalBootstrapResult {
  operator: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    supportPhone: string | null;
    freeTrialEnabled: boolean;
    freeTrialDurationMinutes: number;
    subscriptionStatus: EffectiveSubscriptionStatus;
    serviceUnavailable: boolean;
  };
  routers: PublicRouterSummary[];
  plans: Awaited<ReturnType<OperatorService["listPublicPlans"]>>;
}

export interface OperatorSummaryRecord {
  id: string;
  name: string;
  slug: string;
  billingExempt: boolean;
  maxRouters: number;
  subscriptionStatus: string;
  trialEndsAt: Date | null;
  subscriptionExpiresAt: Date | null;
  graceEndsAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OperatorSummary extends OperatorSummaryRecord {
  routerCount: number;
  subscriptionStatus: EffectiveSubscriptionStatus;
  rawSubscriptionStatus: string;
  expiryDate: Date | null;
  totalPaymentVolume: number;
}

export class OperatorService {
  private readonly prisma: PrismaClient;
  private readonly subscriptionService: SubscriptionService;
  private readonly logoStorage: LogoStorage;

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    subscriptionService: SubscriptionService = defaultSubscriptionService,
    logoStorage: LogoStorage = defaultLogoStorage
  ) {
    this.prisma = prismaClient;
    this.subscriptionService = subscriptionService;
    this.logoStorage = logoStorage;
  }

  async checkDatabaseHealth(): Promise<DatabaseHealthResult> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok", message: "Connected" };
    } catch (error: unknown) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Database connection error";
      return {
        status: "error",
        message,
      };
    }
  }

  async getOnboardingChecklist(
    operatorId?: string
  ): Promise<OnboardingChecklist> {
    if (!operatorId) {
      return {
        gatewayConfigured: true,
        routerProvisioned: true,
        planCreated: true,
        completed: true,
      };
    }

    const [operator, provisionedRouterCount, activePlanCount] =
      await Promise.all([
        this.prisma.operator.findUnique({
          where: { id: operatorId },
          select: {
            slug: true,
            activePaymentProvider: true,
            encryptedPaymentConfig: true,
          },
        }),
        this.prisma.router.count({
          where: {
            operatorId,
            isActive: true,
            configuredAt: { not: null },
          },
        }),
        this.prisma.plan.count({
          where: {
            operatorId,
            isActive: true,
          },
        }),
      ]);

    const gatewayConfigured = Boolean(
      operator?.activePaymentProvider && operator?.encryptedPaymentConfig
    );
    const routerProvisioned = provisionedRouterCount > 0;
    const planCreated = activePlanCount > 0;

    return {
      gatewayConfigured,
      routerProvisioned,
      planCreated,
      completed: gatewayConfigured && routerProvisioned && planCreated,
      ...(operator?.slug ? { operatorSlug: operator.slug } : {}),
    };
  }

  async getDashboardStats(operatorId?: string): Promise<DashboardStats> {
    const tenantWhere = operatorId ? { operatorId } : {};
    const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));

    const [
      totalUsers,
      activeUsers,
      totalRevenue,
      todayRevenue,
      activeSessions,
      totalSessions,
    ] = await Promise.all([
      this.prisma.user.count({ where: { ...tenantWhere, role: "CUSTOMER" } }),
      this.prisma.user.count({
        where: { ...tenantWhere, role: "CUSTOMER", isActive: true },
      }),
      this.prisma.payment.aggregate({
        where: { ...tenantWhere, status: "COMPLETED" },
        _sum: { amount: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          ...tenantWhere,
          status: "COMPLETED",
          createdAt: { gte: startOfToday },
        },
        _sum: { amount: true },
      }),
      this.prisma.session.count({
        where: { ...tenantWhere, status: "ACTIVE" },
      }),
      this.prisma.session.count({ where: tenantWhere }),
    ]);

    return {
      totalUsers,
      activeUsers,
      totalRevenue: totalRevenue._sum.amount || 0,
      todayRevenue: todayRevenue._sum.amount || 0,
      activeSessions,
      totalSessions,
    };
  }

  async getSettings(operatorId: string): Promise<OperatorSettings> {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: OPERATOR_SETTINGS_SELECT,
    });

    if (!operator) {
      throw new OperatorNotFoundError();
    }

    return operator;
  }

  private async assertOperatorExists(operatorId: string): Promise<void> {
    const existing = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: { id: true },
    });
    if (!existing) {
      throw new OperatorNotFoundError();
    }
  }

  private async assertPlanOwnedByOperator(planId: string, operatorId?: string) {
    const existingPlan = await this.prisma.plan.findUnique({
      where: { id: planId },
    });

    if (
      !existingPlan ||
      (operatorId && existingPlan.operatorId !== operatorId)
    ) {
      throw new PlanNotFoundError();
    }

    return existingPlan;
  }

  async updateSettings(
    operatorId: string,
    input: UpdateOperatorSettingsInput
  ): Promise<OperatorSettings> {
    await this.assertOperatorExists(operatorId);

    const updateData: Prisma.OperatorUpdateInput = {};
    if (input.name !== undefined) {
      updateData.name = String(input.name).trim();
    }
    if (input.supportPhone !== undefined) {
      const trimmed =
        input.supportPhone === null ? "" : String(input.supportPhone).trim();
      updateData.supportPhone = trimmed === "" ? null : trimmed;
    }
    if (input.freeTrialEnabled !== undefined) {
      updateData.freeTrialEnabled = Boolean(input.freeTrialEnabled);
    }
    if (input.freeTrialDurationMinutes !== undefined) {
      updateData.freeTrialDurationMinutes = Number(
        input.freeTrialDurationMinutes
      );
    }

    return this.prisma.operator.update({
      where: { id: operatorId },
      data: updateData,
      select: OPERATOR_SETTINGS_SELECT,
    });
  }

  async uploadLogo(
    operatorId: string,
    input: UploadOperatorLogoInput
  ): Promise<{ logoUrl: string | null; operator: OperatorSettings }> {
    if (!input.buffer || input.buffer.length === 0) {
      throw new InvalidLogoError("Logo file is required");
    }

    const normalizedMime = normalizeLogoMimeType(input.mimeType);
    if (!normalizedMime) {
      throw new InvalidLogoError(
        "Unsupported logo format. Allowed: PNG, JPG, WebP, SVG"
      );
    }

    if (input.buffer.length > MAX_LOGO_SIZE_BYTES) {
      throw new InvalidLogoError("Logo file exceeds 1MB limit");
    }

    await this.assertOperatorExists(operatorId);

    const logoUrl = await this.logoStorage.uploadLogo({
      operatorId,
      mimeType: normalizedMime,
      buffer: input.buffer,
      filename: input.filename,
    });

    const updated = await this.prisma.operator.update({
      where: { id: operatorId },
      data: { logoUrl },
      select: OPERATOR_SETTINGS_SELECT,
    });

    return {
      logoUrl: updated.logoUrl,
      operator: updated,
    };
  }

  async listPlans(operatorId?: string) {
    return this.prisma.plan.findMany({
      where: operatorId ? { operatorId } : undefined,
      orderBy: { createdAt: "desc" },
      include: {
        router: {
          select: {
            id: true,
            name: true,
            location: true,
          },
        },
        _count: {
          select: {
            sessions: true,
            payments: true,
          },
        },
      },
    });
  }

  async createPlan(input: CreatePlanInput) {
    const targetRouter = await this.prisma.router.findUnique({
      where: { id: input.routerId },
    });

    if (!targetRouter || targetRouter.operatorId !== input.operatorId) {
      throw new RouterNotFoundError();
    }

    return this.prisma.plan.create({
      data: {
        operatorId: input.operatorId,
        name: input.name,
        description: input.description,
        price: input.price,
        duration: input.duration,
        dataLimit: input.dataLimit,
        speedLimit: input.speedLimit,
        routerId: input.routerId,
      },
    });
  }

  async updatePlan(
    planId: string,
    input: UpdatePlanInput,
    operatorId?: string
  ) {
    const existingPlan = await this.assertPlanOwnedByOperator(
      planId,
      operatorId
    );

    if (input.routerId !== undefined) {
      const targetRouter = await this.prisma.router.findUnique({
        where: { id: input.routerId },
      });

      if (
        !targetRouter ||
        targetRouter.operatorId !== existingPlan.operatorId
      ) {
        throw new RouterNotFoundError();
      }
    }

    const data: Prisma.PlanUncheckedUpdateInput = {};
    if (input.name !== undefined) {
      data.name = input.name;
    }
    if (input.description !== undefined) {
      data.description = input.description;
    }
    if (input.price !== undefined) {
      data.price = input.price;
    }
    if (input.duration !== undefined) {
      data.duration = input.duration;
    }
    if (input.dataLimit !== undefined) {
      data.dataLimit = input.dataLimit;
    }
    if (input.speedLimit !== undefined) {
      data.speedLimit = input.speedLimit;
    }
    if (input.isActive !== undefined) {
      data.isActive = input.isActive;
    }
    if (input.routerId !== undefined) {
      data.routerId = input.routerId;
    }

    return this.prisma.plan.update({
      where: { id: planId },
      data,
    });
  }

  async deactivatePlan(planId: string, operatorId?: string): Promise<void> {
    await this.assertPlanOwnedByOperator(planId, operatorId);

    await this.prisma.plan.update({
      where: { id: planId },
      data: { isActive: false },
    });
  }

  async resolveOperatorIdByRouterId(routerId: string): Promise<string | null> {
    const trimmedRouterId = routerId.trim();
    if (!trimmedRouterId) {
      return null;
    }

    const targetRouter = await this.prisma.router.findUnique({
      where: { id: trimmedRouterId },
      select: { operatorId: true },
    });
    return targetRouter ? targetRouter.operatorId : null;
  }

  async resolvePublicOperatorId(
    input: PublicOperatorLookupInput
  ): Promise<string | null> {
    const operatorId =
      typeof input.operatorId === "string" ? input.operatorId.trim() : "";
    if (operatorId) {
      return operatorId;
    }

    const slug = typeof input.slug === "string" ? input.slug.trim() : "";
    if (slug) {
      const operator = await this.prisma.operator.findUnique({
        where: { slug },
        select: { id: true },
      });
      return operator ? operator.id : null;
    }

    const routerId =
      typeof input.routerId === "string" ? input.routerId.trim() : "";
    if (routerId) {
      return this.resolveOperatorIdByRouterId(routerId);
    }

    const defaultOperator = await this.prisma.operator.findUnique({
      where: { slug: "majal" },
      select: { id: true },
    });
    return defaultOperator ? defaultOperator.id : null;
  }

  private async findMatchingActiveRouters(
    query: string,
    operatorId?: string
  ): Promise<ActiveRouterMatch[]> {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return [];
    }

    const activeRouters = await this.prisma.router.findMany({
      where: {
        isActive: true,
        ...(operatorId ? { operatorId } : {}),
      },
      select: {
        id: true,
        name: true,
        location: true,
        operatorId: true,
        isActive: true,
      },
    });

    return activeRouters.filter(
      (router) =>
        router.id.toLowerCase() === normalizedQuery ||
        router.name.toLowerCase() === normalizedQuery ||
        router.location.toLowerCase() === normalizedQuery
    );
  }

  async listPublicRouters(operatorId?: string): Promise<PublicRouterSummary[]> {
    return this.prisma.router.findMany({
      where: {
        isActive: true,
        ...(operatorId ? { operatorId } : {}),
      },
      select: {
        id: true,
        name: true,
        location: true,
      },
      orderBy: { name: "asc" },
    });
  }

  async listPublicPlans(input: ListPublicPlansInput) {
    const where: Prisma.PlanWhereInput = {
      isActive: true,
      ...(input.operatorId ? { operatorId: input.operatorId } : {}),
    };

    const exactRouterId =
      typeof input.routerId === "string" ? input.routerId.trim() : "";
    const fuzzyRouter =
      typeof input.router === "string" ? input.router.trim() : "";

    if (exactRouterId) {
      where.routerId = exactRouterId;
    } else if (fuzzyRouter) {
      const matched = await this.findMatchingActiveRouters(
        fuzzyRouter,
        input.operatorId
      );
      if (matched.length === 0) {
        return [];
      }
      where.routerId = { in: matched.map((router) => router.id) };
    }

    return this.prisma.plan.findMany({
      where,
      orderBy: { price: "asc" },
      include: {
        router: {
          select: {
            id: true,
            name: true,
            location: true,
          },
        },
      },
    });
  }

  private async resolveBootstrapOperator(
    input: PortalBootstrapInput
  ): Promise<PublicOperatorRecord> {
    const rawSlug =
      typeof input.slug === "string" ? input.slug.trim().toLowerCase() : "";
    const rawRouterId =
      typeof input.routerId === "string" && input.routerId.trim() !== ""
        ? input.routerId.trim()
        : typeof input.router === "string"
          ? input.router.trim()
          : "";

    if (rawSlug) {
      const operator = await this.prisma.operator.findUnique({
        where: { slug: rawSlug },
        select: PUBLIC_OPERATOR_SELECT,
      });
      if (!operator) {
        throw new OperatorNotFoundError("Portal not found");
      }
      return operator;
    }

    if (rawRouterId) {
      let targetRouter: {
        id: string;
        operatorId: string;
        isActive: boolean;
      } | null = await this.prisma.router.findUnique({
        where: { id: rawRouterId },
        select: { id: true, operatorId: true, isActive: true },
      });

      if (!targetRouter) {
        const matched = await this.findMatchingActiveRouters(rawRouterId);
        targetRouter = matched[0] ?? null;
      }

      if (!targetRouter || !targetRouter.isActive) {
        throw new RouterNotFoundError("Router not found");
      }

      const operator = await this.prisma.operator.findUnique({
        where: { id: targetRouter.operatorId },
        select: PUBLIC_OPERATOR_SELECT,
      });
      if (!operator) {
        throw new OperatorNotFoundError("Portal not found");
      }
      return operator;
    }

    throw new OperatorNotFoundError("Portal not found");
  }

  async getPortalBootstrap(
    input: PortalBootstrapInput
  ): Promise<PortalBootstrapResult> {
    const operator = await this.resolveBootstrapOperator(input);

    const [routers, plans] = await Promise.all([
      this.listPublicRouters(operator.id),
      this.listPublicPlans({ operatorId: operator.id }),
    ]);

    const subscriptionStatus =
      this.subscriptionService.evaluateStatus(operator);
    const serviceUnavailable = isLockedSubscriptionStatus(subscriptionStatus);

    return {
      operator: {
        id: operator.id,
        name: operator.name,
        slug: operator.slug,
        logoUrl: operator.logoUrl,
        supportPhone: operator.supportPhone,
        freeTrialEnabled: operator.freeTrialEnabled,
        freeTrialDurationMinutes: operator.freeTrialDurationMinutes,
        subscriptionStatus,
        serviceUnavailable,
      },
      routers,
      plans,
    };
  }

  private async buildOperatorSummary(
    operator: OperatorSummaryRecord
  ): Promise<OperatorSummary> {
    const [routerCount, paymentAgg] = await Promise.all([
      this.prisma.router.count({ where: { operatorId: operator.id } }),
      this.prisma.payment.aggregate({
        where: { operatorId: operator.id, status: "COMPLETED" },
        _sum: { amount: true },
      }),
    ]);

    const effectiveStatus = this.subscriptionService.evaluateStatus(operator);
    const expiryDate =
      operator.subscriptionExpiresAt ?? operator.trialEndsAt ?? null;

    return {
      id: operator.id,
      name: operator.name,
      slug: operator.slug,
      billingExempt: operator.billingExempt,
      maxRouters: operator.maxRouters,
      routerCount,
      subscriptionStatus: effectiveStatus,
      rawSubscriptionStatus: operator.subscriptionStatus,
      trialEndsAt: operator.trialEndsAt,
      subscriptionExpiresAt: operator.subscriptionExpiresAt,
      graceEndsAt: operator.graceEndsAt,
      expiryDate,
      totalPaymentVolume: Number(paymentAgg._sum.amount ?? 0),
      createdAt: operator.createdAt,
      updatedAt: operator.updatedAt,
    };
  }

  async listOperatorSummaries(): Promise<OperatorSummary[]> {
    const operators = await this.prisma.operator.findMany({
      orderBy: { createdAt: "asc" },
      select: OPERATOR_SUMMARY_SELECT,
    });

    return Promise.all(
      operators.map((operator) => this.buildOperatorSummary(operator))
    );
  }

  async setBillingExempt(
    operatorId: string,
    billingExempt?: boolean
  ): Promise<OperatorSummary> {
    const existing = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: { id: true, billingExempt: true },
    });
    if (!existing) {
      throw new OperatorNotFoundError();
    }

    const nextBillingExempt =
      typeof billingExempt === "boolean"
        ? billingExempt
        : !existing.billingExempt;

    const updated = await this.prisma.operator.update({
      where: { id: existing.id },
      data: { billingExempt: nextBillingExempt },
      select: OPERATOR_SUMMARY_SELECT,
    });

    return this.buildOperatorSummary(updated);
  }

  async updateMaxRouters(
    operatorId: string,
    maxRouters: number
  ): Promise<OperatorSummary> {
    if (!Number.isInteger(maxRouters) || maxRouters < 1 || maxRouters > 1000) {
      throw new InvalidMaxRoutersError();
    }

    await this.assertOperatorExists(operatorId);

    const updated = await this.prisma.operator.update({
      where: { id: operatorId },
      data: { maxRouters },
      select: OPERATOR_SUMMARY_SELECT,
    });

    return this.buildOperatorSummary(updated);
  }

  async grantSubscriptionDays(
    operatorId: string,
    days: number
  ): Promise<OperatorSummary> {
    const updated = await this.subscriptionService.grantDays(operatorId, days);
    return this.buildOperatorSummary(updated);
  }

  async suspendOperator(operatorId: string): Promise<OperatorSummary> {
    const updated = await this.subscriptionService.suspendOperator(operatorId);
    return this.buildOperatorSummary(updated);
  }

  async unsuspendOperator(operatorId: string): Promise<OperatorSummary> {
    const updated =
      await this.subscriptionService.unsuspendOperator(operatorId);
    return this.buildOperatorSummary(updated);
  }
}
