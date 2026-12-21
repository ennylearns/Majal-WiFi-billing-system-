import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../database/db";
import defaultSessionService, {
  SessionService,
  isValidMac,
  normalizeValidMac,
} from "./sessionService";
import defaultSubscriptionService, {
  OperatorSubscriptionLockedError,
  SubscriptionService,
  isLockedSubscriptionStatus,
} from "./subscriptionService";

export const VOUCHER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const VOUCHER_CODE_LENGTH = 4;
export const MIN_BATCH_QUANTITY = 1;
export const MAX_BATCH_QUANTITY = 1000;
const MAX_GENERATION_ATTEMPTS_PER_CODE = 50;
const MAX_TRANSACTION_RETRIES = 3;

export type VoucherStoredStatus = "UNUSED" | "REDEEMED";
export type VoucherEffectiveStatus = "UNUSED" | "REDEEMED" | "EXPIRED";

export class VoucherError extends Error {
  public readonly httpStatus: number;
  public readonly code?: string;

  constructor(message: string, httpStatus: number, code?: string) {
    super(message);
    this.name = "VoucherError";
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

export class VoucherValidationError extends VoucherError {
  constructor(message: string) {
    super(message, 400);
    this.name = "VoucherValidationError";
  }
}

export class VoucherPlanNotFoundError extends VoucherError {
  constructor(message = "Plan not found or inactive") {
    super(message, 404, "PLAN_NOT_FOUND");
    this.name = "VoucherPlanNotFoundError";
  }
}

export class VoucherRouterNotFoundError extends VoucherError {
  constructor(message = "Router not found or inactive") {
    super(message, 404, "ROUTER_NOT_FOUND");
    this.name = "VoucherRouterNotFoundError";
  }
}

export class VoucherCodeExhaustedError extends VoucherError {
  constructor(message = "Unable to generate unique voucher codes") {
    super(message, 409, "VOUCHER_CODE_EXHAUSTED");
    this.name = "VoucherCodeExhaustedError";
  }
}

export class VoucherNotFoundError extends VoucherError {
  constructor(message = "Voucher code not found") {
    super(message, 404, "VOUCHER_NOT_FOUND");
    this.name = "VoucherNotFoundError";
  }
}

export class VoucherBatchNotFoundError extends VoucherError {
  constructor(message = "Voucher batch not found") {
    super(message, 404, "VOUCHER_BATCH_NOT_FOUND");
    this.name = "VoucherBatchNotFoundError";
  }
}

export class VoucherRedeemedDeleteError extends VoucherError {
  constructor(message = "Redeemed vouchers cannot be deleted") {
    super(message, 409, "VOUCHER_REDEEMED_DELETE");
    this.name = "VoucherRedeemedDeleteError";
  }
}

export class VoucherRouterMismatchError extends VoucherError {
  constructor(message = "This voucher is not valid for this router") {
    super(message, 400, "VOUCHER_ROUTER_MISMATCH");
    this.name = "VoucherRouterMismatchError";
  }
}

export class VoucherExpiredError extends VoucherError {
  constructor(message = "This voucher has expired") {
    super(message, 400, "VOUCHER_EXPIRED");
    this.name = "VoucherExpiredError";
  }
}

export class VoucherAlreadyRedeemedError extends VoucherError {
  constructor(message = "This voucher has already been redeemed") {
    super(message, 409, "VOUCHER_ALREADY_REDEEMED");
    this.name = "VoucherAlreadyRedeemedError";
  }
}

export class VoucherSessionExpiredError extends VoucherError {
  constructor(message = "This voucher session has expired") {
    super(message, 410, "VOUCHER_SESSION_EXPIRED");
    this.name = "VoucherSessionExpiredError";
  }
}

export class VoucherSessionTerminatedError extends VoucherError {
  constructor(
    message = "This voucher session has been terminated by the operator"
  ) {
    super(message, 410, "VOUCHER_SESSION_TERMINATED");
    this.name = "VoucherSessionTerminatedError";
  }
}

export interface VoucherServiceOptions {
  now?: () => Date;
  generateCode?: () => string;
  sessionService?: SessionService;
  subscriptionService?: SubscriptionService;
}

export interface RedeemVoucherInput {
  routerId: string;
  code: string;
  macAddress?: string | null;
  ipAddress?: string | null;
  slug?: string | null;
}

export interface RedeemVoucherResult {
  sessionToken: string;
  plan: VoucherPlanSummary;
  startTime: Date;
  endTime: Date | null;
  voucherCode: string;
  transferred: boolean;
}

export interface GenerateVoucherBatchInput {
  planId: string;
  routerId?: string | null;
  quantity: number;
  expiresAt?: string | Date | null;
}

export interface ListVouchersFilters {
  status?: "ALL" | "USED" | VoucherEffectiveStatus;
  planId?: string;
  batchId?: string;
  search?: string;
  sort?: "newest" | "oldest" | "code_asc";
  page?: number;
  limit?: number;
}

export interface VoucherPlanSummary {
  id: string;
  name: string;
  price: number;
  duration: number;
  dataLimit: string;
  speedLimit: string;
}

export interface VoucherRouterSummary {
  id: string;
  name: string;
  location: string;
}

export interface VoucherRecordDTO {
  id: string;
  operatorId: string;
  batchId: string;
  planId: string;
  routerId: string;
  code: string;
  status: VoucherStoredStatus;
  effectiveStatus: VoucherEffectiveStatus;
  expiresAt: Date | null;
  redeemedAt: Date | null;
  sessionId: string | null;
  createdAt: Date;
  plan?: VoucherPlanSummary;
  router?: VoucherRouterSummary;
}

export interface VoucherBatchSummaryDTO {
  id: string;
  operatorId: string;
  planId: string;
  routerId: string;
  quantity: number;
  expiresAt: Date | null;
  createdAt: Date;
  plan?: VoucherPlanSummary;
  router?: VoucherRouterSummary;
  totalCount: number;
  unusedCount: number;
  redeemedCount: number;
  expiredCount: number;
}

export interface GeneratedVoucherBatchResult {
  batch: {
    id: string;
    operatorId: string;
    planId: string;
    routerId: string;
    quantity: number;
    expiresAt: Date | null;
    createdAt: Date;
    plan: VoucherPlanSummary;
    router: VoucherRouterSummary;
  };
  vouchers: VoucherRecordDTO[];
}

export interface VoucherSummaryKPIs {
  totalGenerated: number;
  totalBatches: number;
  unusedCount: number;
  unusedValue: number;
  redeemedCount: number;
  redeemedPercentage: number;
  soldValue: number;
}

export interface VoucherStockByPlanItem {
  planId: string;
  planName: string;
  planPrice: number;
  total: number;
  unused: number;
  redeemed: number;
  expired: number;
}

export interface ListVouchersResult {
  vouchers: VoucherRecordDTO[];
  summary: VoucherSummaryKPIs;
  stockByPlan: VoucherStockByPlanItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface DeleteVouchersResult {
  deletedCount: number;
  deletedBatchIds: string[];
}

export interface DeleteUnusedBatchVouchersResult {
  deletedCount: number;
  remainingCount: number;
  batchDeleted: boolean;
}

export function generateVoucherCode(): string {
  const bytes = crypto.randomBytes(VOUCHER_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < VOUCHER_CODE_LENGTH; i++) {
    code += VOUCHER_CODE_ALPHABET[bytes[i] % VOUCHER_CODE_ALPHABET.length];
  }
  return code;
}

export function deriveVoucherEffectiveStatus(
  status: string,
  expiresAt: Date | null | undefined,
  now: Date
): VoucherEffectiveStatus {
  if (status === "REDEEMED") {
    return "REDEEMED";
  }
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    return "EXPIRED";
  }
  return "UNUSED";
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: string; message?: string };
  return (
    err.code === "P2002" ||
    (typeof err.message === "string" &&
      err.message.includes("Unique constraint failed"))
  );
}

export class VoucherService {
  private readonly prisma: PrismaClient;
  private readonly now: () => Date;
  private readonly generateCode: () => string;
  private readonly sessionService: SessionService;
  private readonly subscriptionService: SubscriptionService;
  private readonly inFlightRedemptions = new Map<string, Promise<void>>();

  constructor(
    prisma: PrismaClient = defaultPrisma,
    options: VoucherServiceOptions = {}
  ) {
    this.prisma = prisma;
    this.now = options.now ?? (() => new Date());
    this.generateCode = options.generateCode ?? generateVoucherCode;
    this.subscriptionService =
      options.subscriptionService ??
      (prisma === defaultPrisma
        ? defaultSubscriptionService
        : new SubscriptionService(prisma));
    this.sessionService =
      options.sessionService ??
      (prisma === defaultPrisma
        ? defaultSessionService
        : new SessionService(prisma, undefined, this.subscriptionService));
  }

  async generateBatch(
    operatorId: string,
    input: GenerateVoucherBatchInput
  ): Promise<GeneratedVoucherBatchResult> {
    const currentTime = this.now();
    const { quantity, planId, parsedExpiresAt, requestedRouterId } =
      this.validateBatchInput(input, currentTime);
    const { planSummary, routerSummary } = await this.resolveBatchTargets(
      operatorId,
      planId,
      requestedRouterId
    );

    for (let attempt = 0; attempt < MAX_TRANSACTION_RETRIES; attempt++) {
      try {
        return await this.createBatchTransaction(
          operatorId,
          planSummary,
          routerSummary,
          quantity,
          parsedExpiresAt
        );
      } catch (error) {
        if (
          isUniqueConstraintError(error) &&
          attempt < MAX_TRANSACTION_RETRIES - 1
        ) {
          continue;
        }
        throw error;
      }
    }

    throw new VoucherCodeExhaustedError();
  }

  private validateBatchInput(
    input: GenerateVoucherBatchInput,
    currentTime: Date
  ): {
    quantity: number;
    planId: string;
    parsedExpiresAt: Date | null;
    requestedRouterId: string | null;
  } {
    const quantity = Number(input.quantity);
    if (
      !Number.isInteger(quantity) ||
      quantity < MIN_BATCH_QUANTITY ||
      quantity > MAX_BATCH_QUANTITY
    ) {
      throw new VoucherValidationError(
        `Quantity must be an integer between ${MIN_BATCH_QUANTITY} and ${MAX_BATCH_QUANTITY}`
      );
    }

    const planId = typeof input.planId === "string" ? input.planId.trim() : "";
    if (!planId) {
      throw new VoucherValidationError("planId is required");
    }

    const parsedExpiresAt = this.parseExpiresAt(input.expiresAt, currentTime);
    const requestedRouterId =
      typeof input.routerId === "string" && input.routerId.trim() !== ""
        ? input.routerId.trim()
        : null;

    return { quantity, planId, parsedExpiresAt, requestedRouterId };
  }

  private async resolveBatchTargets(
    operatorId: string,
    planId: string,
    requestedRouterId: string | null
  ): Promise<{
    planSummary: VoucherPlanSummary;
    routerSummary: VoucherRouterSummary;
  }> {
    const plan = await this.prisma.plan.findFirst({
      where: { id: planId, operatorId, isActive: true },
      select: {
        id: true,
        name: true,
        price: true,
        duration: true,
        dataLimit: true,
        speedLimit: true,
        routerId: true,
      },
    });

    if (!plan) {
      throw new VoucherPlanNotFoundError();
    }

    let effectiveRouterId: string;
    if (plan.routerId) {
      if (requestedRouterId && requestedRouterId !== plan.routerId) {
        throw new VoucherValidationError(
          "Selected router does not match the plan's assigned router"
        );
      }
      effectiveRouterId = plan.routerId;
    } else {
      if (!requestedRouterId) {
        throw new VoucherValidationError(
          "routerId is required for global plans"
        );
      }
      effectiveRouterId = requestedRouterId;
    }

    const router = await this.prisma.router.findFirst({
      where: { id: effectiveRouterId, operatorId, isActive: true },
      select: {
        id: true,
        name: true,
        location: true,
      },
    });

    if (!router) {
      throw new VoucherRouterNotFoundError();
    }

    return {
      planSummary: {
        id: plan.id,
        name: plan.name,
        price: plan.price,
        duration: plan.duration,
        dataLimit: plan.dataLimit,
        speedLimit: plan.speedLimit,
      },
      routerSummary: {
        id: router.id,
        name: router.name,
        location: router.location,
      },
    };
  }

  private async createBatchTransaction(
    operatorId: string,
    planSummary: VoucherPlanSummary,
    routerSummary: VoucherRouterSummary,
    quantity: number,
    parsedExpiresAt: Date | null
  ): Promise<GeneratedVoucherBatchResult> {
    return this.prisma.$transaction(async (tx) => {
      const existingRows = await tx.voucher.findMany({
        where: { operatorId },
        select: { code: true },
      });
      const existingCodes = new Set(existingRows.map((row) => row.code));
      const codes = this.allocateUniqueCodes(quantity, existingCodes);

      const batch = await tx.voucherBatch.create({
        data: {
          operatorId,
          planId: planSummary.id,
          routerId: routerSummary.id,
          quantity,
          expiresAt: parsedExpiresAt,
        },
      });

      await tx.voucher.createMany({
        data: codes.map((code) => ({
          operatorId,
          batchId: batch.id,
          planId: planSummary.id,
          routerId: routerSummary.id,
          code,
          status: "UNUSED",
          expiresAt: parsedExpiresAt,
        })),
      });

      const createdVouchers = await tx.voucher.findMany({
        where: { batchId: batch.id, operatorId },
        orderBy: { code: "asc" },
      });

      const nowAfterCreate = this.now();
      return {
        batch: {
          id: batch.id,
          operatorId: batch.operatorId,
          planId: batch.planId,
          routerId: batch.routerId,
          quantity: batch.quantity,
          expiresAt: batch.expiresAt,
          createdAt: batch.createdAt,
          plan: planSummary,
          router: routerSummary,
        },
        vouchers: createdVouchers.map((voucher) =>
          this.toVoucherRecordDTO(
            voucher,
            nowAfterCreate,
            planSummary,
            routerSummary
          )
        ),
      };
    });
  }

  private toVoucherRecordDTO(
    voucher: {
      id: string;
      operatorId: string;
      batchId: string;
      planId: string;
      routerId: string;
      code: string;
      status: string;
      expiresAt: Date | null;
      redeemedAt: Date | null;
      sessionId: string | null;
      createdAt: Date;
    },
    now: Date,
    plan?: VoucherPlanSummary,
    router?: VoucherRouterSummary
  ): VoucherRecordDTO {
    return {
      id: voucher.id,
      operatorId: voucher.operatorId,
      batchId: voucher.batchId,
      planId: voucher.planId,
      routerId: voucher.routerId,
      code: voucher.code,
      status: voucher.status as VoucherStoredStatus,
      effectiveStatus: deriveVoucherEffectiveStatus(
        voucher.status,
        voucher.expiresAt,
        now
      ),
      expiresAt: voucher.expiresAt,
      redeemedAt: voucher.redeemedAt,
      sessionId: voucher.sessionId,
      createdAt: voucher.createdAt,
      plan,
      router,
    };
  }

  async listVouchers(
    operatorId: string,
    filters: ListVouchersFilters = {}
  ): Promise<ListVouchersResult> {
    const currentTime = this.now();
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(
      MAX_BATCH_QUANTITY,
      Math.max(1, Number(filters.limit) || 50)
    );

    const where: Record<string, unknown> = { operatorId };
    if (filters.planId) {
      where.planId = filters.planId;
    }
    if (filters.batchId) {
      where.batchId = filters.batchId;
    }
    if (filters.search && filters.search.trim() !== "") {
      where.code = {
        contains: filters.search.trim().toUpperCase(),
        mode: "insensitive",
      };
    }

    const orderBy =
      filters.sort === "oldest"
        ? { createdAt: "asc" as const }
        : filters.sort === "code_asc"
          ? { code: "asc" as const }
          : { createdAt: "desc" as const };

    const [rows, allOperatorVouchers, totalBatches] = await Promise.all([
      this.prisma.voucher.findMany({
        where,
        orderBy,
        include: {
          plan: {
            select: {
              id: true,
              name: true,
              price: true,
              duration: true,
              dataLimit: true,
              speedLimit: true,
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
      }),
      this.prisma.voucher.findMany({
        where: { operatorId },
        include: {
          plan: {
            select: {
              id: true,
              name: true,
              price: true,
            },
          },
        },
      }),
      this.prisma.voucherBatch.count({
        where: { operatorId },
      }),
    ]);

    const { summary, stockByPlan } = this.computeInventoryMetrics(
      allOperatorVouchers,
      totalBatches,
      currentTime
    );

    const mapped: VoucherRecordDTO[] = rows.map((voucher) =>
      this.toVoucherRecordDTO(
        voucher,
        currentTime,
        voucher.plan ?? undefined,
        voucher.router ?? undefined
      )
    );

    const normalizedStatus =
      filters.status === "USED" ? "REDEEMED" : filters.status;
    const filtered =
      normalizedStatus && normalizedStatus !== "ALL"
        ? mapped.filter((v) => v.effectiveStatus === normalizedStatus)
        : mapped;

    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    const paged = filtered.slice(start, start + limit);

    return {
      vouchers: paged,
      summary,
      stockByPlan,
      pagination: {
        page,
        limit,
        total,
        pages,
      },
    };
  }

  private computeInventoryMetrics(
    vouchers: Array<{
      planId: string;
      status: string;
      expiresAt: Date | null;
      plan?: { id: string; name: string; price: number } | null;
    }>,
    totalBatches: number,
    now: Date
  ): {
    summary: VoucherSummaryKPIs;
    stockByPlan: VoucherStockByPlanItem[];
  } {
    let unusedCount = 0;
    let unusedValue = 0;
    let redeemedCount = 0;
    let soldValue = 0;

    const planMap = new Map<string, VoucherStockByPlanItem>();

    for (const voucher of vouchers) {
      const effective = deriveVoucherEffectiveStatus(
        voucher.status,
        voucher.expiresAt,
        now
      );
      const planPrice = voucher.plan?.price ?? 0;
      const planName = voucher.plan?.name ?? "Unknown Plan";

      let bucket = planMap.get(voucher.planId);
      if (!bucket) {
        bucket = {
          planId: voucher.planId,
          planName,
          planPrice,
          total: 0,
          unused: 0,
          redeemed: 0,
          expired: 0,
        };
        planMap.set(voucher.planId, bucket);
      }

      bucket.total++;
      if (effective === "REDEEMED") {
        redeemedCount++;
        soldValue += planPrice;
        bucket.redeemed++;
      } else if (effective === "EXPIRED") {
        bucket.expired++;
      } else {
        unusedCount++;
        unusedValue += planPrice;
        bucket.unused++;
      }
    }

    const totalGenerated = vouchers.length;
    const redeemedPercentage =
      totalGenerated === 0
        ? 0
        : Math.round((redeemedCount / totalGenerated) * 1000) / 10;

    const stockByPlan = Array.from(planMap.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.planName.localeCompare(b.planName);
    });

    return {
      summary: {
        totalGenerated,
        totalBatches,
        unusedCount,
        unusedValue,
        redeemedCount,
        redeemedPercentage,
        soldValue,
      },
      stockByPlan,
    };
  }

  async listBatches(operatorId: string): Promise<VoucherBatchSummaryDTO[]> {
    const currentTime = this.now();
    const batches = await this.prisma.voucherBatch.findMany({
      where: { operatorId },
      orderBy: { createdAt: "desc" },
      include: {
        plan: {
          select: {
            id: true,
            name: true,
            price: true,
            duration: true,
            dataLimit: true,
            speedLimit: true,
          },
        },
        router: {
          select: {
            id: true,
            name: true,
            location: true,
          },
        },
        vouchers: {
          select: {
            status: true,
            expiresAt: true,
          },
        },
      },
    });

    return batches.map((batch) => {
      let unusedCount = 0;
      let redeemedCount = 0;
      let expiredCount = 0;

      for (const voucher of batch.vouchers) {
        const effective = deriveVoucherEffectiveStatus(
          voucher.status,
          voucher.expiresAt,
          currentTime
        );
        if (effective === "REDEEMED") {
          redeemedCount++;
        } else if (effective === "EXPIRED") {
          expiredCount++;
        } else {
          unusedCount++;
        }
      }

      return {
        id: batch.id,
        operatorId: batch.operatorId,
        planId: batch.planId,
        routerId: batch.routerId,
        quantity: batch.quantity,
        expiresAt: batch.expiresAt,
        createdAt: batch.createdAt,
        plan: batch.plan ?? undefined,
        router: batch.router ?? undefined,
        totalCount: batch.vouchers.length,
        unusedCount,
        redeemedCount,
        expiredCount,
      };
    });
  }

  async deleteUnusedVoucher(
    operatorId: string,
    voucherId: string
  ): Promise<DeleteVouchersResult> {
    const trimmedId = typeof voucherId === "string" ? voucherId.trim() : "";
    if (!trimmedId) {
      throw new VoucherValidationError("voucherId is required");
    }
    return this.deleteUnusedVouchers(operatorId, [trimmedId]);
  }

  async deleteUnusedVouchers(
    operatorId: string,
    voucherIds: string[]
  ): Promise<DeleteVouchersResult> {
    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(voucherIds) ? voucherIds : [])
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter((id) => id.length > 0)
      )
    );

    if (uniqueIds.length === 0) {
      throw new VoucherValidationError("At least one voucher ID is required");
    }

    return this.prisma.$transaction(async (tx) => {
      const vouchers = await tx.voucher.findMany({
        where: { id: { in: uniqueIds }, operatorId },
        select: { id: true, status: true, batchId: true },
      });

      if (vouchers.length !== uniqueIds.length) {
        throw new VoucherNotFoundError();
      }

      if (vouchers.some((voucher) => voucher.status === "REDEEMED")) {
        throw new VoucherRedeemedDeleteError();
      }

      const deleted = await tx.voucher.deleteMany({
        where: { id: { in: uniqueIds }, operatorId, status: "UNUSED" },
      });

      if (deleted.count < uniqueIds.length) {
        throw new VoucherRedeemedDeleteError();
      }

      const affectedBatchIds = Array.from(
        new Set(vouchers.map((voucher) => voucher.batchId))
      );
      const deletedBatchIds: string[] = [];

      for (const batchId of affectedBatchIds) {
        const remaining = await tx.voucher.count({
          where: { batchId, operatorId },
        });
        if (remaining === 0) {
          await tx.voucherBatch.delete({ where: { id: batchId } });
          deletedBatchIds.push(batchId);
        }
      }

      return {
        deletedCount: deleted.count,
        deletedBatchIds,
      };
    });
  }

  async deleteUnusedBatchVouchers(
    operatorId: string,
    batchId: string
  ): Promise<DeleteUnusedBatchVouchersResult> {
    const trimmedBatchId = typeof batchId === "string" ? batchId.trim() : "";
    if (!trimmedBatchId) {
      throw new VoucherValidationError("batchId is required");
    }

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.voucherBatch.findFirst({
        where: { id: trimmedBatchId, operatorId },
        select: { id: true },
      });

      if (!batch) {
        throw new VoucherBatchNotFoundError();
      }

      const deleteResult = await tx.voucher.deleteMany({
        where: { batchId: trimmedBatchId, operatorId, status: "UNUSED" },
      });

      const remainingCount = await tx.voucher.count({
        where: { batchId: trimmedBatchId, operatorId },
      });

      let batchDeleted = false;
      if (remainingCount === 0) {
        await tx.voucherBatch.delete({ where: { id: trimmedBatchId } });
        batchDeleted = true;
      }

      return {
        deletedCount: deleteResult.count,
        remainingCount,
        batchDeleted,
      };
    });
  }

  async redeemVoucher(input: RedeemVoucherInput): Promise<RedeemVoucherResult> {
    const { normalizedCode, routerId, rawMac, normalizedSlug } =
      this.validateRedeemInput(input);
    const { router, operator } = await this.resolveRedemptionContext(
      routerId,
      normalizedSlug
    );
    const lockKey = `${operator.id}:${normalizedCode}`;

    return this.withVoucherRedemptionLock(lockKey, async () => {
      const voucher = await this.prisma.voucher.findUnique({
        where: {
          operatorId_code: {
            operatorId: operator.id,
            code: normalizedCode,
          },
        },
        include: {
          plan: {
            select: {
              id: true,
              name: true,
              price: true,
              duration: true,
              dataLimit: true,
              speedLimit: true,
              isActive: true,
            },
          },
        },
      });

      if (!voucher) {
        throw new VoucherNotFoundError();
      }

      if (voucher.routerId !== router.id) {
        throw new VoucherRouterMismatchError();
      }

      const currentTime = this.now();

      if (voucher.status === "REDEEMED") {
        return this.handoverRedeemedVoucher(
          voucher,
          router.id,
          rawMac,
          input.ipAddress ?? null,
          currentTime
        );
      }

      return this.redeemUnusedVoucher(
        voucher,
        operator,
        router.id,
        rawMac,
        input.ipAddress ?? null,
        currentTime
      );
    });
  }

  private async withVoucherRedemptionLock<T>(
    lockKey: string,
    task: () => Promise<T>
  ): Promise<T> {
    const previous = this.inFlightRedemptions.get(lockKey) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.inFlightRedemptions.set(lockKey, chained);

    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.inFlightRedemptions.get(lockKey) === chained) {
        this.inFlightRedemptions.delete(lockKey);
      }
    }
  }

  private validateRedeemInput(input: RedeemVoucherInput): {
    normalizedCode: string;
    routerId: string;
    rawMac: string;
    normalizedSlug: string;
  } {
    const normalizedCode =
      typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
    if (!normalizedCode) {
      throw new VoucherValidationError("Voucher code is required");
    }

    const routerId =
      typeof input.routerId === "string" ? input.routerId.trim() : "";
    if (!routerId) {
      throw new VoucherValidationError("routerId is required");
    }

    const rawMac =
      typeof input.macAddress === "string" ? input.macAddress.trim() : "";
    if (rawMac && !isValidMac(rawMac)) {
      throw new VoucherValidationError("Valid macAddress is required");
    }

    const normalizedSlug =
      typeof input.slug === "string" ? input.slug.trim().toLowerCase() : "";

    return { normalizedCode, routerId, rawMac, normalizedSlug };
  }

  private async resolveRedemptionContext(
    routerId: string,
    normalizedSlug: string
  ) {
    const router = await this.prisma.router.findUnique({
      where: { id: routerId },
      select: {
        id: true,
        operatorId: true,
        isActive: true,
      },
    });

    if (!router || !router.isActive) {
      throw new VoucherRouterNotFoundError();
    }

    const operator = await this.prisma.operator.findUnique({
      where: { id: router.operatorId },
      select: {
        id: true,
        slug: true,
        billingExempt: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        subscriptionExpiresAt: true,
        graceEndsAt: true,
      },
    });

    if (!operator) {
      throw new VoucherRouterNotFoundError();
    }

    if (normalizedSlug && operator.slug.toLowerCase() !== normalizedSlug) {
      throw new VoucherRouterMismatchError(
        "This voucher is not valid for this portal"
      );
    }

    return { router, operator };
  }

  private async handoverRedeemedVoucher(
    voucher: {
      code: string;
      sessionId: string | null;
      plan: (VoucherPlanSummary & { isActive: boolean }) | null;
    },
    routerId: string,
    rawMac: string,
    ipAddress: string | null,
    currentTime: Date
  ): Promise<RedeemVoucherResult> {
    if (!voucher.sessionId) {
      throw new VoucherAlreadyRedeemedError();
    }

    const linkedSession = await this.prisma.session.findUnique({
      where: { id: voucher.sessionId },
    });

    if (!linkedSession) {
      throw new VoucherAlreadyRedeemedError();
    }

    if (linkedSession.status === "TERMINATED") {
      throw new VoucherSessionTerminatedError();
    }

    if (
      linkedSession.status === "EXPIRED" ||
      (linkedSession.endTime &&
        linkedSession.endTime.getTime() <= currentTime.getTime())
    ) {
      throw new VoucherSessionExpiredError();
    }

    if (!voucher.plan) {
      throw new VoucherPlanNotFoundError();
    }

    if (normalizeValidMac(linkedSession.macAddress) && !rawMac) {
      throw new VoucherValidationError(
        "Valid macAddress is required to transfer or resume this voucher session"
      );
    }

    const { session, transferred } =
      await this.sessionService.handoverVoucherSession({
        sessionId: linkedSession.id,
        routerId,
        macAddress: rawMac || null,
        ipAddress,
        now: currentTime,
      });

    return this.buildRedeemResult(
      session,
      voucher.plan,
      voucher.code,
      transferred
    );
  }

  private async redeemUnusedVoucher(
    voucher: {
      id: string;
      code: string;
      planId: string;
      status: string;
      expiresAt: Date | null;
      plan: (VoucherPlanSummary & { isActive: boolean }) | null;
    },
    operator: {
      id: string;
      billingExempt: boolean;
      subscriptionStatus: string;
      trialEndsAt: Date | null;
      subscriptionExpiresAt: Date | null;
      graceEndsAt: Date | null;
    },
    routerId: string,
    rawMac: string,
    ipAddress: string | null,
    currentTime: Date
  ): Promise<RedeemVoucherResult> {
    const effectiveStatus = deriveVoucherEffectiveStatus(
      voucher.status,
      voucher.expiresAt,
      currentTime
    );

    if (effectiveStatus === "EXPIRED") {
      throw new VoucherExpiredError();
    }

    const subscriptionStatus = this.subscriptionService.evaluateStatus(
      operator,
      currentTime
    );
    if (isLockedSubscriptionStatus(subscriptionStatus)) {
      throw new OperatorSubscriptionLockedError(
        "Service temporarily unavailable"
      );
    }

    if (!voucher.plan || !voucher.plan.isActive) {
      throw new VoucherPlanNotFoundError();
    }

    const { session, outcome } =
      await this.sessionService.activateVoucherSession({
        operatorId: operator.id,
        planId: voucher.planId,
        routerId,
        macAddress: rawMac || null,
        ipAddress,
        now: currentTime,
      });

    const claimResult = await this.prisma.voucher.updateMany({
      where: { id: voucher.id, status: "UNUSED" },
      data: {
        status: "REDEEMED",
        redeemedAt: currentTime,
        sessionId: session.id,
      },
    });

    if (claimResult.count !== 1) {
      if (outcome === "created") {
        await this.sessionService.terminateSession(session.id, operator.id);
      }
      throw new VoucherAlreadyRedeemedError();
    }

    return this.buildRedeemResult(session, voucher.plan, voucher.code, false);
  }

  private buildRedeemResult(
    session: { sessionToken: string; startTime: Date; endTime: Date | null },
    plan: VoucherPlanSummary,
    voucherCode: string,
    transferred: boolean
  ): RedeemVoucherResult {
    return {
      sessionToken: session.sessionToken,
      plan: {
        id: plan.id,
        name: plan.name,
        price: plan.price,
        duration: plan.duration,
        dataLimit: plan.dataLimit,
        speedLimit: plan.speedLimit,
      },
      startTime: session.startTime,
      endTime: session.endTime,
      voucherCode,
      transferred,
    };
  }

  private parseExpiresAt(
    raw: string | Date | null | undefined,
    now: Date
  ): Date | null {
    if (raw === undefined || raw === null || raw === "") {
      return null;
    }
    const parsed = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      throw new VoucherValidationError("expiresAt must be a valid ISO date");
    }
    if (parsed.getTime() <= now.getTime()) {
      throw new VoucherValidationError("expiresAt must be in the future");
    }
    return parsed;
  }

  private allocateUniqueCodes(
    quantity: number,
    existingCodes: Set<string>
  ): string[] {
    const allocated: string[] = [];
    const maxAttempts = quantity * MAX_GENERATION_ATTEMPTS_PER_CODE;
    let attempts = 0;

    while (allocated.length < quantity && attempts < maxAttempts) {
      attempts++;
      const candidate = this.generateCode();
      if (!existingCodes.has(candidate)) {
        existingCodes.add(candidate);
        allocated.push(candidate);
      }
    }

    if (allocated.length < quantity) {
      throw new VoucherCodeExhaustedError();
    }

    return allocated;
  }
}

export default new VoucherService();
