import express, { RequestHandler, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../database/db';
import { AuthRequest, createAuthenticateToken, requireRole } from '../middleware/auth';
import defaultUserAuthService, { UserAuthService } from '../services/userAuthService';
import defaultSubscriptionService, {
  OperatorNotFoundError,
  SubscriptionService,
} from '../services/subscriptionService';
import defaultOperatorService, {
  InvalidMaxRoutersError,
  OperatorService,
} from '../services/operatorService';

export interface PlatformRouterDeps {
  prisma?: PrismaClient;
  userAuthService?: UserAuthService;
  subscriptionService?: SubscriptionService;
  operatorService?: OperatorService;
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
  const operatorService =
    deps.operatorService ??
    (deps.prisma || deps.subscriptionService
      ? new OperatorService(prisma, subscriptionService)
      : defaultOperatorService);
  const authenticate = deps.authenticateToken ?? createAuthenticateToken(userAuthService);

  const router = express.Router();

  router.use(authenticate);
  router.use(requireRole(['PLATFORM_ADMIN']));

  router.get('/operators', async (_req: AuthRequest, res: Response) => {
    try {
      const summaries = await operatorService.listOperatorSummaries();
      return res.json({ success: true, data: summaries });
    } catch (error) {
      console.error('Platform list operators error:', error);
      return res.status(500).json({ success: false, error: 'Failed to load operators' });
    }
  });

  router.patch('/operators/:id/billing-exempt', async (req: AuthRequest, res: Response) => {
    try {
      const billingExempt =
        typeof req.body?.billingExempt === 'boolean' ? req.body.billingExempt : undefined;
      const summary = await operatorService.setBillingExempt(req.params.id, billingExempt);
      return res.json({ success: true, data: summary });
    } catch (error) {
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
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

      const summary = await operatorService.grantSubscriptionDays(req.params.id, days);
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
      const summary = await operatorService.updateMaxRouters(req.params.id, maxRouters);
      return res.json({ success: true, data: summary });
    } catch (error) {
      if (error instanceof InvalidMaxRoutersError) {
        return res.status(400).json({ success: false, error: error.message });
      }
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      console.error('Platform max-routers error:', error);
      return res.status(500).json({ success: false, error: 'Failed to update router cap' });
    }
  });

  router.post('/operators/:id/suspend', async (req: AuthRequest, res: Response) => {
    try {
      const summary = await operatorService.suspendOperator(req.params.id);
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
      const summary = await operatorService.unsuspendOperator(req.params.id);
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
