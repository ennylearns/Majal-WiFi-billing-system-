import express, { RequestHandler, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../database/db';
import { AuthRequest, createAuthenticateToken, requireRole } from '../middleware/auth';
import defaultUserAuthService, { UserAuthService } from '../services/userAuthService';
import defaultSubscriptionService, {
  OperatorNotFoundError,
  SubscriptionService,
} from '../services/subscriptionService';

export interface PlatformRouterDeps {
  prisma?: PrismaClient;
  userAuthService?: UserAuthService;
  subscriptionService?: SubscriptionService;
  authenticateToken?: RequestHandler;
}

export function createPlatformRouter(deps: PlatformRouterDeps = {}) {
  const prisma = deps.prisma ?? defaultPrisma;
  const userAuthService =
    deps.userAuthService ??
    (deps.prisma ? new UserAuthService(prisma) : defaultUserAuthService);
  const subscriptionService =
    deps.subscriptionService ??
    (deps.prisma ? new SubscriptionService(prisma) : defaultSubscriptionService);
  const authenticate = deps.authenticateToken ?? createAuthenticateToken(userAuthService);

  const router = express.Router();

  router.use(authenticate);
  router.use(requireRole(['PLATFORM_ADMIN']));

  const buildOperatorSummary = async (operator: {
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
  }) => {
    const [routerCount, paymentAgg] = await Promise.all([
      prisma.router.count({ where: { operatorId: operator.id } }),
      prisma.payment.aggregate({
        where: { operatorId: operator.id, status: 'COMPLETED' },
        _sum: { amount: true },
      }),
    ]);

    const effectiveStatus = subscriptionService.evaluateStatus(operator);
    const expiryDate = operator.subscriptionExpiresAt ?? operator.trialEndsAt ?? null;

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
  };

  router.get('/operators', async (_req: AuthRequest, res: Response) => {
    try {
      const operators = await prisma.operator.findMany({
        orderBy: { createdAt: 'asc' },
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

      const summaries = await Promise.all(operators.map(buildOperatorSummary));
      return res.json({ success: true, data: summaries });
    } catch (error) {
      console.error('Platform list operators error:', error);
      return res.status(500).json({ success: false, error: 'Failed to load operators' });
    }
  });

  router.patch('/operators/:id/billing-exempt', async (req: AuthRequest, res: Response) => {
    try {
      const existing = await prisma.operator.findUnique({
        where: { id: req.params.id },
        select: { id: true, billingExempt: true },
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Operator not found' });
      }

      const nextBillingExempt =
        typeof req.body?.billingExempt === 'boolean'
          ? req.body.billingExempt
          : !existing.billingExempt;

      const updated = await prisma.operator.update({
        where: { id: existing.id },
        data: { billingExempt: nextBillingExempt },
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

      const summary = await buildOperatorSummary(updated);
      return res.json({ success: true, data: summary });
    } catch (error) {
      console.error('Platform billing-exempt error:', error);
      return res.status(500).json({ success: false, error: 'Failed to update billing exemption' });
    }
  });

  router.post('/operators/:id/grant-days', async (req: AuthRequest, res: Response) => {
    try {
      const days = Number(req.body?.days);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        return res.status(400).json({
          success: false,
          error: 'days must be a positive integer between 1 and 3650',
        });
      }

      const updated = await subscriptionService.grantDays(req.params.id, days);
      const summary = await buildOperatorSummary(updated);
      return res.json({ success: true, data: summary });
    } catch (error) {
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      console.error('Platform grant-days error:', error);
      return res.status(500).json({ success: false, error: 'Failed to grant subscription days' });
    }
  });

  router.patch('/operators/:id/max-routers', async (req: AuthRequest, res: Response) => {
    try {
      const maxRouters = Number(req.body?.maxRouters);
      if (!Number.isInteger(maxRouters) || maxRouters < 1 || maxRouters > 1000) {
        return res.status(400).json({
          success: false,
          error: 'maxRouters must be an integer between 1 and 1000',
        });
      }

      const existing = await prisma.operator.findUnique({
        where: { id: req.params.id },
        select: { id: true },
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Operator not found' });
      }

      const updated = await prisma.operator.update({
        where: { id: existing.id },
        data: { maxRouters },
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

      const summary = await buildOperatorSummary(updated);
      return res.json({ success: true, data: summary });
    } catch (error) {
      console.error('Platform max-routers error:', error);
      return res.status(500).json({ success: false, error: 'Failed to update router cap' });
    }
  });

  router.post('/operators/:id/suspend', async (req: AuthRequest, res: Response) => {
    try {
      const updated = await subscriptionService.suspendOperator(req.params.id);
      const summary = await buildOperatorSummary(updated);
      return res.json({ success: true, data: summary });
    } catch (error) {
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      console.error('Platform suspend error:', error);
      return res.status(500).json({ success: false, error: 'Failed to suspend operator' });
    }
  });

  router.post('/operators/:id/unsuspend', async (req: AuthRequest, res: Response) => {
    try {
      const updated = await subscriptionService.unsuspendOperator(req.params.id);
      const summary = await buildOperatorSummary(updated);
      return res.json({ success: true, data: summary });
    } catch (error) {
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      console.error('Platform unsuspend error:', error);
      return res.status(500).json({ success: false, error: 'Failed to unsuspend operator' });
    }
  });

  return router;
}

export default createPlatformRouter();
