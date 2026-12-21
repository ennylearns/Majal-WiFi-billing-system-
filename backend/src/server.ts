import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import cron from "node-cron";

import { createAuthRouter } from "./routes/auth";
import { createAdminRouter } from "./routes/admin";
import wireguardService from "./services/wireguardService";
import { createPublicRouter } from "./routes/public";
import { createPaymentsRouter } from "./routes/payments";
import { createBillingRouter } from "./routes/billing";
import { createPlatformRouter } from "./routes/platform";

import { prisma } from "./database/db";
import { errorHandler } from "./middleware/errorHandler";
import sessionService from "./services/sessionService";
import routerService from "./services/routerService";
import { GatewayResolver } from "./services/gatewayResolver";
import { PaymentService } from "./services/paymentService";
import {
  SubscriptionService,
  createPlatformBillingGateway,
} from "./services/subscriptionService";
import { VoucherService } from "./services/voucherService";

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 5000;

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
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true }));

const platformApiKey = (
  process.env.PLATFORM_BACHS_API_KEY ||
  process.env.BACHS_API_KEY ||
  ""
).trim();
const bachsPaymentMethods = process.env.BACHS_PAYMENT_METHODS?.split(",")
  .map((m) => m.trim())
  .filter(Boolean);

const platformGateway = createPlatformBillingGateway({
  apiKey: platformApiKey,
  webhookSecret:
    process.env.PLATFORM_BACHS_WEBHOOK_SECRET ||
    process.env.BACHS_WEBHOOK_SECRET,
  paymentMethods: bachsPaymentMethods,
  frontendUrl: process.env.FRONTEND_URL,
  successUrl: process.env.PLATFORM_BACHS_SUCCESS_URL,
  cancelUrl: process.env.PLATFORM_BACHS_CANCEL_URL,
  fetchFn: fetch,
  clock: Date.now,
});

const subscriptionService = new SubscriptionService(prisma, {
  platformGateway,
});
const gatewayResolver = new GatewayResolver(prisma, {
  fetchFn: fetch,
  clock: Date.now,
  encryptionKey: process.env.CREDENTIALS_ENCRYPTION_KEY ?? "",
  apiDomain: process.env.API_DOMAIN,
  frontendUrl: process.env.FRONTEND_URL,
  bachsSuccessUrl: process.env.BACHS_SUCCESS_URL,
  bachsCancelUrl: process.env.BACHS_CANCEL_URL,
  bachsPaymentMethods,
});
const paymentService = new PaymentService(
  prisma,
  undefined,
  sessionService,
  gatewayResolver,
  subscriptionService
);
const voucherService = new VoucherService(prisma, {
  sessionService,
  subscriptionService,
});

app.use("/api/auth", createAuthRouter({ prisma }));
app.use(
  "/api/admin",
  createAdminRouter({
    prisma,
    sessionService,
    routerService,
    paymentService,
    wireguard: wireguardService,
    bachsConfigured: Boolean(process.env.BACHS_API_KEY?.trim()),
    gatewayResolver,
    subscriptionService,
    voucherService,
  })
);
app.use(
  "/api/public",
  createPublicRouter({
    prisma,
    sessionService,
    paymentService,
    subscriptionService,
    voucherService,
  })
);
app.use("/api/payments", createPaymentsRouter({ prisma, paymentService }));
app.use("/api/billing", createBillingRouter({ subscriptionService }));
app.use("/api/platform", createPlatformRouter({ prisma, subscriptionService }));

app.get("/health", (req, res) => {
  res.json({ status: "OK", timestamp: new Date().toISOString() });
});

app.use(errorHandler);

cron.schedule("* * * * *", () => {
  void sessionService.cleanupExpiredSessions();
});

cron.schedule("0 8 * * *", () => {
  void subscriptionService.runSubscriptionSweep();
});

app.listen(PORT, () => {
  console.log(`🚀 MAJAL ISP Server running on port ${PORT}`);
  console.log(`📱 Environment: ${process.env.NODE_ENV}`);
});

export default app;
