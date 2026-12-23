import express, { Express } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createAuthRouter } from "./routes/auth";
import { createAdminRouter } from "./routes/admin";
import { createPublicRouter } from "./routes/public";
import { createPaymentsRouter } from "./routes/payments";
import { createBillingRouter } from "./routes/billing";
import { createPlatformRouter } from "./routes/platform";
import { errorHandler } from "./middleware/errorHandler";
import {
  BackendServices,
  BackendServicesOverrides,
  createBackendServices,
} from "./composition";

export { BackendServices, BackendServicesOverrides, createBackendServices };

export function createApp(overrides: BackendServicesOverrides = {}): Express {
  const services = createBackendServices(overrides);
  const app = express();
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.FRONTEND_URL || "http://localhost:3000",
      credentials: true,
    })
  );

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === "development" ? 1000 : 100,
    skip: (req) => {
      return (
        process.env.NODE_ENV === "development" && req.path.includes("/auth/")
      );
    },
  });
  app.use(limiter);

  app.use(
    express.json({
      limit: "10mb",
      verify: (req: express.Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));

  app.use("/api/auth", createAuthRouter(services));
  app.use("/api/admin", createAdminRouter(services));
  app.use("/api/public", createPublicRouter(services));
  app.use("/api/payments", createPaymentsRouter(services));
  app.use("/api/billing", createBillingRouter(services));
  app.use("/api/platform", createPlatformRouter(services));

  app.get("/health", (_req, res) => {
    res.json({ status: "OK", timestamp: new Date().toISOString() });
  });

  app.use(errorHandler);

  return app;
}
