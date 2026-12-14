import express, { Request, Response } from "express";
import { PrismaClient } from "@prisma/client";
import { body, validationResult } from "express-validator";
import defaultPaymentService, {
  CrossOperatorWebhookError,
  OperatorSubscriptionLockedError,
  PaymentService,
} from "../services/paymentService";
import {
  GatewayNotConfiguredError,
  GatewayProviderMismatchError,
} from "../services/gatewayResolver";
import { isValidMac } from "../services/sessionService";

export interface PaymentsRouterDeps {
  paymentService?: PaymentService;
  prisma?: PrismaClient;
}

export function createPaymentsRouter(
  depsOrService?: PaymentService | PaymentsRouterDeps
) {
  let paymentService = defaultPaymentService;

  if (depsOrService instanceof PaymentService) {
    paymentService = depsOrService;
  } else if (depsOrService && typeof depsOrService === "object") {
    paymentService =
      depsOrService.paymentService ??
      (depsOrService.prisma
        ? new PaymentService(depsOrService.prisma)
        : defaultPaymentService);
  }

  const router = express.Router();

  router.post(
    "/",
    [
      body("phone")
        .optional()
        .isMobilePhone("any")
        .withMessage("Valid phone number required"),
      body("planId").isUUID().withMessage("Valid plan ID required"),
      body("amount").isFloat({ min: 1 }).withMessage("Valid amount required"),
      body("email").optional().isEmail().withMessage("Valid email required"),
      body("macAddress")
        .optional()
        .custom((val) => !val || isValidMac(val))
        .withMessage("Valid MAC address required"),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res
            .status(400)
            .json({ success: false, errors: errors.array() });
        }

        const { phone, planId, amount, email, macAddress } = req.body;

        const result = await paymentService.initiatePayment({
          phone,
          planId,
          amount,
          email,
          macAddress,
        });

        res.json({
          success: true,
          data: {
            reference: result.reference,
            access_code: result.access_code,
            ...(result.authorization_url
              ? { authorization_url: result.authorization_url }
              : {}),
          },
          reference: result.reference,
          access_code: result.access_code,
        });
      } catch (error: any) {
        if (error instanceof OperatorSubscriptionLockedError) {
          return res.status(503).json({
            success: false,
            code: "SERVICE_UNAVAILABLE",
            error: error.message,
          });
        }
        if (error instanceof GatewayNotConfiguredError) {
          return res.status(400).json({
            success: false,
            code: "GATEWAY_NOT_CONFIGURED",
            error: error.message,
          });
        }
        if (error.message === "Plan not found or inactive") {
          return res.status(404).json({ success: false, error: error.message });
        }
        if (
          error.message === "At least one of phone or email must be provided"
        ) {
          return res.status(400).json({ success: false, error: error.message });
        }
        console.error("Payment initiation error:", error);
        res
          .status(500)
          .json({ success: false, error: "Payment initiation failed" });
      }
    }
  );

  router.get(
    "/status/:checkoutRequestId",
    async (req: Request, res: Response) => {
      try {
        const { checkoutRequestId } = req.params;
        const phone = req.query.phone as string | undefined;
        const email = req.query.email as string | undefined;
        const customerInfo = phone || email ? { phone, email } : undefined;
        const result = await paymentService.checkStatus(
          checkoutRequestId,
          customerInfo
        );

        res.json({ success: true, data: result });
      } catch (error: any) {
        if (error.message === "Payment not found") {
          return res
            .status(404)
            .json({ success: false, error: "Payment not found" });
        }
        console.error("Payment status check error:", error);
        res
          .status(500)
          .json({ success: false, error: "Failed to check payment status" });
      }
    }
  );

  router.post(
    "/webhook/:operatorId/:provider",
    async (req: Request, res: Response) => {
      try {
        const { operatorId, provider } = req.params;
        const normalizedProvider = provider.trim().toLowerCase();
        const signature =
          normalizedProvider === "paystack"
            ? (req.headers["x-paystack-signature"] as string) || ""
            : (req.headers["x-bachs-signature-v2"] as string) ||
              (req.headers["x-bachs-signature"] as string) ||
              "";
        const timestamp =
          (req.headers["x-bachs-timestamp"] as string) || undefined;
        const rawBody = (req as any).rawBody ?? req.body;

        await paymentService.handleOperatorWebhook(
          operatorId,
          provider,
          rawBody,
          signature,
          timestamp
        );
        return res.status(200).send("OK");
      } catch (error: any) {
        if (error?.message === "Invalid webhook signature") {
          return res
            .status(401)
            .json({ success: false, error: "Invalid webhook signature" });
        }
        if (error?.message === "Payment not found") {
          return res
            .status(404)
            .json({ success: false, error: "Payment not found" });
        }
        if (error instanceof CrossOperatorWebhookError) {
          return res.status(403).json({ success: false, error: error.message });
        }
        if (error?.message === "Payment not found") {
          return res
            .status(404)
            .json({ success: false, error: "Payment not found" });
        }
        if (
          error instanceof GatewayNotConfiguredError ||
          error instanceof GatewayProviderMismatchError ||
          error?.message === "Unsupported payment gateway"
        ) {
          return res.status(400).json({ success: false, error: error.message });
        }
        console.error("Operator payment webhook error:", error);
        return res
          .status(500)
          .json({ success: false, error: "Webhook processing failed" });
      }
    }
  );

  router.post("/webhook", async (req: Request, res: Response) => {
    try {
      const signature =
        (req.headers["x-bachs-signature-v2"] as string) ||
        (req.headers["x-bachs-signature"] as string) ||
        "";
      const timestamp =
        (req.headers["x-bachs-timestamp"] as string) || undefined;
      const rawBody = (req as any).rawBody ?? req.body;
      await paymentService.handleWebhook(rawBody, signature, timestamp);
      return res.status(200).send("OK");
    } catch (error: any) {
      if (error?.message === "Invalid webhook signature") {
        return res
          .status(401)
          .json({ success: false, error: "Invalid webhook signature" });
      }
      if (error?.message === "Payment not found") {
        return res
          .status(404)
          .json({ success: false, error: "Payment not found" });
      }
      console.error("Payment webhook error:", error);
      return res
        .status(500)
        .json({ success: false, error: "Webhook processing failed" });
    }
  });

  return router;
}

export default createPaymentsRouter();
