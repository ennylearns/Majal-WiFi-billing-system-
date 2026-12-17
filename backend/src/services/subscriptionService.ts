import { Operator, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../database/db";
import { BachsGateway, PaymentGateway } from "./paymentGateway";
import defaultEmailSender, { EmailSender } from "./emailSender";

export const SUBSCRIPTION_PRICE_NGN = 8000;
export const SUBSCRIPTION_PERIOD_DAYS = 30;
export const TRIAL_PERIOD_DAYS = 7;
export const GRACE_PERIOD_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export type EffectiveSubscriptionStatus =
  "EXEMPT" | "TRIAL" | "ACTIVE" | "GRACE" | "SOFT_LOCKED" | "SUSPENDED";

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export class OperatorNotFoundError extends Error {
  constructor(message = "Operator not found") {
    super(message);
    this.name = "OperatorNotFoundError";
  }
}

export class InvalidSubscriptionWebhookError extends Error {
  constructor(message = "Invalid webhook signature") {
    super(message);
    this.name = "InvalidSubscriptionWebhookError";
  }
}

export class SubscriptionPaymentNotFoundError extends Error {
  constructor(message = "Subscription payment not found") {
    super(message);
    this.name = "SubscriptionPaymentNotFoundError";
  }
}

export class OperatorSubscriptionLockedError extends Error {
  constructor(message = "Service temporarily unavailable") {
    super(message);
    this.name = "OperatorSubscriptionLockedError";
  }
}

export interface SubscriptionServiceDeps {
  clock?: Clock;
  platformGateway?: PaymentGateway;
  emailSender?: EmailSender;
}

export type OperatorSubscriptionFields = Pick<
  Operator,
  | "id"
  | "name"
  | "billingExempt"
  | "subscriptionStatus"
  | "trialEndsAt"
  | "subscriptionExpiresAt"
  | "graceEndsAt"
  | "maxRouters"
  | "reminderMilestonesSent"
>;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function isLockedSubscriptionStatus(
  status: EffectiveSubscriptionStatus
): boolean {
  return status === "SOFT_LOCKED" || status === "SUSPENDED";
}

export interface PlatformBillingGatewayOptions {
  apiKey?: string;
  webhookSecret?: string;
  paymentMethods?: string[];
  frontendUrl?: string;
  successUrl?: string;
  cancelUrl?: string;
  fetchFn?: typeof fetch;
  clock?: () => number;
}

export function createPlatformBillingGateway(
  options: PlatformBillingGatewayOptions
): BachsGateway | undefined {
  const apiKey = (options.apiKey ?? "").trim();
  if (!apiKey) {
    return undefined;
  }

  const trimmedFrontend = options.frontendUrl?.trim().replace(/\/+$/, "");
  const defaultSuccessUrl = trimmedFrontend
    ? `${trimmedFrontend}/admin/settings?tab=billing`
    : undefined;
  const defaultCancelUrl = trimmedFrontend
    ? `${trimmedFrontend}/admin/settings?tab=billing&payment_cancelled=true`
    : undefined;

  return new BachsGateway({
    apiKey,
    webhookSecret: options.webhookSecret,
    paymentMethods: options.paymentMethods,
    frontendUrl: options.frontendUrl,
    successUrl: options.successUrl?.trim() || defaultSuccessUrl,
    cancelUrl: options.cancelUrl?.trim() || defaultCancelUrl,
    fetchFn: options.fetchFn ?? fetch,
    clock: options.clock ?? Date.now,
  });
}

export class SubscriptionService {
  private readonly prisma: PrismaClient;
  private readonly clock: Clock;
  private platformGatewayInstance?: PaymentGateway;
  private readonly emailSender: EmailSender;

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    deps: SubscriptionServiceDeps = {}
  ) {
    this.prisma = prismaClient;
    this.clock = deps.clock ?? systemClock;
    this.platformGatewayInstance = deps.platformGateway;
    this.emailSender = deps.emailSender ?? defaultEmailSender;
  }

  private get platformGateway(): PaymentGateway {
    if (!this.platformGatewayInstance) {
      throw new Error("Platform payment gateway is not configured");
    }
    return this.platformGatewayInstance;
  }

  evaluateStatus(
    operator: Pick<
      OperatorSubscriptionFields,
      | "billingExempt"
      | "subscriptionStatus"
      | "trialEndsAt"
      | "subscriptionExpiresAt"
      | "graceEndsAt"
    >,
    now: Date = this.clock.now()
  ): EffectiveSubscriptionStatus {
    if (operator.subscriptionStatus === "SUSPENDED") {
      return "SUSPENDED";
    }
    if (operator.billingExempt) {
      return "EXEMPT";
    }

    const activeUntil = operator.subscriptionExpiresAt ?? operator.trialEndsAt;
    if (!activeUntil) {
      if (operator.subscriptionStatus === "SOFT_LOCKED") {
        return "SOFT_LOCKED";
      }
      if (operator.subscriptionStatus === "ACTIVE") {
        return "ACTIVE";
      }
      return "TRIAL";
    }

    if (now.getTime() <= new Date(activeUntil).getTime()) {
      return operator.subscriptionExpiresAt ? "ACTIVE" : "TRIAL";
    }

    const graceEnd = operator.graceEndsAt
      ? new Date(operator.graceEndsAt)
      : addDays(new Date(activeUntil), GRACE_PERIOD_DAYS);

    if (now.getTime() <= graceEnd.getTime()) {
      return "GRACE";
    }

    return "SOFT_LOCKED";
  }

  async getEffectiveStatus(
    operatorId: string
  ): Promise<EffectiveSubscriptionStatus> {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        name: true,
        billingExempt: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        subscriptionExpiresAt: true,
        graceEndsAt: true,
        maxRouters: true,
        reminderMilestonesSent: true,
      },
    });
    if (!operator) {
      throw new OperatorNotFoundError();
    }
    return this.evaluateStatus(operator);
  }

  async isPortalPaused(operatorId: string): Promise<boolean> {
    if (
      !this.prisma.operator ||
      typeof this.prisma.operator.findUnique !== "function"
    ) {
      return false;
    }
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        name: true,
        billingExempt: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        subscriptionExpiresAt: true,
        graceEndsAt: true,
        maxRouters: true,
        reminderMilestonesSent: true,
      },
    });
    if (!operator) {
      return false;
    }
    return isLockedSubscriptionStatus(this.evaluateStatus(operator));
  }

  async getBillingSummary(operatorId: string) {
    const [initialOperator, routerCount, initialPayments] = await Promise.all([
      this.prisma.operator.findUnique({
        where: { id: operatorId },
        select: {
          id: true,
          name: true,
          billingExempt: true,
          subscriptionStatus: true,
          trialEndsAt: true,
          subscriptionExpiresAt: true,
          graceEndsAt: true,
          maxRouters: true,
        },
      }),
      this.prisma.router.count({ where: { operatorId } }),
      this.prisma.subscriptionPayment.findMany({
        where: { operatorId },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);
    if (!initialOperator) {
      throw new OperatorNotFoundError();
    }

    let operator = initialOperator;
    let payments = initialPayments;

    const reconciled = await this.reconcilePendingPayments(payments);
    if (reconciled) {
      const [refreshedOperator, refreshedPayments] = await Promise.all([
        this.prisma.operator.findUnique({
          where: { id: operatorId },
          select: {
            id: true,
            name: true,
            billingExempt: true,
            subscriptionStatus: true,
            trialEndsAt: true,
            subscriptionExpiresAt: true,
            graceEndsAt: true,
            maxRouters: true,
          },
        }),
        this.prisma.subscriptionPayment.findMany({
          where: { operatorId },
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
      ]);
      if (refreshedOperator) {
        operator = refreshedOperator;
      }
      payments = refreshedPayments;
    }

    const status = this.evaluateStatus(operator);

    return {
      operatorId: operator.id,
      status,
      billingExempt: operator.billingExempt,
      subscriptionStatus: operator.subscriptionStatus,
      trialEndsAt: operator.trialEndsAt,
      subscriptionExpiresAt: operator.subscriptionExpiresAt,
      graceEndsAt: operator.graceEndsAt,
      routerCount,
      maxRouters: operator.maxRouters,
      priceNgn: SUBSCRIPTION_PRICE_NGN,
      periodDays: SUBSCRIPTION_PERIOD_DAYS,
      payments,
    };
  }

  async initiateCheckout(operatorId: string, ownerEmail?: string | null) {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: { id: true, name: true, slug: true },
    });
    if (!operator) {
      throw new OperatorNotFoundError();
    }

    let resolvedEmail = ownerEmail?.trim();
    if (!resolvedEmail) {
      const owner = await this.prisma.user.findFirst({
        where: { operatorId, role: "OPERATOR", isActive: true },
        select: { email: true },
      });
      resolvedEmail =
        owner?.email?.trim() || `${operator.slug}@operators.majalhq.com`;
    }

    const payment = await this.prisma.subscriptionPayment.create({
      data: {
        operatorId,
        amount: SUBSCRIPTION_PRICE_NGN,
        status: "PENDING",
        periodDays: SUBSCRIPTION_PERIOD_DAYS,
      },
    });

    const gatewayResult = await this.platformGateway.initiateTransaction({
      email: resolvedEmail,
      amount: SUBSCRIPTION_PRICE_NGN,
      planId: "platform-subscription-30d",
      paymentId: payment.id,
      metadata: {
        type: "operator_subscription",
        operatorId,
        subscriptionPaymentId: payment.id,
      },
    });

    const authorizationUrl =
      gatewayResult.authorization_url ?? gatewayResult.checkoutUrl ?? null;

    await this.prisma.subscriptionPayment.update({
      where: { id: payment.id },
      data: {
        providerReference: gatewayResult.reference,
        checkoutUrl: authorizationUrl,
      },
    });

    return {
      subscriptionPaymentId: payment.id,
      reference: gatewayResult.reference,
      accessCode: gatewayResult.access_code,
      authorizationUrl,
      amount: SUBSCRIPTION_PRICE_NGN,
      periodDays: SUBSCRIPTION_PERIOD_DAYS,
    };
  }

  async handlePlatformWebhook(
    rawBody: string | Buffer | Record<string, any>,
    signature: string,
    timestamp?: string
  ): Promise<{ alreadyProcessed: boolean; operatorId?: string }> {
    const isValid = this.platformGateway.verifyWebhookSignature(
      rawBody,
      signature,
      timestamp
    );
    if (!isValid) {
      throw new InvalidSubscriptionWebhookError();
    }

    const parsed =
      typeof rawBody === "string"
        ? JSON.parse(rawBody)
        : Buffer.isBuffer(rawBody)
          ? JSON.parse(rawBody.toString("utf8"))
          : rawBody;

    const eventName = String(parsed?.event || "").toLowerCase();
    const data = parsed?.data ?? parsed;
    const status = String(data?.status || "").toUpperCase();

    const isPaid =
      eventName === "collection.succeeded" ||
      eventName === "charge.success" ||
      status === "PAID" ||
      status === "SUCCESS" ||
      status === "COMPLETED";

    const reference: string | undefined =
      data?.checkout_id || data?.reference || data?.providerReference;
    const subscriptionPaymentId: string | undefined =
      data?.metadata?.subscriptionPaymentId;

    const subPayment = reference
      ? await this.prisma.subscriptionPayment.findUnique({
          where: { providerReference: reference },
        })
      : subscriptionPaymentId
        ? await this.prisma.subscriptionPayment.findUnique({
            where: { id: subscriptionPaymentId },
          })
        : null;

    if (!subPayment) {
      throw new SubscriptionPaymentNotFoundError();
    }

    if (!isPaid) {
      if (status === "FAILED" || status === "CANCELLED") {
        await this.prisma.subscriptionPayment.update({
          where: { id: subPayment.id },
          data: { status },
        });
      }
      return { alreadyProcessed: false, operatorId: subPayment.operatorId };
    }

    return this.completeSubscriptionPayment(subPayment);
  }

  private async reconcilePendingPayments(
    payments: Array<{
      id: string;
      operatorId: string;
      status: string;
      periodDays: number;
      providerReference: string | null;
    }>
  ): Promise<boolean> {
    if (!this.platformGatewayInstance) {
      return false;
    }

    const pending = payments
      .filter((p) => p.status === "PENDING" && Boolean(p.providerReference))
      .slice(0, 5);
    if (pending.length === 0) {
      return false;
    }

    let changed = false;
    for (const subPayment of pending) {
      try {
        const verification =
          await this.platformGatewayInstance.verifyTransaction(
            subPayment.providerReference!
          );
        const verifiedStatus = String(verification?.status || "").toUpperCase();
        if (
          verifiedStatus === "PAID" ||
          verifiedStatus === "SUCCESS" ||
          verifiedStatus === "COMPLETED" ||
          verifiedStatus === "SUCCEEDED"
        ) {
          await this.completeSubscriptionPayment(subPayment);
          changed = true;
        } else if (
          verifiedStatus === "FAILED" ||
          verifiedStatus === "CANCELLED" ||
          verifiedStatus === "EXPIRED"
        ) {
          await this.prisma.subscriptionPayment.update({
            where: { id: subPayment.id },
            data: {
              status: verifiedStatus === "EXPIRED" ? "FAILED" : verifiedStatus,
            },
          });
          changed = true;
        }
      } catch {
        continue;
      }
    }

    return changed;
  }

  private async completeSubscriptionPayment(subPayment: {
    id: string;
    operatorId: string;
    status: string;
    periodDays: number;
  }): Promise<{ alreadyProcessed: boolean; operatorId: string }> {
    if (subPayment.status === "COMPLETED") {
      return { alreadyProcessed: true, operatorId: subPayment.operatorId };
    }

    const now = this.clock.now();
    const operator = await this.prisma.operator.findUnique({
      where: { id: subPayment.operatorId },
      select: { id: true, subscriptionExpiresAt: true },
    });
    if (!operator) {
      throw new OperatorNotFoundError();
    }

    const currentExpiry = operator.subscriptionExpiresAt
      ? new Date(operator.subscriptionExpiresAt)
      : null;
    const baseDate =
      currentExpiry && currentExpiry.getTime() > now.getTime()
        ? currentExpiry
        : now;
    const newExpiresAt = addDays(
      baseDate,
      subPayment.periodDays || SUBSCRIPTION_PERIOD_DAYS
    );

    await this.prisma.subscriptionPayment.update({
      where: { id: subPayment.id },
      data: {
        status: "COMPLETED",
        paidAt: now,
      },
    });

    await this.prisma.operator.update({
      where: { id: operator.id },
      data: {
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: newExpiresAt,
        graceEndsAt: null,
        reminderMilestonesSent: [],
      },
    });

    return { alreadyProcessed: false, operatorId: operator.id };
  }

  async grantDays(operatorId: string, days: number) {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        trialEndsAt: true,
        subscriptionExpiresAt: true,
      },
    });
    if (!operator) {
      throw new OperatorNotFoundError();
    }

    const now = this.clock.now();
    const currentExpiry =
      operator.subscriptionExpiresAt ?? operator.trialEndsAt;
    const baseDate =
      currentExpiry && new Date(currentExpiry).getTime() > now.getTime()
        ? new Date(currentExpiry)
        : now;
    const newExpiresAt = addDays(baseDate, days);

    return this.prisma.operator.update({
      where: { id: operator.id },
      data: {
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: newExpiresAt,
        graceEndsAt: null,
        reminderMilestonesSent: [],
      },
      select: {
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
      },
    });
  }

  async suspendOperator(operatorId: string) {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: { id: true },
    });
    if (!operator) {
      throw new OperatorNotFoundError();
    }

    return this.prisma.operator.update({
      where: { id: operator.id },
      data: { subscriptionStatus: "SUSPENDED" },
      select: {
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
      },
    });
  }

  async unsuspendOperator(operatorId: string) {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        billingExempt: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        subscriptionExpiresAt: true,
        graceEndsAt: true,
      },
    });
    if (!operator) {
      throw new OperatorNotFoundError();
    }

    const restoredStatus = this.evaluateStatus(
      {
        ...operator,
        billingExempt: false,
        subscriptionStatus: operator.subscriptionExpiresAt ? "ACTIVE" : "TRIAL",
      },
      this.clock.now()
    );

    return this.prisma.operator.update({
      where: { id: operator.id },
      data: {
        subscriptionStatus:
          restoredStatus === "EXEMPT" ? "ACTIVE" : restoredStatus,
      },
      select: {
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
      },
    });
  }

  async runSubscriptionSweep(): Promise<{
    processed: number;
    emailsSent: number;
  }> {
    const now = this.clock.now();
    const operators = await this.prisma.operator.findMany({
      where: {
        billingExempt: false,
      },
      select: {
        id: true,
        name: true,
        billingExempt: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        subscriptionExpiresAt: true,
        graceEndsAt: true,
        reminderMilestonesSent: true,
      },
    });

    let processed = 0;
    let emailsSent = 0;

    for (const op of operators) {
      if (op.billingExempt || op.subscriptionStatus === "SUSPENDED") {
        continue;
      }
      processed += 1;

      const effectiveStatus = this.evaluateStatus(op, now);
      const activeUntil = op.subscriptionExpiresAt ?? op.trialEndsAt;
      const updateData: Record<string, unknown> = {};

      if (effectiveStatus !== op.subscriptionStatus) {
        updateData.subscriptionStatus = effectiveStatus;
      }
      if (effectiveStatus === "GRACE" && !op.graceEndsAt && activeUntil) {
        updateData.graceEndsAt = addDays(
          new Date(activeUntil),
          GRACE_PERIOD_DAYS
        );
      }

      let milestone: string | null = null;
      if (effectiveStatus === "SOFT_LOCKED") {
        milestone = "SOFT_LOCKED";
      } else if (effectiveStatus === "GRACE") {
        milestone = "GRACE_STARTED";
      } else if (activeUntil) {
        const msUntilExpiry = new Date(activeUntil).getTime() - now.getTime();
        if (msUntilExpiry > 0 && msUntilExpiry <= 2 * DAY_MS) {
          milestone = "EXPIRING_SOON";
        }
      }

      const sentList = Array.isArray(op.reminderMilestonesSent)
        ? op.reminderMilestonesSent
        : [];

      if (milestone && !sentList.includes(milestone)) {
        const owner = await this.prisma.user.findFirst({
          where: { operatorId: op.id, role: "OPERATOR", isActive: true },
          select: { email: true },
        });
        if (owner?.email) {
          const emailContent = this.buildReminderEmail(
            op.name,
            milestone,
            activeUntil
          );
          await this.emailSender.sendEmail({
            to: owner.email,
            subject: emailContent.subject,
            html: emailContent.html,
            text: emailContent.text,
          });
          emailsSent += 1;
          updateData.reminderMilestonesSent = [...sentList, milestone];
        }
      }

      if (Object.keys(updateData).length > 0) {
        await this.prisma.operator.update({
          where: { id: op.id },
          data: updateData,
        });
      }
    }

    return { processed, emailsSent };
  }

  private buildReminderEmail(
    operatorName: string,
    milestone: string,
    activeUntil: Date | null
  ): { subject: string; html: string; text: string } {
    const expiryText = activeUntil
      ? new Date(activeUntil).toDateString()
      : "soon";
    const frontendUrl = (
      process.env.FRONTEND_URL || "http://localhost:3000"
    ).replace(/\/+$/, "");
    const billingUrl = `${frontendUrl}/admin/settings?tab=billing`;

    if (milestone === "SOFT_LOCKED") {
      const subject = `Action Required: ${operatorName} Majal WiFi subscription is soft-locked`;
      const text = `Your Majal WiFi subscription for ${operatorName} has entered Soft Lock. New captive-portal purchases are paused until you renew (₦8,000 / 30 days) at ${billingUrl}. Active WiFi sessions remain unaffected.`;
      return {
        subject,
        text,
        html: `<p>${text}</p>`,
      };
    }

    if (milestone === "GRACE_STARTED") {
      const subject = `Grace Period: Renew ${operatorName} Majal WiFi subscription`;
      const text = `Your Majal WiFi subscription for ${operatorName} expired on ${expiryText} and is now in a 3-day grace period. Renew for ₦8,000 / 30 days at ${billingUrl} to avoid Soft Lock.`;
      return {
        subject,
        text,
        html: `<p>${text}</p>`,
      };
    }

    const subject = `Reminder: ${operatorName} Majal WiFi subscription expires on ${expiryText}`;
    const text = `Your Majal WiFi subscription for ${operatorName} expires on ${expiryText}. Renew early for ₦8,000 / 30 days at ${billingUrl}.`;
    return {
      subject,
      text,
      html: `<p>${text}</p>`,
    };
  }
}

export default new SubscriptionService();
