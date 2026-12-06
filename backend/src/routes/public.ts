import express, { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../database/db';
import { body, validationResult } from 'express-validator';
import defaultSessionService, { SessionService, isValidMac, TrialCooldownError } from '../services/sessionService';
import defaultPaymentsRouter, { createPaymentsRouter } from './payments';
import { PaymentService } from '../services/paymentService';
import defaultRouterService, {
  ProvisioningTokenError,
  RouterInactiveError,
  RouterNotFoundError,
  RouterService,
  resolveProvisioningConfigFromEnv,
} from '../services/routerService';

export interface PublicRouterDeps {
  prisma?: PrismaClient;
  sessionService?: SessionService;
  paymentService?: PaymentService;
  paymentsRouter?: express.Router;
  routerService?: RouterService;
}

export function createPublicRouter(deps: PublicRouterDeps = {}) {
  const prisma = deps.prisma ?? defaultPrisma;
  const sessionService = deps.sessionService ?? defaultSessionService;
  const routerService =
    deps.routerService ??
    (deps.prisma
      ? new RouterService(
          prisma,
          undefined,
          undefined,
          undefined,
          resolveProvisioningConfigFromEnv()
        )
      : defaultRouterService);
  const paymentsRouter =
    deps.paymentsRouter ??
    (deps.paymentService || deps.prisma || deps.sessionService
      ? createPaymentsRouter({
          paymentService:
            deps.paymentService ?? new PaymentService(prisma, undefined, sessionService),
          prisma,
        })
      : defaultPaymentsRouter);

  const router = express.Router();

router.use('/payment', paymentsRouter);

  const resolvePublicOperatorId = async (req: Request): Promise<string | null | undefined> => {
    const slug = typeof req.query.slug === 'string' ? req.query.slug.trim() : '';
    const operatorId = typeof req.query.operatorId === 'string' ? req.query.operatorId.trim() : '';

    if (operatorId) {
      return operatorId;
    }

    if (slug) {
      const operator = await prisma.operator.findUnique({
        where: { slug },
        select: { id: true },
      });
      return operator ? operator.id : null;
    }

    return undefined;
  };

router.get('/routers', async (req: Request, res: Response) => {
  try {
    const operatorId = await resolvePublicOperatorId(req);
    if (operatorId === null) {
      return res.json({ success: true, data: [] });
    }

    const routers = await prisma.router.findMany({
      where: {
        isActive: true,
        ...(operatorId ? { operatorId } : {}),
      },
      select: {
        id: true,
        name: true,
        location: true
      },
      orderBy: { name: 'asc' }
    });

    res.json({ success: true, data: routers });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch routers' });
  }
});

router.get('/plans', async (req: Request, res: Response) => {
  try {
    const { routerId, router: routerQuery } = req.query;
    const operatorId = await resolvePublicOperatorId(req);
    if (operatorId === null) {
      return res.json({ success: true, data: [] });
    }

    const where: any = {
      isActive: true,
      ...(operatorId ? { operatorId } : {}),
    };

    if (typeof routerId === 'string' && routerId.trim() !== '') {
      where.routerId = routerId.trim();
    } else if (typeof routerQuery === 'string' && routerQuery.trim() !== '') {
      const q = routerQuery.trim().toLowerCase();
      const activeRouters = await prisma.router.findMany({
        where: {
          isActive: true,
          ...(operatorId ? { operatorId } : {}),
        },
        select: { id: true, name: true, location: true }
      });

      const matched = activeRouters.filter(r =>
        r.id.toLowerCase() === q ||
        r.name.toLowerCase() === q ||
        r.location.toLowerCase() === q
      );

      if (matched.length === 0) {
        return res.json({ success: true, data: [] });
      }

      where.routerId = { in: matched.map(r => r.id) };
    }

    const plans = await prisma.plan.findMany({
      where,
      orderBy: { price: 'asc' },
      include: {
        router: {
          select: {
            id: true,
            name: true,
            location: true
          }
        }
      }
    });

    res.json({ success: true, data: plans });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch plans' });
  }
});

router.post('/connect', [
  body('sessionToken').notEmpty().withMessage('Session token required')
], async (req: Request, res: Response) => {
  try {
    const { sessionToken } = req.body;

    const session = await sessionService.getActiveSession(sessionToken);

    if (!session) {
      return res.status(401).json({ success: false, error: 'Invalid or expired session' });
    }

    res.json({
      success: true,
      data: {
        message: 'Connected successfully',
        session: {
          id: session.id,
          plan: session.plan?.name || (session.isTrial ? '10-Minute Free Trial' : 'Active Plan'),
          endTime: session.endTime
        }
      }
    });
  } catch (error) {
    console.error('Connection error:', error);
    res.status(500).json({ success: false, error: 'Connection failed' });
  }
});

router.get('/trial/status', async (req: Request, res: Response) => {
  try {
    const rawMac = (req.query.macAddress || req.query.mac) as string | undefined;

    if (!rawMac || !isValidMac(rawMac)) {
      return res.status(400).json({
        success: false,
        error: 'Valid macAddress parameter is required',
      });
    }

    let operatorId = await resolvePublicOperatorId(req);
    if (operatorId === null) {
      operatorId = undefined;
    }

    const routerId = typeof req.query.routerId === 'string' ? req.query.routerId.trim() : '';
    if (!operatorId && routerId) {
      const targetRouter = await prisma.router.findUnique({
        where: { id: routerId },
        select: { operatorId: true },
      });
      operatorId = targetRouter?.operatorId;
    }

    const status = await sessionService.getTrialStatus(rawMac, operatorId);
    return res.json({ success: true, data: status });
  } catch (error: any) {
    console.error('Trial status error:', error);
    return res.status(500).json({ success: false, error: 'Failed to check trial status' });
  }
});

router.post('/trial/start', [
  body('routerId').notEmpty().withMessage('routerId is required'),
  body('macAddress').notEmpty().withMessage('macAddress is required'),
], async (req: Request, res: Response) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { routerId, macAddress, ipAddress } = req.body;

    if (!isValidMac(macAddress)) {
      return res.status(400).json({
        success: false,
        error: 'Valid macAddress is required',
      });
    }

    const result = await sessionService.startTrialSession({
      routerId,
      macAddress,
      ipAddress,
    });

    return res.status(201).json({
      success: true,
      data: {
        message: result.message,
        session: {
          id: result.session.id,
          sessionToken: result.session.sessionToken,
          startTime: result.session.startTime,
          endTime: result.session.endTime,
          durationMinutes: 10,
        },
      },
    });
  } catch (error: any) {
    if (error instanceof TrialCooldownError) {
      return res.status(429).json({
        success: false,
        error: error.message,
        inCooldown: true,
        remainingHours: error.remainingHours,
        remainingMinutes: error.remainingMinutes,
        remainingSeconds: error.remainingSeconds,
        cooldownEndsAt: error.cooldownEndsAt.toISOString(),
      });
    }

    console.error('Start trial error:', error);
    return res.status(400).json({
      success: false,
      error: error.message || 'Failed to start trial session',
    });
  }
});

router.get('/provision/:token', async (req: Request, res: Response) => {
  try {
    const selfCleaningScript = await routerService.redeemProvisioningToken(req.params.token);
    return res.type('text/plain').send(selfCleaningScript);
  } catch (err: any) {
    if (err instanceof ProvisioningTokenError) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired provisioning token',
      });
    }
    if (err instanceof RouterInactiveError) {
      return res.status(403).json({
        success: false,
        error: 'Router is inactive',
      });
    }
    if (err instanceof RouterNotFoundError) {
      return res.status(404).json({ success: false, error: 'Router not found' });
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to generate provisioning script',
    });
  }
});

  return router;
}

export default createPublicRouter();
