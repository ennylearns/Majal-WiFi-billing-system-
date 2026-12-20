import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../database/db";

export const VOUCHER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const VOUCHER_CODE_LENGTH = 4;
export const MIN_BATCH_QUANTITY = 1;
export const MAX_BATCH_QUANTITY = 1000;
const MAX_GENERATION_ATTEMPTS_PER_CODE = 50;
const MAX_TRANSACTION_RETRIES = 3;

export type VoucherStoredStatus = "UNUSED" | "REDEEMED";
export type VoucherEffectiveStatus = "UNUSED" | "REDEEMED" | "EXPIRED";

export class VoucherValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VoucherValidationError";
  }
}

export class VoucherPlanNotFoundError extends Error {
  constructor(message = "Plan not found or inactive") {
    super(message);
    this.name = "VoucherPlanNotFoundError";
  }
}

export class VoucherRouterNotFoundError extends Error {
  constructor(message = "Router not found or inactive") {
    super(message);
    this.name = "VoucherRouterNotFoundError";
  }
}

export class VoucherCodeExhaustedError extends Error {
  constructor(message = "Unable to generate unique voucher codes") {
    super(message);
    this.name = "VoucherCodeExhaustedError";
  }
}

export interface VoucherServiceOptions {
  now?: () => Date;
  generateCode?: () => string;
}

export interface GenerateVoucherBatchInput {
  planId: string;
  routerId?: string | null;
  quantity: number;
  expiresAt?: string | Date | null;
}

export interface ListVouchersFilters {
  status?: "ALL" | VoucherEffectiveStatus;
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

export interface ListVouchersResult {
  vouchers: VoucherRecordDTO[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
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

  constructor(
    prisma: PrismaClient = defaultPrisma,
    options: VoucherServiceOptions = {}
  ) {
    this.prisma = prisma;
    this.now = options.now ?? (() => new Date());
    this.generateCode = options.generateCode ?? generateVoucherCode;
  }

  async generateBatch(
    operatorId: string,
    input: GenerateVoucherBatchInput
  ): Promise<GeneratedVoucherBatchResult> {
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

    const currentTime = this.now();
    const parsedExpiresAt = this.parseExpiresAt(input.expiresAt, currentTime);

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

    const requestedRouterId =
      typeof input.routerId === "string" && input.routerId.trim() !== ""
        ? input.routerId.trim()
        : null;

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

    const planSummary: VoucherPlanSummary = {
      id: plan.id,
      name: plan.name,
      price: plan.price,
      duration: plan.duration,
      dataLimit: plan.dataLimit,
      speedLimit: plan.speedLimit,
    };

    const routerSummary: VoucherRouterSummary = {
      id: router.id,
      name: router.name,
      location: router.location,
    };

    for (let attempt = 0; attempt < MAX_TRANSACTION_RETRIES; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const existingRows = await tx.voucher.findMany({
            where: { operatorId },
            select: { code: true },
          });
          const existingCodes = new Set(existingRows.map((row) => row.code));
          const codes = this.allocateUniqueCodes(quantity, existingCodes);

          const batch = await tx.voucherBatch.create({
            data: {
              operatorId,
              planId: plan.id,
              routerId: router.id,
              quantity,
              expiresAt: parsedExpiresAt,
            },
          });

          await tx.voucher.createMany({
            data: codes.map((code) => ({
              operatorId,
              batchId: batch.id,
              planId: plan.id,
              routerId: router.id,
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
            vouchers: createdVouchers.map((voucher) => ({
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
                nowAfterCreate
              ),
              expiresAt: voucher.expiresAt,
              redeemedAt: voucher.redeemedAt,
              sessionId: voucher.sessionId,
              createdAt: voucher.createdAt,
              plan: planSummary,
              router: routerSummary,
            })),
          };
        });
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

  async listVouchers(
    operatorId: string,
    filters: ListVouchersFilters = {}
  ): Promise<ListVouchersResult> {
    const currentTime = this.now();
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));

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

    const rows = await this.prisma.voucher.findMany({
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
    });

    const mapped: VoucherRecordDTO[] = rows.map((voucher) => ({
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
        currentTime
      ),
      expiresAt: voucher.expiresAt,
      redeemedAt: voucher.redeemedAt,
      sessionId: voucher.sessionId,
      createdAt: voucher.createdAt,
      plan: voucher.plan ?? undefined,
      router: voucher.router ?? undefined,
    }));

    const filtered =
      filters.status && filters.status !== "ALL"
        ? mapped.filter((v) => v.effectiveStatus === filters.status)
        : mapped;

    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    const paged = filtered.slice(start, start + limit);

    return {
      vouchers: paged,
      pagination: {
        page,
        limit,
        total,
        pages,
      },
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
