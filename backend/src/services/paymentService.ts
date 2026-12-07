import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import { BachsGateway, PaymentGateway } from './paymentGateway';
import {
  GatewayNotConfiguredError,
  GatewayResolver,
  PaymentGatewayType,
} from './gatewayResolver';
import sessionServiceInstance, {
  FulfillPaidSessionParams,
  FulfillPaidSessionResult,
  isValidMac,
  normalizeMac,
} from './sessionService';
import { prisma as defaultPrisma } from '../database/db';
import defaultSubscriptionService, { SubscriptionService } from './subscriptionService';

interface ResolvedUser {
  id: string;
  email: string | null;
  phone: string | null;
}

export interface InitiatePaymentParams {
  planId: string;
  amount: number;
  phone?: string;
  email?: string;
  macAddress?: string;
}

export interface InitiatePaymentResult {
  reference: string;
  access_code: string;
  authorization_url?: string;
}

export interface CheckStatusResult {
  status: string;
  amount?: number;
  sessionToken?: string;
  payment?: any;
}

export interface FulfillPaymentResult {
  payment: any;
  sessionToken?: string;
  alreadyFulfilled: boolean;
}

export interface ListPaymentsParams {
  page?: number | string;
  limit?: number | string;
  status?: string;
  startDate?: Date | string;
  endDate?: Date | string;
  search?: string;
  operatorId?: string;
}

export interface ListPaymentsResult {
  payments: any[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
  totals: {
    revenue: number;
    count: number;
    pending: number;
    failed: number;
  };
}

export interface SessionServiceLike {
  findActiveSessionForFulfillment(params: {
    userId: string;
    planId: string;
    macAddress?: string | null;
  }): Promise<any | null>;
  fulfillPaidSession(params: FulfillPaidSessionParams): Promise<FulfillPaidSessionResult>;
}

export class CrossOperatorWebhookError extends Error {
  constructor(message = 'Cross-operator webhook rejected') {
    super(message);
    this.name = 'CrossOperatorWebhookError';
  }
}

export class OperatorSubscriptionLockedError extends Error {
  constructor(message = 'Service temporarily unavailable') {
    super(message);
    this.name = 'OperatorSubscriptionLockedError';
  }
}

export class PaymentService {
  private prisma: PrismaClient;
  private gatewayInstance?: PaymentGateway;
  private gatewayResolver: GatewayResolver;
  private sessionService: SessionServiceLike;
  private subscriptionService: SubscriptionService;
  private inFlightFulfillments = new Map<string, Promise<FulfillPaymentResult>>();

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    gateway?: PaymentGateway,
    sessionService: SessionServiceLike = sessionServiceInstance,
    gatewayResolver?: GatewayResolver,
    subscriptionService?: SubscriptionService
  ) {
    this.prisma = prismaClient;
    this.gatewayInstance = gateway;
    this.sessionService = sessionService;
    this.gatewayResolver = gatewayResolver ?? new GatewayResolver(prismaClient);
    this.subscriptionService =
      subscriptionService ??
      (prismaClient === defaultPrisma
        ? defaultSubscriptionService
        : new SubscriptionService(prismaClient));
  }

  private get gateway(): PaymentGateway {
    if (!this.gatewayInstance) {
      this.gatewayInstance = new BachsGateway();
    }
    return this.gatewayInstance;
  }

  private async resolveGatewayForOperator(
    operatorId: string
  ): Promise<{ provider: PaymentGatewayType; gateway: PaymentGateway }> {
    if (this.gatewayInstance) {
      return { provider: 'BACHS', gateway: this.gatewayInstance };
    }
    try {
      return await this.gatewayResolver.resolveForOperator(operatorId);
    } catch (error) {
      if (error instanceof GatewayNotConfiguredError && process.env.MOCK_SERVICES === 'true') {
        return { provider: 'BACHS', gateway: new BachsGateway() };
      }
      throw error;
    }
  }

  async initiatePayment(params: InitiatePaymentParams): Promise<InitiatePaymentResult> {
    const { planId, amount, phone, email, macAddress } = params;

    if (!phone && !email) {
      throw new Error('At least one of phone or email must be provided');
    }

    const plan = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!plan || !(plan as any).isActive) {
      throw new Error('Plan not found or inactive');
    }

    const paused = await this.subscriptionService.isPortalPaused(plan.operatorId);
    if (paused) {
      throw new OperatorSubscriptionLockedError('Service temporarily unavailable');
    }

    const { provider, gateway } = await this.resolveGatewayForOperator(plan.operatorId);

    const user = await this.resolveOrCreateGuest({
      phone,
      email,
      operatorId: plan.operatorId,
    });

    const resolvedPhone = phone ?? user.phone ?? '';
    const gatewayEmail =
      email ||
      user.email ||
      `${resolvedPhone.replace(/\D/g, '')}@guest.majalisp.com`;

    const normalizedMac = macAddress && isValidMac(macAddress) ? normalizeMac(macAddress) : undefined;

    const payment = await this.prisma.payment.create({
      data: {
        operatorId: plan.operatorId,
        userId: user.id,
        planId,
        amount,
        status: 'PENDING',
        paymentMethod: provider,
        macAddress: normalizedMac || null,
      },
    });
    const gatewayResult = await gateway.initiateTransaction({
      email: gatewayEmail,
      amount,
      planId,
      paymentId: (payment as any).id,
    });

    await this.prisma.payment.update({
      where: { id: (payment as any).id },
      data: { checkoutRequestId: gatewayResult.reference },
    });

    if (process.env.MOCK_SERVICES === 'true') {
      const timer = setTimeout(() => {
        void this.simulateMockWebhook(
          gatewayResult.reference,
          amount,
          planId,
          (payment as any).id
        );
      }, 5000);
      if (timer && typeof timer.unref === 'function') {
        timer.unref();
      }
    }

    return {
      reference: gatewayResult.reference,
      access_code: gatewayResult.access_code,
      ...(gatewayResult.authorization_url
        ? { authorization_url: gatewayResult.authorization_url }
        : {}),
    };
  }

  private async simulateMockWebhook(
    reference: string,
    amount: number,
    planId: string,
    paymentId: string
  ): Promise<void> {
    try {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const mockPayload = {
        event: 'collection.succeeded',
        data: {
          checkout_id: reference,
          status: 'PAID',
          amount: amount.toFixed(2),
          currency: 'NGN',
          metadata: { paymentId, planId },
        },
      };
      const rawBody = JSON.stringify(mockPayload);
      const signature =
        typeof (this.gateway as any).createWebhookSignature === 'function'
          ? (this.gateway as any).createWebhookSignature(rawBody, timestamp)
          : crypto
              .createHmac('sha256', process.env.BACHS_WEBHOOK_SECRET || 'mock_bachs_webhook_secret')
              .update(`${timestamp}.${rawBody}`)
              .digest('hex');

      await this.handleWebhook(rawBody, signature, timestamp);
    } catch (error) {
      console.error('Mock Bachs webhook callback error:', error);
    }
  }

  async handleWebhook(
    rawBody: string | Buffer | any,
    signature: string,
    timestamp?: string
  ): Promise<{ received: boolean }> {
    let gateway: PaymentGateway;
    if (this.gatewayInstance) {
      gateway = this.gatewayInstance;
    } else {
      try {
        const defaultOp = await this.prisma.operator.findUnique({
          where: { slug: 'majal' },
          select: { id: true },
        });
        if (defaultOp) {
          gateway = (await this.resolveGatewayForOperator(defaultOp.id)).gateway;
        } else {
          gateway = this.gateway;
        }
      } catch {
        gateway = this.gateway;
      }
    }

    const isValid = gateway.verifyWebhookSignature(rawBody, signature, timestamp);
    if (!isValid) {
      throw new Error('Invalid webhook signature');
    }

    const payload =
      typeof rawBody === 'string' || Buffer.isBuffer(rawBody)
        ? JSON.parse(rawBody.toString())
        : rawBody;

    await this.processWebhookPayload(payload);

    return { received: true };
  }

  async handleOperatorWebhook(
    operatorId: string,
    providerParam: string,
    rawBody: string | Buffer | any,
    signature: string,
    timestamp?: string
  ): Promise<{ received: boolean }> {
    const { gateway } = await this.gatewayResolver.resolveForWebhook(operatorId, providerParam);
    const isValid = gateway.verifyWebhookSignature(rawBody, signature, timestamp);
    if (!isValid) {
      throw new Error('Invalid webhook signature');
    }

    const payload =
      typeof rawBody === 'string' || Buffer.isBuffer(rawBody)
        ? JSON.parse(rawBody.toString())
        : rawBody;

    await this.processWebhookPayload(payload, operatorId);

    return { received: true };
  }

  private async processWebhookPayload(payload: any, scopedOperatorId?: string): Promise<void> {
    const isBachsSuccess =
      payload.event === 'collection.succeeded' ||
      payload.event === 'checkout.completed';
    const isPaystackSuccess = payload.event === 'charge.success';

    if (!isBachsSuccess && !isPaystackSuccess) {
      return;
    }

    const reference = payload.data?.checkout_id ?? payload.data?.reference;
    const paymentId = payload.data?.metadata?.paymentId ?? payload.metadata?.paymentId;
    const customerEmail = payload.data?.customer?.email;
    const customerPhone = payload.data?.customer?.phone;
    const customerInfo = {
      email: typeof customerEmail === 'string' ? customerEmail : undefined,
      phone: typeof customerPhone === 'string' ? customerPhone : undefined,
    };

    if (scopedOperatorId) {
      const target = (reference ? await this.findPayment(reference) : null) ??
        (paymentId ? await this.findPayment(paymentId) : null);

      if (target && target.operatorId !== scopedOperatorId) {
        throw new CrossOperatorWebhookError('Cross-operator webhook rejected');
      }
    }

    if (reference) {
      try {
        await this.fulfillPayment(reference, undefined, customerInfo);
        return;
      } catch (err: any) {
        if (err.message !== 'Payment not found' || !paymentId) {
          throw err;
        }
      }
    }

    if (paymentId) {
      await this.fulfillPayment(paymentId, reference, customerInfo);
    }
  }

  async checkStatus(
    reference: string,
    customerInfo?: { phone?: string; email?: string }
  ): Promise<CheckStatusResult> {
    const payment = await this.findPayment(reference);

    if (!payment) {
      throw new Error('Payment not found');
    }

    if (payment.status === 'COMPLETED') {
      try {
        const fulfillment = await this.fulfillPayment(reference, undefined, customerInfo);
        return {
          status: 'completed',
          amount: payment.amount,
          sessionToken: fulfillment.sessionToken,
          payment: fulfillment.payment,
        };
      } catch {
        return { status: 'completed', amount: payment.amount, payment };
      }
    }

    let verifyResult: any;
    try {
      const { gateway } = await this.resolveGatewayForOperator(payment.operatorId);
      verifyResult = await gateway.verifyTransaction(reference);
    } catch {
      return {
        status: payment.status.toLowerCase(),
        amount: payment.amount,
        payment,
      };
    }

    if (verifyResult && verifyResult.status === 'success') {
      try {
        const fulfillment = await this.fulfillPayment(reference, undefined, customerInfo);
        return {
          status: 'completed',
          amount: payment.amount,
          sessionToken: fulfillment.sessionToken,
          payment: fulfillment.payment,
        };
      } catch {
        const refreshed = await this.findPayment(reference);
        return {
          status: (refreshed?.status ?? payment.status).toLowerCase(),
          amount: payment.amount,
          payment: refreshed ?? payment,
        };
      }
    }

    return {
      status: payment.status.toLowerCase(),
      amount: payment.amount,
      payment,
    };
  }

  async fulfillPayment(
    referenceOrId: string,
    gatewayReference?: string,
    customerInfo?: { phone?: string; email?: string }
  ): Promise<FulfillPaymentResult> {
    const payment = await this.findPayment(referenceOrId);
    if (!payment) {
      throw new Error('Payment not found');
    }

    const dedupeKey = payment.id;
    const inFlight = this.inFlightFulfillments.get(dedupeKey);
    if (inFlight) {
      return await inFlight;
    }

    const promise = (async () => {
      try {
        return await this.doFulfillPayment(payment, referenceOrId, gatewayReference, customerInfo);
      } finally {
        this.inFlightFulfillments.delete(dedupeKey);
      }
    })();

    this.inFlightFulfillments.set(dedupeKey, promise);
    return await promise;
  }

  private async buildAlreadyFulfilledResult(payment: any): Promise<FulfillPaymentResult> {
    const existingSession = await this.sessionService.findActiveSessionForFulfillment({
      userId: payment.userId,
      planId: payment.planId,
      macAddress: payment.macAddress,
    });

    return {
      payment,
      sessionToken: existingSession?.sessionToken,
      alreadyFulfilled: true,
    };
  }

  private async doFulfillPayment(
    payment: any,
    referenceOrId: string,
    gatewayReference?: string,
    customerInfo?: { phone?: string; email?: string }
  ): Promise<FulfillPaymentResult> {
    const finalReference =
      gatewayReference || payment.paymentReference || payment.checkoutRequestId || referenceOrId;

    if (payment.status === 'COMPLETED') {
      return this.buildAlreadyFulfilledResult(payment);
    }

    let transitioned: boolean;
    const performTransition = async (txPrisma: any) => {
      const result = await txPrisma.payment.updateMany({
        where: {
          id: payment.id,
          status: 'PENDING',
        },
        data: {
          status: 'COMPLETED',
          paymentReference: finalReference,
        },
      });
      return result.count > 0;
    };

    if (typeof (this.prisma as any).$transaction === 'function') {
      transitioned = await (this.prisma as any).$transaction(async (tx: any) =>
        performTransition(tx)
      );
    } else {
      transitioned = await performTransition(this.prisma);
    }

    if (!transitioned) {
      return this.buildAlreadyFulfilledResult({
        ...payment,
        status: 'COMPLETED',
        paymentReference: finalReference,
      });
    }

    let sessionPhone: string | undefined = customerInfo?.phone ?? payment.user?.phone ?? undefined;
    let sessionEmail: string | undefined = customerInfo?.email ?? payment.user?.email ?? undefined;

    if ((!sessionPhone || !sessionEmail) && payment.userId) {
      try {
        const u = await this.prisma.user.findUnique({
          where: { id: payment.userId },
          select: { phone: true, email: true },
        });
        if (u) {
          sessionPhone = sessionPhone ?? u.phone ?? undefined;
          sessionEmail = sessionEmail ?? u.email ?? undefined;
        }
      } catch {
      }
    }

    const fulfillment = await this.sessionService.fulfillPaidSession({
      userId: payment.userId,
      planId: payment.planId,
      macAddress: payment.macAddress,
      phone: sessionPhone,
      email: sessionEmail,
    });

    return {
      payment: {
        ...payment,
        status: 'COMPLETED',
        paymentReference: finalReference,
      },
      sessionToken: fulfillment.sessionToken,
      alreadyFulfilled: false,
    };
  }

  private async findPayment(referenceOrId: string) {
    return this.prisma.payment.findFirst({
      where: {
        OR: [
          { checkoutRequestId: referenceOrId },
          { paymentReference: referenceOrId },
          { id: referenceOrId },
        ],
      },
      include: { user: true, plan: true },
    });
  }

  async getUserPayments(userId: string): Promise<any[]> {
    return this.prisma.payment.findMany({
      where: { userId },
      include: {
        plan: {
          select: {
            name: true,
            duration: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getUserPaymentById(userId: string, paymentId: string): Promise<any | null> {
    return this.prisma.payment.findFirst({
      where: {
        id: paymentId,
        userId,
      },
      include: {
        plan: true,
      },
    });
  }

  async listPayments(params: ListPaymentsParams = {}): Promise<ListPaymentsResult> {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.max(1, Number(params.limit) || 20);
    const skip = (page - 1) * limit;

    const where: any = {};

    if (params.operatorId) {
      where.operatorId = params.operatorId;
    }

    if (params.status) {
      where.status = params.status;
    }

    if (params.startDate || params.endDate) {
      where.createdAt = {};
      if (params.startDate) {
        const start = new Date(params.startDate);
        if (!isNaN(start.getTime())) {
          where.createdAt.gte = start;
        }
      }
      if (params.endDate) {
        let endStr =
          typeof params.endDate === 'string'
            ? params.endDate
            : params.endDate.toISOString();
        if (/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
          endStr = `${endStr}T23:59:59.999Z`;
        }
        const end = new Date(endStr);
        if (!isNaN(end.getTime())) {
          where.createdAt.lte = end;
        }
      }
    }

    if (params.search) {
      where.user = {
        OR: [
          { phone: { contains: params.search } },
          { email: { contains: params.search } },
        ],
      };
    }

    const baseOperatorWhere = params.operatorId ? { operatorId: params.operatorId } : {};

    const [payments, total, revenueAgg, totalCount, pendingCount, failedCount] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              phone: true,
              email: true,
            },
          },
          plan: {
            select: {
              name: true,
            },
          },
        },
      }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.aggregate({
        where: { ...baseOperatorWhere, status: 'COMPLETED' },
        _sum: { amount: true },
      }),
      this.prisma.payment.count({ where: baseOperatorWhere }),
      this.prisma.payment.count({ where: { ...baseOperatorWhere, status: 'PENDING' } }),
      this.prisma.payment.count({ where: { ...baseOperatorWhere, status: 'FAILED' } }),
    ]);

    return {
      payments,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
      totals: {
        revenue: revenueAgg._sum.amount ?? 0,
        count: totalCount,
        pending: pendingCount,
        failed: failedCount,
      },
    };
  }

  private async resolveOrCreateGuest(contact: {
    phone?: string;
    email?: string;
    operatorId: string;
  }): Promise<ResolvedUser> {
    const { phone, email, operatorId } = contact;

    const orClauses: any[] = [];
    if (phone) orClauses.push({ phone });
    if (email) orClauses.push({ email });

    if (orClauses.length > 0) {
      const existing = await this.prisma.user.findFirst({
        where: { operatorId, OR: orClauses },
        select: { id: true, email: true, phone: true },
      });
      if (existing) return existing;
    }

    const syntheticPhone =
      phone ?? `+000${Date.now()}${Math.floor(Math.random() * 10000)}`;

    return this.prisma.user.create({
      data: {
        operatorId,
        phone: syntheticPhone,
        email: email ?? undefined,
        role: 'CUSTOMER',
      },
      select: { id: true, email: true, phone: true },
    });
  }
}

export default new PaymentService();

