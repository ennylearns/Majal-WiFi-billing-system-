import express, { Request, Response } from "express";
import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../database/db";
import { body, validationResult } from "express-validator";
import defaultSessionService, {
  FreeTrialDisabledError,
  OperatorSubscriptionLockedError,
  SessionService,
  TrialCooldownError,
  TrialStartInProgressError,
  isValidMac,
} from "../services/sessionService";
import defaultPaymentsRouter, { createPaymentsRouter } from "./payments";
import { PaymentService } from "../services/paymentService";
import defaultSubscriptionService, {
  isLockedSubscriptionStatus,
  SubscriptionService,
} from "../services/subscriptionService";
import defaultRouterService, {
  ProvisioningTokenError,
  RouterInactiveError,
  RouterNotFoundError,
  RouterService,
  resolveProvisioningConfigFromEnv,
} from "../services/routerService";
import defaultVoucherService, {
  VoucherAlreadyRedeemedError,
  VoucherExpiredError,
  VoucherNotFoundError,
  VoucherPlanNotFoundError,
  VoucherRouterMismatchError,
  VoucherRouterNotFoundError,
  VoucherService,
  VoucherSessionExpiredError,
  VoucherSessionTerminatedError,
  VoucherValidationError,
} from "../services/voucherService";
import { normalizeValidMac } from "../services/sessionService";

const VOUCHER_REDEEM_WINDOW_MS = 60 * 1000;
const VOUCHER_REDEEM_MAX_ATTEMPTS = 10;

export interface PublicRouterDeps {
  prisma?: PrismaClient;
  sessionService?: SessionService;
  paymentService?: PaymentService;
  paymentsRouter?: express.Router;
  routerService?: RouterService;
  subscriptionService?: SubscriptionService;
  voucherService?: VoucherService;
  now?: () => Date;
}

export function createPublicRouter(deps: PublicRouterDeps = {}) {
  const prisma = deps.prisma ?? defaultPrisma;
  const sessionService =
    deps.sessionService ??
    (deps.prisma ? new SessionService(prisma) : defaultSessionService);
  const subscriptionService =
    deps.subscriptionService ??
    (deps.prisma
      ? new SubscriptionService(prisma)
      : defaultSubscriptionService);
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
    (deps.paymentService ||
    deps.prisma ||
    deps.sessionService ||
    deps.subscriptionService
      ? createPaymentsRouter({
          paymentService:
            deps.paymentService ??
            new PaymentService(
              prisma,
              undefined,
              sessionService,
              undefined,
              subscriptionService
            ),
          prisma,
        })
      : defaultPaymentsRouter);

  const now = deps.now ?? (() => new Date());
  const voucherService =
    deps.voucherService ??
    (deps.prisma || deps.sessionService || deps.subscriptionService || deps.now
      ? new VoucherService(prisma, {
          now,
          sessionService,
          subscriptionService,
        })
      : defaultVoucherService);

  const voucherRedeemAttempts = new Map<string, number[]>();

  const checkVoucherRedeemRateLimit = (
    req: Request,
    res: Response,
    next: express.NextFunction
  ) => {
    const currentMs = now().getTime();
    const cutoff = currentMs - VOUCHER_REDEEM_WINDOW_MS;
    const rawMac =
      typeof req.body?.macAddress === "string" ? req.body.macAddress : "";
    const normalizedMac = normalizeValidMac(rawMac);
    const clientIp = (req.ip || req.socket?.remoteAddress || "unknown").trim();
    const key = normalizedMac ? `${clientIp}:${normalizedMac}` : clientIp;

    const existing = voucherRedeemAttempts.get(key) ?? [];
    const recent = existing.filter((timestamp) => timestamp > cutoff);

    if (recent.length >= VOUCHER_REDEEM_MAX_ATTEMPTS) {
      voucherRedeemAttempts.set(key, recent);
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        error: "Too many voucher attempts. Please wait a minute and try again.",
      });
    }

    recent.push(currentMs);
    voucherRedeemAttempts.set(key, recent);
    return next();
  };

  const router = express.Router();

  router.use("/payment", paymentsRouter);

  const resolvePublicOperatorId = async (
    req: Request
  ): Promise<string | null> => {
    const slug =
      typeof req.query.slug === "string" ? req.query.slug.trim() : "";
    const operatorId =
      typeof req.query.operatorId === "string"
        ? req.query.operatorId.trim()
        : "";
    const routerId =
      typeof req.query.routerId === "string" ? req.query.routerId.trim() : "";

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

    if (routerId) {
      const targetRouter = await prisma.router.findUnique({
        where: { id: routerId },
        select: { operatorId: true },
      });
      return targetRouter ? targetRouter.operatorId : null;
    }

    const defaultOperator = await prisma.operator.findUnique({
      where: { slug: "majal" },
      select: { id: true },
    });
    return defaultOperator ? defaultOperator.id : null;
  };

  router.get("/routers", async (req: Request, res: Response) => {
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
          location: true,
        },
        orderBy: { name: "asc" },
      });

      res.json({ success: true, data: routers });
    } catch (error) {
      res
        .status(500)
        .json({ success: false, error: "Failed to fetch routers" });
    }
  });

  router.get("/plans", async (req: Request, res: Response) => {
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

      if (typeof routerId === "string" && routerId.trim() !== "") {
        where.routerId = routerId.trim();
      } else if (typeof routerQuery === "string" && routerQuery.trim() !== "") {
        const q = routerQuery.trim().toLowerCase();
        const activeRouters = await prisma.router.findMany({
          where: {
            isActive: true,
            ...(operatorId ? { operatorId } : {}),
          },
          select: { id: true, name: true, location: true },
        });

        const matched = activeRouters.filter(
          (r) =>
            r.id.toLowerCase() === q ||
            r.name.toLowerCase() === q ||
            r.location.toLowerCase() === q
        );

        if (matched.length === 0) {
          return res.json({ success: true, data: [] });
        }

        where.routerId = { in: matched.map((r) => r.id) };
      }

      const plans = await prisma.plan.findMany({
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

      res.json({ success: true, data: plans });
    } catch (error) {
      res.status(500).json({ success: false, error: "Failed to fetch plans" });
    }
  });

  const PUBLIC_OPERATOR_SELECT = {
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
  };

  async function handlePortalBootstrap(
    req: Request,
    res: Response,
    prisma: PrismaClient,
    subscriptionService: SubscriptionService
  ) {
    try {
      const rawSlug =
        typeof req.params.slug === "string"
          ? req.params.slug.trim().toLowerCase()
          : typeof req.query.slug === "string"
            ? req.query.slug.trim().toLowerCase()
            : "";
      const rawRouterId =
        typeof req.query.routerId === "string"
          ? req.query.routerId.trim()
          : typeof req.query.router === "string"
            ? req.query.router.trim()
            : "";

      if (!rawSlug && !rawRouterId) {
        return res.status(400).json({
          success: false,
          error: "slug or routerId is required",
        });
      }

      let operator = null;

      if (rawSlug) {
        operator = await prisma.operator.findUnique({
          where: { slug: rawSlug },
          select: PUBLIC_OPERATOR_SELECT,
        });
        if (!operator) {
          return res
            .status(404)
            .json({ success: false, error: "Portal not found" });
        }
      } else if (rawRouterId) {
        let targetRouter = await prisma.router.findUnique({
          where: { id: rawRouterId },
          select: { id: true, operatorId: true, isActive: true },
        });

        if (!targetRouter) {
          const activeRouters = await prisma.router.findMany({
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              location: true,
              operatorId: true,
              isActive: true,
            },
          });
          const q = rawRouterId.toLowerCase();
          targetRouter =
            activeRouters.find(
              (r) =>
                r.id.toLowerCase() === q ||
                r.name.toLowerCase() === q ||
                r.location.toLowerCase() === q
            ) ?? null;
        }

        if (!targetRouter || !targetRouter.isActive) {
          return res
            .status(404)
            .json({ success: false, error: "Router not found" });
        }

        operator = await prisma.operator.findUnique({
          where: { id: targetRouter.operatorId },
          select: PUBLIC_OPERATOR_SELECT,
        });

        if (!operator) {
          return res
            .status(404)
            .json({ success: false, error: "Portal not found" });
        }
      }

      const [routers, plans] = await Promise.all([
        prisma.router.findMany({
          where: { isActive: true, operatorId: operator!.id },
          select: { id: true, name: true, location: true },
          orderBy: { name: "asc" },
        }),
        prisma.plan.findMany({
          where: { isActive: true, operatorId: operator!.id },
          orderBy: { price: "asc" },
          include: {
            router: {
              select: { id: true, name: true, location: true },
            },
          },
        }),
      ]);

      const evaluatedStatus = subscriptionService.evaluateStatus(operator!);
      const serviceUnavailable = isLockedSubscriptionStatus(evaluatedStatus);

      return res.json({
        success: true,
        data: {
          operator: {
            id: operator!.id,
            name: operator!.name,
            slug: operator!.slug,
            logoUrl: operator!.logoUrl,
            supportPhone: operator!.supportPhone,
            freeTrialEnabled: operator!.freeTrialEnabled,
            freeTrialDurationMinutes: operator!.freeTrialDurationMinutes,
            subscriptionStatus: evaluatedStatus,
            serviceUnavailable,
          },
          routers,
          plans,
        },
      });
    } catch (error) {
      return res
        .status(500)
        .json({ success: false, error: "Failed to load portal" });
    }
  }

  router.get("/portal", async (req: Request, res: Response) => {
    return handlePortalBootstrap(req, res, prisma, subscriptionService);
  });

  router.get("/portal/:slug", async (req: Request, res: Response) => {
    return handlePortalBootstrap(req, res, prisma, subscriptionService);
  });

  router.post(
    "/connect",
    [body("sessionToken").notEmpty().withMessage("Session token required")],
    async (req: Request, res: Response) => {
      try {
        const { sessionToken, ipAddress, macAddress } = req.body;

        const session = await sessionService.connectSession(
          sessionToken,
          ipAddress,
          macAddress
        );

        if (!session) {
          return res
            .status(401)
            .json({ success: false, error: "Invalid or expired session" });
        }

        const trialDurationLabel =
          session.isTrial && session.startTime && session.endTime
            ? `${Math.max(1, Math.round((new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 60000))}-Minute Free Trial`
            : "Free Trial";

        res.json({
          success: true,
          data: {
            message: "Connected successfully",
            session: {
              id: session.id,
              plan:
                session.plan?.name ||
                (session.isTrial ? trialDurationLabel : "Active Plan"),
              endTime: session.endTime,
            },
          },
        });
      } catch (error) {
        console.error("Connection error:", error);
        res.status(500).json({ success: false, error: "Connection failed" });
      }
    }
  );

  router.post(
    "/session/resume",
    [
      body("routerId").trim().notEmpty().withMessage("routerId is required"),
      body("macAddress")
        .trim()
        .notEmpty()
        .withMessage("macAddress is required"),
      body("ipAddress")
        .optional({ values: "null" })
        .isString()
        .withMessage("IP address must be a string")
        .trim(),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const { routerId, macAddress, ipAddress } = req.body;

        if (!isValidMac(macAddress)) {
          return res.status(400).json({
            success: false,
            error: "Valid macAddress is required",
          });
        }

        const result = await sessionService.resumeSession({
          routerId,
          macAddress,
          ipAddress,
        });

        return res.json({ success: true, data: result });
      } catch (error) {
        console.error("Session resume error:", error);
        return res
          .status(500)
          .json({ success: false, error: "Failed to resume session" });
      }
    }
  );

  router.get("/trial/status", async (req: Request, res: Response) => {
    try {
      const rawMac = (req.query.macAddress || req.query.mac) as
        string | undefined;

      if (!rawMac || !isValidMac(rawMac)) {
        return res.status(400).json({
          success: false,
          error: "Valid macAddress parameter is required",
        });
      }

      const resolvedOperatorId = await resolvePublicOperatorId(req);
      let operatorId: string | undefined = resolvedOperatorId ?? undefined;

      const routerId =
        typeof req.query.routerId === "string" ? req.query.routerId.trim() : "";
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
      console.error("Trial status error:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to check trial status" });
    }
  });

  router.post(
    "/trial/start",
    [
      body("routerId").notEmpty().withMessage("routerId is required"),
      body("macAddress").notEmpty().withMessage("macAddress is required"),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const { routerId, macAddress, ipAddress } = req.body;

        if (!isValidMac(macAddress)) {
          return res.status(400).json({
            success: false,
            error: "Valid macAddress is required",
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
              durationMinutes: result.durationMinutes,
            },
          },
        });
      } catch (error: any) {
        if (error instanceof OperatorSubscriptionLockedError) {
          return res.status(503).json({
            success: false,
            code: "SERVICE_UNAVAILABLE",
            error: error.message,
          });
        }
        if (error instanceof FreeTrialDisabledError) {
          return res.status(403).json({
            success: false,
            error: error.message,
          });
        }
        if (error instanceof TrialStartInProgressError) {
          return res.status(409).json({
            success: false,
            error: error.message,
          });
        }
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

        console.error("Start trial error:", error);
        return res.status(400).json({
          success: false,
          error: error.message || "Failed to start trial session",
        });
      }
    }
  );

  router.post(
    "/vouchers/redeem",
    checkVoucherRedeemRateLimit,
    [
      body("code").isString().trim().notEmpty().withMessage("Voucher code is required"),
      body("routerId").isString().trim().notEmpty().withMessage("routerId is required"),
      body("macAddress")
        .optional({ values: "null" })
        .isString()
        .withMessage("macAddress must be a string")
        .trim(),
      body("ipAddress")
        .optional({ values: "null" })
        .isString()
        .withMessage("ipAddress must be a string")
        .trim(),
      body("slug")
        .optional({ values: "null" })
        .isString()
        .withMessage("slug must be a string")
        .trim(),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({
            success: false,
            error: errors.array()[0]?.msg || "Invalid request",
            errors: errors.array(),
          });
        }

        const { code, routerId, macAddress, ipAddress, slug } = req.body;
        const result = await voucherService.redeemVoucher({
          code,
          routerId,
          macAddress,
          ipAddress,
          slug,
        });

        return res.status(200).json({
          success: true,
          data: result,
        });
      } catch (error: any) {
        if (error instanceof OperatorSubscriptionLockedError) {
          return res.status(503).json({
            success: false,
            code: "SERVICE_UNAVAILABLE",
            error: error.message,
          });
        }
        if (error instanceof VoucherNotFoundError) {
          return res.status(404).json({
            success: false,
            code: "VOUCHER_NOT_FOUND",
            error: error.message,
          });
        }
        if (error instanceof VoucherSessionTerminatedError) {
          return res.status(410).json({
            success: false,
            code: "VOUCHER_SESSION_TERMINATED",
            error: error.message,
          });
        }
        if (error instanceof VoucherSessionExpiredError) {
          return res.status(410).json({
            success: false,
            code: "VOUCHER_SESSION_EXPIRED",
            error: error.message,
          });
        }
        if (error instanceof VoucherAlreadyRedeemedError) {
          return res.status(409).json({
            success: false,
            code: "VOUCHER_ALREADY_REDEEMED",
            error: error.message,
          });
        }
        if (error instanceof VoucherExpiredError) {
          return res.status(400).json({
            success: false,
            code: "VOUCHER_EXPIRED",
            error: error.message,
          });
        }
        if (error instanceof VoucherRouterMismatchError) {
          return res.status(400).json({
            success: false,
            code: "VOUCHER_ROUTER_MISMATCH",
            error: error.message,
          });
        }
        if (error instanceof VoucherRouterNotFoundError) {
          return res.status(404).json({
            success: false,
            code: "ROUTER_NOT_FOUND",
            error: error.message,
          });
        }
        if (error instanceof VoucherPlanNotFoundError) {
          return res.status(400).json({
            success: false,
            code: "PLAN_NOT_FOUND",
            error: error.message,
          });
        }
        if (error instanceof VoucherValidationError) {
          return res.status(400).json({
            success: false,
            error: error.message,
          });
        }

        console.error("Voucher redemption error:", error);
        return res.status(500).json({
          success: false,
          error: "Failed to redeem voucher",
        });
      }
    }
  );

  router.get("/provision/:token", async (req: Request, res: Response) => {
    try {
      const selfCleaningScript = await routerService.redeemProvisioningToken(
        req.params.token
      );
      return res.type("text/plain").send(selfCleaningScript);
    } catch (err: any) {
      if (err instanceof ProvisioningTokenError) {
        return res.status(401).json({
          success: false,
          error: "Invalid or expired provisioning token",
        });
      }
      if (err instanceof RouterInactiveError) {
        return res.status(403).json({
          success: false,
          error: "Router is inactive",
        });
      }
      if (err instanceof RouterNotFoundError) {
        return res
          .status(404)
          .json({ success: false, error: "Router not found" });
      }
      return res.status(500).json({
        success: false,
        error: "Failed to generate provisioning script",
      });
    }
  });

  return router;
}

export default createPublicRouter();
