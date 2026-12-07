import express, { Request, Response } from 'express';
import defaultSubscriptionService, {
  InvalidSubscriptionWebhookError,
  SubscriptionPaymentNotFoundError,
  SubscriptionService,
} from '../services/subscriptionService';

export interface BillingRouterDeps {
  subscriptionService?: SubscriptionService;
}

export function createBillingRouter(deps: BillingRouterDeps = {}) {
  const subscriptionService = deps.subscriptionService ?? defaultSubscriptionService;
  const router = express.Router();

  router.post('/webhook/bachs', async (req: Request, res: Response) => {
    try {
      const signature =
        (req.headers['x-bachs-signature-v2'] as string) ||
        (req.headers['x-bachs-signature'] as string) ||
        '';
      const timestamp = (req.headers['x-bachs-timestamp'] as string) || undefined;
      const rawBody = (req as any).rawBody ?? req.body;

      await subscriptionService.handlePlatformWebhook(rawBody, signature, timestamp);
      return res.status(200).send('OK');
    } catch (error: any) {
      if (error instanceof InvalidSubscriptionWebhookError) {
        return res.status(401).json({ success: false, error: error.message });
      }
      if (error instanceof SubscriptionPaymentNotFoundError) {
        return res.status(404).json({ success: false, error: error.message });
      }
      return res.status(500).json({ success: false, error: 'Webhook processing failed' });
    }
  });

  return router;
}

export default createBillingRouter();
