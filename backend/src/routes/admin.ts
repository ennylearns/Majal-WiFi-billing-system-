import express, { Response, RequestHandler } from "express";
import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../database/db";
import {
  createAuthenticateToken,
  requireRole,
  AuthRequest,
} from "../middleware/auth";
import { body, validationResult } from "express-validator";
import defaultSessionService, {
  SessionNotFoundError,
  SessionService,
} from "../services/sessionService";
import defaultRouterService, {
  HotspotValidationError,
  RouterLimitReachedError,
  RouterNotFoundError,
  RouterService,
} from "../services/routerService";
import defaultPaymentService, {
  PaymentService,
} from "../services/paymentService";
import wireguardService from "../services/wireguardService";
import { WireguardClient } from "../services/wireguardClient";
import defaultUserAuthService, {
  UserAuthService,
  UserNotFoundError,
} from "../services/userAuthService";
import {
  GatewayNotConfiguredError,
  GatewayResolver,
} from "../services/gatewayResolver";
import defaultLogoStorage, {
  LogoStorage,
  MAX_LOGO_SIZE_BYTES,
  normalizeLogoMimeType,
} from "../services/logoStorage";
import defaultSubscriptionService, {
  isLockedSubscriptionStatus,
  OperatorNotFoundError,
  SubscriptionService,
} from "../services/subscriptionService";
import defaultVoucherService, {
  VoucherBatchNotFoundError,
  VoucherCodeExhaustedError,
  VoucherNotFoundError,
  VoucherPlanNotFoundError,
  VoucherRedeemedDeleteError,
  VoucherRouterNotFoundError,
  VoucherService,
  VoucherValidationError,
} from "../services/voucherService";

export interface AdminRouterDeps {
  prisma?: PrismaClient;
  sessionService?: SessionService;
  routerService?: RouterService;
  paymentService?: PaymentService;
  wireguard?: WireguardClient;
  bachsConfigured?: boolean;
  userAuthService?: UserAuthService;
  gatewayResolver?: GatewayResolver;
  logoStorage?: LogoStorage;
  subscriptionService?: SubscriptionService;
  voucherService?: VoucherService;
  authenticateToken?: RequestHandler;
}

export function createAdminRouter(deps: AdminRouterDeps = {}) {
  const prisma = deps.prisma ?? defaultPrisma;
  const sessionService =
    deps.sessionService ??
    (deps.prisma ? new SessionService(prisma) : defaultSessionService);
  const wireguard = deps.wireguard ?? wireguardService;
  const routerService =
    deps.routerService ??
    (deps.prisma || deps.wireguard
      ? new RouterService(prisma, wireguard)
      : defaultRouterService);
  const subscriptionService =
    deps.subscriptionService ??
    (deps.prisma
      ? new SubscriptionService(prisma)
      : defaultSubscriptionService);
  const gatewayResolver = deps.gatewayResolver;
  const paymentService =
    deps.paymentService ??
    (deps.prisma ||
    deps.sessionService ||
    deps.gatewayResolver ||
    deps.subscriptionService
      ? new PaymentService(
          prisma,
          undefined,
          sessionService,
          gatewayResolver,
          subscriptionService
        )
      : defaultPaymentService);
  const bachsConfigured = deps.bachsConfigured ?? false;
  const userAuthService =
    deps.userAuthService ??
    (deps.prisma || deps.sessionService
      ? new UserAuthService(prisma, sessionService)
      : defaultUserAuthService);
  const logoStorage = deps.logoStorage ?? defaultLogoStorage;
  const voucherService =
    deps.voucherService ??
    (deps.prisma ? new VoucherService(prisma) : defaultVoucherService);
  const authenticate =
    deps.authenticateToken ?? createAuthenticateToken(userAuthService);

  const router = express.Router();

  const resolveScopedOperatorId = (req: AuthRequest): string | undefined => {
    if (req.user?.role === "OPERATOR") {
      return req.user.operatorId ?? undefined;
    }
    if (
      typeof req.query.operatorId === "string" &&
      req.query.operatorId.trim() !== ""
    ) {
      return req.query.operatorId.trim();
    }
    return req.user?.operatorId ?? undefined;
  };

  const resolveRequiredCreateOperatorId = (req: AuthRequest): string | null => {
    if (req.user?.role === "OPERATOR") {
      return req.user.operatorId ?? null;
    }
    if (
      typeof req.body?.operatorId === "string" &&
      req.body.operatorId.trim() !== ""
    ) {
      return req.body.operatorId.trim();
    }
    return req.user?.operatorId ?? null;
  };

  router.use(authenticate);
  router.use(requireRole(["OPERATOR", "PLATFORM_ADMIN"]));
  router.use((req: AuthRequest, res: Response, next) => {
    if (req.user?.role === "OPERATOR" && !req.user.operatorId) {
      return res
        .status(403)
        .json({ success: false, error: "Operator assignment required" });
    }
    next();
  });

  router.use(async (req: AuthRequest, res: Response, next) => {
    if (req.user?.role !== "OPERATOR" || !req.user.operatorId) {
      return next();
    }
    if (req.path === "/billing" || req.path.startsWith("/billing/")) {
      return next();
    }
    try {
      const effectiveStatus = await subscriptionService.getEffectiveStatus(
        req.user.operatorId
      );
      if (isLockedSubscriptionStatus(effectiveStatus)) {
        return res.status(402).json({
          success: false,
          code: "SUBSCRIPTION_LOCKED",
          subscriptionStatus: effectiveStatus,
          error: "Subscription expired. Renew to restore dashboard access.",
        });
      }
      next();
    } catch (error) {
      if (error instanceof OperatorNotFoundError) {
        return res
          .status(404)
          .json({ success: false, error: "Operator not found" });
      }
      next(error);
    }
  });

  router.get("/health", async (_req: AuthRequest, res: Response) => {
    try {
      const [postgres, wireguardHealth] = await Promise.all([
        checkPostgresHealth(prisma),
        checkWireguardHealth(wireguard),
      ]);
      const bachs = checkBachsHealth(bachsConfigured);
      res.json({
        postgres,
        bachs,
        wireguard: wireguardHealth,
      });
    } catch (error: any) {
      res.status(500).json({
        postgres: {
          status: "error",
          message: error?.message || "Database check failed",
        },
        bachs: checkBachsHealth(bachsConfigured),
        wireguard: {
          status: "error",
          message: error?.message || "WireGuard check failed",
        },
      });
    }
  });

  router.get("/onboarding", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res.json({
          success: true,
          data: {
            gatewayConfigured: true,
            routerProvisioned: true,
            planCreated: true,
            completed: true,
          },
        });
      }

      const [operator, provisionedRouterCount, activePlanCount] =
        await Promise.all([
          prisma.operator.findUnique({
            where: { id: operatorId },
            select: {
              slug: true,
              activePaymentProvider: true,
              encryptedPaymentConfig: true,
            },
          }),
          prisma.router.count({
            where: {
              operatorId,
              isActive: true,
              configuredAt: { not: null },
            },
          }),
          prisma.plan.count({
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

      res.json({
        success: true,
        data: {
          gatewayConfigured,
          routerProvisioned,
          planCreated,
          completed: gatewayConfigured && routerProvisioned && planCreated,
          ...(operator?.slug ? { operatorSlug: operator.slug } : {}),
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: error?.message || "Failed to load onboarding status",
      });
    }
  });

  router.get("/dashboard", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      const tenantWhere = operatorId ? { operatorId } : {};

      const [
        totalUsers,
        activeUsers,
        totalRevenue,
        todayRevenue,
        activeSessions,
        totalSessions,
      ] = await Promise.all([
        prisma.user.count({ where: { ...tenantWhere, role: "CUSTOMER" } }),
        prisma.user.count({
          where: { ...tenantWhere, role: "CUSTOMER", isActive: true },
        }),
        prisma.payment.aggregate({
          where: { ...tenantWhere, status: "COMPLETED" },
          _sum: { amount: true },
        }),
        prisma.payment.aggregate({
          where: {
            ...tenantWhere,
            status: "COMPLETED",
            createdAt: {
              gte: new Date(new Date().setHours(0, 0, 0, 0)),
            },
          },
          _sum: { amount: true },
        }),
        prisma.session.count({ where: { ...tenantWhere, status: "ACTIVE" } }),
        prisma.session.count({ where: tenantWhere }),
      ]);

      res.json({
        success: true,
        data: {
          totalUsers,
          activeUsers,
          totalRevenue: totalRevenue._sum.amount || 0,
          todayRevenue: todayRevenue._sum.amount || 0,
          activeSessions,
          totalSessions,
        },
      });
    } catch (error) {
      res
        .status(500)
        .json({ success: false, error: "Failed to get dashboard stats" });
    }
  });

  router.get("/users", async (req: AuthRequest, res: Response) => {
    try {
      const page = req.query.page !== undefined ? Number(req.query.page) : 1;
      const limit =
        req.query.limit !== undefined ? Number(req.query.limit) : 20;
      const search =
        typeof req.query.search === "string" ? req.query.search : undefined;

      const operatorId = resolveScopedOperatorId(req);

      const result = await userAuthService.listUsers({
        page,
        limit,
        search,
        operatorId,
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error("Failed to get users:", error);
      res.status(500).json({ success: false, error: "Failed to get users" });
    }
  });

  function handleUserActionError(
    res: Response,
    error: unknown,
    fallbackMessage: string
  ) {
    if (error instanceof UserNotFoundError) {
      return res.status(404).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: fallbackMessage });
  }

  router.get("/users/:id/sessions", async (req: AuthRequest, res: Response) => {
    try {
      const sessions = await userAuthService.listUserSessions(
        req.params.id,
        resolveScopedOperatorId(req)
      );
      res.json({ success: true, data: sessions });
    } catch (error) {
      handleUserActionError(res, error, "Failed to get user sessions");
    }
  });

  router.post(
    "/users/:id/terminate-sessions",
    async (req: AuthRequest, res: Response) => {
      try {
        const { terminatedCount } = await userAuthService.terminateUserSessions(
          req.params.id,
          resolveScopedOperatorId(req)
        );
        res.json({
          success: true,
          terminatedCount,
          message: `${terminatedCount} active session(s) terminated successfully`,
        });
      } catch (error) {
        handleUserActionError(res, error, "Failed to terminate user sessions");
      }
    }
  );

  router.post(
    "/users/:id/toggle-active",
    async (req: AuthRequest, res: Response) => {
      try {
        const result = await userAuthService.toggleUserActive(
          req.params.id,
          resolveScopedOperatorId(req)
        );
        res.json({
          success: true,
          isActive: result.isActive,
          data: result.user,
          message: `User ${result.isActive ? "activated" : "deactivated"} successfully`,
        });
      } catch (error) {
        handleUserActionError(res, error, "Failed to toggle user status");
      }
    }
  );

  router.get(
    "/users/:id/mac-bindings",
    async (req: AuthRequest, res: Response) => {
      try {
        const bindings = await userAuthService.getUserMacBindings(
          req.params.id,
          resolveScopedOperatorId(req)
        );
        res.json({ success: true, data: bindings });
      } catch (error) {
        handleUserActionError(res, error, "Failed to get user MAC bindings");
      }
    }
  );

  router.get("/plans", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      const plans = await prisma.plan.findMany({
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

      res.json({ success: true, data: plans });
    } catch (error) {
      res.status(500).json({ success: false, error: "Failed to get plans" });
    }
  });

  router.post(
    "/plans",
    [
      body("name").notEmpty().withMessage("Plan name required"),
      body("price").isFloat({ min: 0 }).withMessage("Valid price required"),
      body("duration").isInt({ min: 1 }).withMessage("Valid duration required"),
      body("dataLimit").notEmpty().withMessage("Data limit required"),
      body("speedLimit").notEmpty().withMessage("Speed limit required"),
      body("routerId").notEmpty().withMessage("Router ID required"),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const operatorId = resolveRequiredCreateOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "operatorId is required" });
        }

        const {
          name,
          description,
          price,
          duration,
          dataLimit,
          speedLimit,
          routerId,
        } = req.body;

        const targetRouter = await prisma.router.findUnique({
          where: { id: routerId },
        });

        if (!targetRouter || targetRouter.operatorId !== operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Router not found" });
        }

        const plan = await prisma.plan.create({
          data: {
            operatorId,
            name,
            description,
            price,
            duration,
            dataLimit,
            speedLimit,
            routerId,
          },
        });

        res.status(201).json({ success: true, data: plan });
      } catch (error) {
        res
          .status(500)
          .json({ success: false, error: "Failed to create plan" });
      }
    }
  );

  router.put(
    "/plans/:id",
    [
      body("name").optional().notEmpty(),
      body("price").optional().isFloat({ min: 0 }),
      body("duration").optional().isInt({ min: 1 }),
      body("routerId")
        .optional()
        .notEmpty()
        .withMessage("Router ID cannot be empty"),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const { id } = req.params;
        const operatorId = resolveScopedOperatorId(req);
        const { operatorId: _ignoredOperatorId, ...updates } = req.body;

        const existingPlan = await prisma.plan.findUnique({
          where: { id },
        });

        if (
          !existingPlan ||
          (operatorId && existingPlan.operatorId !== operatorId)
        ) {
          return res
            .status(404)
            .json({ success: false, error: "Plan not found" });
        }

        if (updates.routerId !== undefined) {
          const targetRouter = await prisma.router.findUnique({
            where: { id: updates.routerId },
          });

          if (
            !targetRouter ||
            targetRouter.operatorId !== existingPlan.operatorId
          ) {
            return res
              .status(400)
              .json({ success: false, error: "Router not found" });
          }
        }

        const plan = await prisma.plan.update({
          where: { id },
          data: updates,
        });

        res.json({ success: true, data: plan });
      } catch (error) {
        res
          .status(500)
          .json({ success: false, error: "Failed to update plan" });
      }
    }
  );

  router.delete("/plans/:id", async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      const operatorId = resolveScopedOperatorId(req);

      const existingPlan = await prisma.plan.findUnique({
        where: { id },
      });

      if (
        !existingPlan ||
        (operatorId && existingPlan.operatorId !== operatorId)
      ) {
        return res
          .status(404)
          .json({ success: false, error: "Plan not found" });
      }

      await prisma.plan.update({
        where: { id },
        data: { isActive: false },
      });

      res.json({ success: true, message: "Plan deactivated successfully" });
    } catch (error) {
      res.status(500).json({ success: false, error: "Failed to delete plan" });
    }
  });

  router.get("/sessions", async (req: AuthRequest, res: Response) => {
    try {
      const page = req.query.page !== undefined ? Number(req.query.page) : 1;
      const limit =
        req.query.limit !== undefined ? Number(req.query.limit) : 20;
      const status =
        typeof req.query.status === "string" ? req.query.status : undefined;
      const operatorId = resolveScopedOperatorId(req);

      const result = await sessionService.listSessions({
        page,
        limit,
        status,
        operatorId,
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error("Failed to get sessions:", error);
      res.status(500).json({ success: false, error: "Failed to get sessions" });
    }
  });

  router.post(
    "/sessions/:id/terminate",
    async (req: AuthRequest, res: Response) => {
      try {
        const { id } = req.params;

        await sessionService.terminateSession(id, resolveScopedOperatorId(req));

        res.json({ success: true, message: "Session terminated successfully" });
      } catch (error) {
        if (error instanceof SessionNotFoundError) {
          return res
            .status(404)
            .json({ success: false, error: "Session not found" });
        }
        res
          .status(500)
          .json({ success: false, error: "Failed to terminate session" });
      }
    }
  );

  router.get("/payments", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      const result = await paymentService.listPayments({
        ...(req.query as any),
        operatorId,
      });

      res.json({
        success: true,
        data: result,
        totals: result.totals,
      });
    } catch (error) {
      res.status(500).json({ success: false, error: "Failed to get payments" });
    }
  });

  router.get(
    "/routers/:id/interfaces",
    async (req: AuthRequest, res: Response) => {
      try {
        const { id } = req.params;

        try {
          const data = await routerService.getRouterInterfaces(
            id,
            resolveScopedOperatorId(req)
          );
          res.json({
            success: true,
            data,
          });
        } catch (err: any) {
          if (err instanceof RouterNotFoundError) {
            return res
              .status(404)
              .json({ success: false, error: "Router not found" });
          }
          return res.status(502).json({
            success: false,
            error: err?.message || "Failed to inspect router interfaces",
          });
        }
      } catch (error) {
        res.status(500).json({
          success: false,
          error: "Failed to inspect router interfaces",
        });
      }
    }
  );

  router.post(
    "/routers/:id/configure-hotspot",
    [
      body("ports")
        .isArray({ min: 1 })
        .withMessage("At least one Hotspot port must be selected"),
      body("antiShare")
        .optional()
        .isBoolean()
        .withMessage("antiShare must be a boolean"),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          const firstMsg =
            errors.array()[0]?.msg || "Invalid hotspot configuration";
          return res
            .status(400)
            .json({ success: false, error: firstMsg, errors: errors.array() });
        }

        const { id } = req.params;
        const { ports, antiShare } = req.body;

        try {
          const updated = await routerService.configureHotspot(
            id,
            {
              ports,
              antiShare: Boolean(antiShare),
            },
            resolveScopedOperatorId(req)
          );
          res.json({
            success: true,
            data: updated,
          });
        } catch (err: any) {
          if (err instanceof RouterNotFoundError) {
            return res
              .status(404)
              .json({ success: false, error: "Router not found" });
          }
          if (err instanceof HotspotValidationError) {
            return res.status(400).json({ success: false, error: err.message });
          }
          return res.status(502).json({
            success: false,
            error: err?.message || "Failed to configure hotspot on router",
          });
        }
      } catch (error) {
        res.status(500).json({
          success: false,
          error: "Failed to configure hotspot on router",
        });
      }
    }
  );

  router.get("/routers", async (req: AuthRequest, res: Response) => {
    try {
      const routers = await routerService.listRouters(
        resolveScopedOperatorId(req)
      );
      res.json({ success: true, data: routers });
    } catch (error) {
      res.status(500).json({ success: false, error: "Failed to get routers" });
    }
  });

  router.post(
    "/routers",
    [
      body("name").notEmpty().withMessage("Router name is required"),
      body("location").notEmpty().withMessage("Location is required"),
      body("port")
        .optional()
        .isInt({ min: 1, max: 65535 })
        .withMessage("Port must be a valid integer between 1 and 65535"),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const operatorId = resolveRequiredCreateOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "operatorId is required" });
        }

        const { name, location, port, username, password, host } = req.body;

        const routerRecord = await routerService.createRouter({
          operatorId,
          name,
          location,
          port,
          username,
          password,
          host,
        });

        res.status(201).json({ success: true, data: routerRecord });
      } catch (error) {
        if (error instanceof RouterLimitReachedError) {
          return res.status(403).json({
            success: false,
            code: "ROUTER_LIMIT_REACHED",
            error: error.message,
          });
        }
        res
          .status(500)
          .json({ success: false, error: "Failed to create router" });
      }
    }
  );

  router.put(
    "/routers/:id",
    [
      body("name")
        .optional()
        .notEmpty()
        .withMessage("Router name cannot be empty"),
      body("location")
        .optional()
        .notEmpty()
        .withMessage("Location cannot be empty"),
      body("host").optional().notEmpty().withMessage("Host cannot be empty"),
      body("port")
        .optional()
        .isInt({ min: 1, max: 65535 })
        .withMessage("Port must be a valid integer between 1 and 65535"),
      body("username")
        .optional()
        .notEmpty()
        .withMessage("Username cannot be empty"),
      body("password")
        .optional()
        .notEmpty()
        .withMessage("Password cannot be empty"),
      body("isActive")
        .optional()
        .isBoolean()
        .withMessage("isActive must be a boolean"),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const { id } = req.params;
        const { name, location, host, port, username, password, isActive } =
          req.body;

        try {
          const updatedRouter = await routerService.updateRouter(
            id,
            {
              name,
              location,
              host,
              port,
              username,
              password,
              isActive,
            },
            resolveScopedOperatorId(req)
          );

          res.json({ success: true, data: updatedRouter });
        } catch (err: any) {
          if (err instanceof RouterNotFoundError) {
            return res
              .status(404)
              .json({ success: false, error: "Router not found" });
          }
          throw err;
        }
      } catch (error) {
        res
          .status(500)
          .json({ success: false, error: "Failed to update router" });
      }
    }
  );

  router.delete("/routers/:id", async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;

      try {
        const result = await routerService.deleteRouter(
          id,
          resolveScopedOperatorId(req)
        );

        if (result.outcome === "deactivated") {
          return res.json({
            success: true,
            message: "Router deactivated successfully",
            data: result.router,
          });
        }

        return res.json({
          success: true,
          message: "Router deleted successfully",
        });
      } catch (err: any) {
        if (err instanceof RouterNotFoundError) {
          return res
            .status(404)
            .json({ success: false, error: "Router not found" });
        }
        throw err;
      }
    } catch (error) {
      res
        .status(500)
        .json({ success: false, error: "Failed to delete router" });
    }
  });

  router.get(
    "/routers/:id/provision-script",
    async (req: AuthRequest, res: Response) => {
      try {
        const { id } = req.params;
        const fallbackBaseUrl = `${req.protocol}://${req.get("host")}`;
        const bundle = await routerService.getProvisioningBundle(
          id,
          fallbackBaseUrl,
          resolveScopedOperatorId(req)
        );

        if (
          req.headers.accept === "text/plain" ||
          req.query.format === "text"
        ) {
          return res.type("text/plain").send(bundle.script);
        }

        return res.json({
          success: true,
          data: {
            script: bundle.script,
            oneLiner: bundle.oneLiner,
          },
          script: bundle.script,
          oneLiner: bundle.oneLiner,
        });
      } catch (err: any) {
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
    }
  );

  router.post(
    "/routers/:id/readiness",
    async (req: AuthRequest, res: Response) => {
      try {
        const result = await routerService.checkReadiness(
          req.params.id,
          resolveScopedOperatorId(req)
        );
        return res.json(result);
      } catch (err: any) {
        if (err instanceof RouterNotFoundError) {
          return res
            .status(404)
            .json({ success: false, error: "Router not found" });
        }
        return res.status(500).json({
          success: false,
          error: "Failed to check router readiness",
        });
      }
    }
  );

  const OPERATOR_SETTINGS_SELECT = {
    id: true,
    name: true,
    slug: true,
    supportPhone: true,
    logoUrl: true,
    freeTrialEnabled: true,
    freeTrialDurationMinutes: true,
  };

  function extractLogoUpload(req: AuthRequest): {
    mimeType: string;
    buffer: Buffer;
    filename?: string;
  } | null {
    if (typeof req.body?.dataUrl === "string") {
      const match = req.body.dataUrl.match(
        /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/
      );
      if (!match) {
        return null;
      }
      return {
        mimeType: match[1],
        buffer: Buffer.from(match[2].replace(/\s+/g, ""), "base64"),
        filename:
          typeof req.body.filename === "string" ? req.body.filename : undefined,
      };
    }

    if (
      typeof req.body?.data === "string" &&
      typeof req.body?.mimeType === "string"
    ) {
      return {
        mimeType: req.body.mimeType,
        buffer: Buffer.from(req.body.data.replace(/\s+/g, ""), "base64"),
        filename:
          typeof req.body.filename === "string" ? req.body.filename : undefined,
      };
    }

    if (
      Buffer.isBuffer(req.body) &&
      typeof req.headers["content-type"] === "string"
    ) {
      return {
        mimeType: req.headers["content-type"],
        buffer: req.body,
      };
    }

    return null;
  }

  router.get("/settings", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }

      const operator = await prisma.operator.findUnique({
        where: { id: operatorId },
        select: OPERATOR_SETTINGS_SELECT,
      });

      if (!operator) {
        return res
          .status(404)
          .json({ success: false, error: "Operator not found" });
      }

      return res.json({ success: true, data: operator });
    } catch (error) {
      return res
        .status(500)
        .json({ success: false, error: "Failed to load operator settings" });
    }
  });

  router.put(
    "/settings",
    [
      body("name")
        .optional()
        .isString()
        .trim()
        .notEmpty()
        .withMessage("Business name cannot be empty")
        .isLength({ max: 120 })
        .withMessage("Business name must be 120 characters or fewer"),
      body("supportPhone")
        .optional({ nullable: true })
        .isString()
        .trim()
        .isLength({ max: 40 })
        .withMessage("Support phone must be 40 characters or fewer"),
      body("freeTrialEnabled")
        .optional()
        .isBoolean()
        .withMessage("freeTrialEnabled must be a boolean"),
      body("freeTrialDurationMinutes")
        .optional()
        .isInt({ min: 1, max: 1440 })
        .withMessage("freeTrialDurationMinutes must be between 1 and 1440"),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const operatorId = resolveScopedOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator context required" });
        }

        const updateData: Record<string, unknown> = {};
        if (req.body.name !== undefined) {
          updateData.name = String(req.body.name).trim();
        }
        if (req.body.supportPhone !== undefined) {
          const trimmed =
            req.body.supportPhone === null
              ? ""
              : String(req.body.supportPhone).trim();
          updateData.supportPhone = trimmed === "" ? null : trimmed;
        }
        if (req.body.freeTrialEnabled !== undefined) {
          updateData.freeTrialEnabled = Boolean(req.body.freeTrialEnabled);
        }
        if (req.body.freeTrialDurationMinutes !== undefined) {
          updateData.freeTrialDurationMinutes = Number(
            req.body.freeTrialDurationMinutes
          );
        }

        const updated = await prisma.operator.update({
          where: { id: operatorId },
          data: updateData,
          select: OPERATOR_SETTINGS_SELECT,
        });

        return res.json({ success: true, data: updated });
      } catch (error) {
        return res.status(500).json({
          success: false,
          error: "Failed to update operator settings",
        });
      }
    }
  );

  router.post("/settings/logo", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }

      const extracted = extractLogoUpload(req);
      if (!extracted || extracted.buffer.length === 0) {
        return res
          .status(400)
          .json({ success: false, error: "Logo file is required" });
      }

      const normalizedMime = normalizeLogoMimeType(extracted.mimeType);
      if (!normalizedMime) {
        return res.status(400).json({
          success: false,
          error: "Unsupported logo format. Allowed: PNG, JPG, WebP, SVG",
        });
      }

      if (extracted.buffer.length > MAX_LOGO_SIZE_BYTES) {
        return res.status(400).json({
          success: false,
          error: "Logo file exceeds 1MB limit",
        });
      }

      const logoUrl = await logoStorage.uploadLogo({
        operatorId,
        mimeType: normalizedMime,
        buffer: extracted.buffer,
        filename: extracted.filename,
      });

      const updated = await prisma.operator.update({
        where: { id: operatorId },
        data: { logoUrl },
        select: OPERATOR_SETTINGS_SELECT,
      });

      return res.json({
        success: true,
        data: {
          logoUrl: updated.logoUrl,
          operator: updated,
        },
      });
    } catch (error) {
      return res
        .status(500)
        .json({ success: false, error: "Failed to upload operator logo" });
    }
  });

  router.get(
    "/settings/payment-gateway",
    async (req: AuthRequest, res: Response) => {
      try {
        const operatorId = resolveScopedOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator ID is required" });
        }
        const resolver = requireGatewayResolver(gatewayResolver);
        const fallbackBaseUrl = req.get("host")
          ? `${req.protocol}://${req.get("host")}`
          : "";
        const settings = await resolver.getMaskedSettings(
          operatorId,
          fallbackBaseUrl
        );
        return res.json({ success: true, data: settings });
      } catch (error: any) {
        return res.status(500).json({
          success: false,
          error: error?.message || "Failed to load payment gateway settings",
        });
      }
    }
  );

  router.put(
    "/settings/payment-gateway",
    async (req: AuthRequest, res: Response) => {
      try {
        const operatorId = resolveScopedOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator ID is required" });
        }
        const { provider, paystack, bachs } = req.body ?? {};
        if (!provider || typeof provider !== "string") {
          return res
            .status(400)
            .json({ success: false, error: "Payment gateway is required" });
        }
        const resolver = requireGatewayResolver(gatewayResolver);
        const fallbackBaseUrl = req.get("host")
          ? `${req.protocol}://${req.get("host")}`
          : "";
        const settings = await resolver.saveSettings(
          operatorId,
          {
            provider: provider as any,
            paystack,
            bachs,
          },
          fallbackBaseUrl
        );
        return res.json({ success: true, data: settings });
      } catch (error: any) {
        return res.status(400).json({
          success: false,
          error: error?.message || "Failed to save payment gateway settings",
        });
      }
    }
  );

  router.post(
    "/settings/payment-gateway/test",
    async (req: AuthRequest, res: Response) => {
      try {
        const operatorId = resolveScopedOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator ID is required" });
        }
        const resolver = requireGatewayResolver(gatewayResolver);
        const { provider, paystack, bachs } = req.body ?? {};
        const override = provider ? { provider, paystack, bachs } : undefined;
        const result = await resolver.testConnection(operatorId, override);
        if (!result.ok) {
          return res.status(400).json({
            success: false,
            error: result.message || "Gateway connection failed",
          });
        }
        return res.json({ success: true, data: result });
      } catch (error: any) {
        if (error instanceof GatewayNotConfiguredError) {
          return res.status(400).json({ success: false, error: error.message });
        }
        return res.status(400).json({
          success: false,
          error: error?.message || "Gateway connection test failed",
        });
      }
    }
  );

  router.get("/vouchers", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }
      const statusParam =
        typeof req.query.status === "string"
          ? req.query.status.toUpperCase()
          : undefined;
      const status =
        statusParam === "ALL" ||
        statusParam === "UNUSED" ||
        statusParam === "USED" ||
        statusParam === "REDEEMED" ||
        statusParam === "EXPIRED"
          ? statusParam
          : undefined;
      const sortParam =
        typeof req.query.sort === "string" ? req.query.sort : undefined;
      const sort =
        sortParam === "newest" ||
        sortParam === "oldest" ||
        sortParam === "code_asc"
          ? sortParam
          : undefined;

      const data = await voucherService.listVouchers(operatorId, {
        status,
        planId:
          typeof req.query.planId === "string" && req.query.planId.trim() !== ""
            ? req.query.planId.trim()
            : undefined,
        batchId:
          typeof req.query.batchId === "string" &&
          req.query.batchId.trim() !== ""
            ? req.query.batchId.trim()
            : undefined,
        search:
          typeof req.query.search === "string" ? req.query.search : undefined,
        sort,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });

      return res.json({ success: true, data });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || "Failed to fetch vouchers",
      });
    }
  });

  router.get("/vouchers/batches", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }
      const batches = await voucherService.listBatches(operatorId);
      return res.json({ success: true, data: batches });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || "Failed to fetch voucher batches",
      });
    }
  });

  router.post(
    "/vouchers/batches",
    [
      body("planId").isString().trim().notEmpty(),
      body("quantity").isInt({ min: 1, max: 1000 }),
      body("routerId").optional({ nullable: true }).isString(),
      body("expiresAt").optional({ nullable: true }).isISO8601(),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({
            success: false,
            error: "Invalid voucher batch parameters",
            errors: errors.array(),
          });
        }

        const operatorId = resolveRequiredCreateOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator context required" });
        }

        const result = await voucherService.generateBatch(operatorId, {
          planId: req.body.planId,
          routerId: req.body.routerId ?? null,
          quantity: Number(req.body.quantity),
          expiresAt: req.body.expiresAt ?? null,
        });

        return res.status(201).json({ success: true, data: result });
      } catch (error: any) {
        if (error instanceof VoucherValidationError) {
          return res.status(400).json({ success: false, error: error.message });
        }
        if (
          error instanceof VoucherPlanNotFoundError ||
          error instanceof VoucherRouterNotFoundError
        ) {
          return res.status(404).json({ success: false, error: error.message });
        }
        if (error instanceof VoucherCodeExhaustedError) {
          return res.status(409).json({ success: false, error: error.message });
        }
        return res.status(500).json({
          success: false,
          error: error?.message || "Failed to generate voucher batch",
        });
      }
    }
  );

  router.post(
    "/vouchers/bulk-delete",
    [body("ids").isArray({ min: 1 }), body("ids.*").isString().trim().notEmpty()],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({
            success: false,
            error: "At least one voucher ID is required",
            errors: errors.array(),
          });
        }

        const operatorId = resolveScopedOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator context required" });
        }

        const result = await voucherService.deleteUnusedVouchers(
          operatorId,
          req.body.ids
        );
        return res.json({
          success: true,
          data: result,
          message: `Deleted ${result.deletedCount} voucher${result.deletedCount === 1 ? "" : "s"}`,
        });
      } catch (error: any) {
        if (error instanceof VoucherValidationError) {
          return res.status(400).json({ success: false, error: error.message });
        }
        if (error instanceof VoucherNotFoundError) {
          return res.status(404).json({ success: false, error: error.message });
        }
        if (error instanceof VoucherRedeemedDeleteError) {
          return res.status(409).json({ success: false, error: error.message });
        }
        return res.status(500).json({
          success: false,
          error: error?.message || "Failed to delete vouchers",
        });
      }
    }
  );

  router.delete(
    "/vouchers/batches/:id/unused",
    async (req: AuthRequest, res: Response) => {
      try {
        const operatorId = resolveScopedOperatorId(req);
        if (!operatorId) {
          return res
            .status(400)
            .json({ success: false, error: "Operator context required" });
        }

        const result = await voucherService.deleteUnusedBatchVouchers(
          operatorId,
          req.params.id
        );
        return res.json({
          success: true,
          data: result,
          message: `Deleted ${result.deletedCount} unused voucher${result.deletedCount === 1 ? "" : "s"}`,
        });
      } catch (error: any) {
        if (error instanceof VoucherValidationError) {
          return res.status(400).json({ success: false, error: error.message });
        }
        if (error instanceof VoucherBatchNotFoundError) {
          return res.status(404).json({ success: false, error: error.message });
        }
        return res.status(500).json({
          success: false,
          error: error?.message || "Failed to delete unused batch vouchers",
        });
      }
    }
  );

  router.delete("/vouchers/:id", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }

      const result = await voucherService.deleteUnusedVoucher(
        operatorId,
        req.params.id
      );
      return res.json({
        success: true,
        data: result,
        message: "Voucher deleted",
      });
    } catch (error: any) {
      if (error instanceof VoucherValidationError) {
        return res.status(400).json({ success: false, error: error.message });
      }
      if (error instanceof VoucherNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      if (error instanceof VoucherRedeemedDeleteError) {
        return res.status(409).json({ success: false, error: error.message });
      }
      return res.status(500).json({
        success: false,
        error: error?.message || "Failed to delete voucher",
      });
    }
  });

  router.get("/billing", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }
      const summary = await subscriptionService.getBillingSummary(operatorId);
      return res.json({ success: true, data: summary });
    } catch (error: any) {
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      return res.status(500).json({
        success: false,
        error: error?.message || "Failed to load billing summary",
      });
    }
  });

  router.post("/billing/checkout", async (req: AuthRequest, res: Response) => {
    try {
      const operatorId = resolveScopedOperatorId(req);
      if (!operatorId) {
        return res
          .status(400)
          .json({ success: false, error: "Operator context required" });
      }
      const checkout = await subscriptionService.initiateCheckout(
        operatorId,
        req.user?.email ?? undefined
      );
      return res.json({ success: true, data: checkout });
    } catch (error: any) {
      if (error instanceof OperatorNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      return res.status(500).json({
        success: false,
        error: error?.message || "Failed to initiate subscription checkout",
      });
    }
  });

  return router;
}

async function checkPostgresHealth(prisma: PrismaClient) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: "ok" as const, message: "Connected" };
  } catch (error: any) {
    return {
      status: "error" as const,
      message: error?.message || "Database connection error",
    };
  }
}

async function checkWireguardHealth(wireguard: WireguardClient) {
  try {
    return await wireguard.checkHealth();
  } catch (error: any) {
    return {
      status: "error" as const,
      message: error?.message || "WireGuard check failed",
    };
  }
}

function requireGatewayResolver(
  gatewayResolver?: GatewayResolver
): GatewayResolver {
  if (!gatewayResolver) {
    throw new GatewayNotConfiguredError("Online payments not yet configured");
  }
  return gatewayResolver;
}

function checkBachsHealth(bachsConfigured: boolean) {
  if (bachsConfigured) {
    return { status: "ok" as const, message: "Configured" };
  }
  return { status: "error" as const, message: "BACHS_API_KEY is not set" };
}

export default createAdminRouter();
