import { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from './database/db';
import wireguardService from './services/wireguardService';
import { WireguardClient } from './services/wireguardClient';
import {
  RouterService,
  resolveProvisioningConfigFromEnv,
} from './services/routerService';
import { SessionService } from './services/sessionService';
import {
  SubscriptionService,
  createPlatformBillingGateway,
} from './services/subscriptionService';
import { GatewayResolver } from './services/gatewayResolver';
import { PaymentService } from './services/paymentService';
import { VoucherService } from './services/voucherService';
import { UserAuthService } from './services/userAuthService';
import defaultLogoStorage, { LogoStorage } from './services/logoStorage';
import { OperatorService } from './services/operatorService';

export interface BackendServices {
  prisma: PrismaClient;
  wireguard: WireguardClient;
  routerService: RouterService;
  sessionService: SessionService;
  subscriptionService: SubscriptionService;
  gatewayResolver: GatewayResolver;
  paymentService: PaymentService;
  voucherService: VoucherService;
  userAuthService: UserAuthService;
  logoStorage: LogoStorage;
  operatorService: OperatorService;
  bachsConfigured: boolean;
}

export interface BackendServicesOverrides extends Partial<BackendServices> {
  now?: () => Date;
}

function parseBachsPaymentMethods(raw?: string): string[] | undefined {
  return raw
    ?.split(',')
    .map((method) => method.trim())
    .filter(Boolean);
}

export function createBackendServices(
  overrides: BackendServicesOverrides = {}
): BackendServices {
  const prisma = overrides.prisma ?? defaultPrisma;
  const wireguard = overrides.wireguard ?? wireguardService;
  const logoStorage = overrides.logoStorage ?? defaultLogoStorage;
  const bachsConfigured =
    overrides.bachsConfigured ?? Boolean(process.env.BACHS_API_KEY?.trim());

  const bachsPaymentMethods = parseBachsPaymentMethods(
    process.env.BACHS_PAYMENT_METHODS
  );
  const platformApiKey = (
    process.env.PLATFORM_BACHS_API_KEY ||
    process.env.BACHS_API_KEY ||
    ''
  ).trim();

  const subscriptionService =
    overrides.subscriptionService ??
    new SubscriptionService(prisma, {
      platformGateway: createPlatformBillingGateway({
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
      }),
    });

  const sessionService =
    overrides.sessionService ?? new SessionService(prisma);

  const routerService =
    overrides.routerService ??
    new RouterService(
      prisma,
      wireguard,
      undefined,
      undefined,
      resolveProvisioningConfigFromEnv()
    );

  const gatewayResolver =
    overrides.gatewayResolver ??
    new GatewayResolver(prisma, {
      fetchFn: fetch,
      clock: Date.now,
      encryptionKey: process.env.CREDENTIALS_ENCRYPTION_KEY ?? '',
      apiDomain: process.env.API_DOMAIN,
      frontendUrl: process.env.FRONTEND_URL,
      bachsSuccessUrl: process.env.BACHS_SUCCESS_URL,
      bachsCancelUrl: process.env.BACHS_CANCEL_URL,
      bachsPaymentMethods,
    });

  const paymentService =
    overrides.paymentService ??
    new PaymentService(
      prisma,
      undefined,
      sessionService,
      gatewayResolver,
      subscriptionService
    );

  const voucherService =
    overrides.voucherService ??
    new VoucherService(prisma, {
      now: overrides.now,
      sessionService,
      subscriptionService,
    });

  const userAuthService =
    overrides.userAuthService ?? new UserAuthService(prisma, sessionService);

  const operatorService =
    overrides.operatorService ??
    new OperatorService(prisma, subscriptionService, logoStorage);

  return {
    prisma,
    wireguard,
    routerService,
    sessionService,
    subscriptionService,
    gatewayResolver,
    paymentService,
    voucherService,
    userAuthService,
    logoStorage,
    operatorService,
    bachsConfigured,
  };
}
