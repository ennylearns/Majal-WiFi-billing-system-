import { PrismaClient } from '@prisma/client';
import {
  decryptCredentials,
  encryptCredentials,
  MaskedSecret,
  maskSecret,
} from './credentialEncryption';
import {
  BachsGateway,
  GatewayConnectionResult,
  PaymentGateway,
  PaystackGateway,
} from './paymentGateway';

export type PaymentGatewayType = 'PAYSTACK' | 'BACHS';

export class GatewayNotConfiguredError extends Error {
  constructor(message = 'Online payments not yet configured') {
    super(message);
    this.name = 'GatewayNotConfiguredError';
  }
}

export class GatewayProviderMismatchError extends Error {
  constructor(message = 'Payment gateway is not active for this operator') {
    super(message);
    this.name = 'GatewayProviderMismatchError';
  }
}

export interface StoredGatewayConfig {
  provider: PaymentGatewayType;
  paystack?: {
    publicKey?: string;
    secretKey?: string;
  };
  bachs?: {
    apiKey?: string;
    webhookSecret?: string;
  };
}

export interface SaveGatewaySettingsInput {
  provider: PaymentGatewayType;
  paystack?: {
    publicKey?: string;
    secretKey?: string;
  };
  bachs?: {
    apiKey?: string;
    webhookSecret?: string;
  };
}

export interface MaskedGatewaySettings {
  operatorId: string;
  provider: PaymentGatewayType | null;
  isConfigured: boolean;
  paystack: {
    publicKey: string | null;
    secretKey: MaskedSecret;
  };
  bachs: {
    apiKey: MaskedSecret;
    webhookSecret: MaskedSecret;
  };
  webhookUrls: {
    paystack: string;
    bachs: string;
  };
}

export function normalizePaymentGateway(raw: string): PaymentGatewayType {
  const upper = raw.trim().toUpperCase();
  if (upper === 'PAYSTACK') return 'PAYSTACK';
  if (upper === 'BACHS' || upper === 'BACHS.IO') return 'BACHS';
  throw new Error('Unsupported payment gateway');
}

export function resolveWebhookBaseUrl(fallbackBaseUrl?: string, apiDomain?: string): string {
  const configuredDomain = apiDomain?.trim();
  if (configuredDomain) {
    const trimmed = configuredDomain.replace(/\/+$/, '');
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  }
  const fallback = fallbackBaseUrl?.trim().replace(/\/+$/, '');
  return fallback || '';
}

export interface GatewayResolverConfig {
  fetchFn: typeof fetch;
  clock: () => number;
  encryptionKey: string;
  apiDomain?: string;
  frontendUrl?: string;
  bachsSuccessUrl?: string;
  bachsCancelUrl?: string;
  bachsPaymentMethods?: string[];
}

export class GatewayResolver {
  private readonly prisma: PrismaClient;
  private readonly fetchFn: typeof fetch;
  private readonly clock: () => number;
  private readonly encryptionKey: string;
  private readonly apiDomain?: string;
  private readonly frontendUrl?: string;
  private readonly bachsSuccessUrl?: string;
  private readonly bachsCancelUrl?: string;
  private readonly bachsPaymentMethods?: string[];

  constructor(prismaClient: PrismaClient, config: GatewayResolverConfig) {
    if (!prismaClient) {
      throw new Error('prismaClient is required');
    }
    if (typeof config?.fetchFn !== 'function') {
      throw new Error('fetchFn is required');
    }
    if (typeof config?.clock !== 'function') {
      throw new Error('clock is required');
    }
    if (typeof config?.encryptionKey !== 'string') {
      throw new Error('encryptionKey is required');
    }
    this.prisma = prismaClient;
    this.fetchFn = config.fetchFn;
    this.clock = config.clock;
    this.encryptionKey = config.encryptionKey;
    this.apiDomain = config.apiDomain;
    this.frontendUrl = config.frontendUrl;
    this.bachsSuccessUrl = config.bachsSuccessUrl;
    this.bachsCancelUrl = config.bachsCancelUrl;
    this.bachsPaymentMethods = config.bachsPaymentMethods;
  }

  private buildGatewayFromConfig(
    provider: PaymentGatewayType,
    config: StoredGatewayConfig
  ): PaymentGateway {
    if (provider === 'PAYSTACK') {
      const secretKey = config.paystack?.secretKey?.trim() ?? '';
      if (!secretKey) {
        throw new GatewayNotConfiguredError('Online payments not yet configured');
      }
      return new PaystackGateway({
        secretKey,
        fetchFn: this.fetchFn,
        clock: this.clock,
        callbackUrl: this.frontendUrl,
      });
    }

    const apiKey = config.bachs?.apiKey?.trim() ?? '';
    const webhookSecret = config.bachs?.webhookSecret?.trim() ?? '';
    if (!apiKey) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }
    return new BachsGateway({
      apiKey,
      webhookSecret: webhookSecret || undefined,
      fetchFn: this.fetchFn,
      clock: this.clock,
      frontendUrl: this.frontendUrl,
      successUrl: this.bachsSuccessUrl,
      cancelUrl: this.bachsCancelUrl,
      paymentMethods: this.bachsPaymentMethods,
    });
  }

  private readStoredConfig(encryptedPaymentConfig?: string | null): StoredGatewayConfig | null {
    if (!encryptedPaymentConfig) {
      return null;
    }
    return decryptCredentials<StoredGatewayConfig>(encryptedPaymentConfig, this.encryptionKey);
  }

  async resolveForOperator(
    operatorId: string
  ): Promise<{ provider: PaymentGatewayType; gateway: PaymentGateway }> {
    if (!this.prisma?.operator) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        activePaymentProvider: true,
        encryptedPaymentConfig: true,
      },
    });

    if (
      !operator ||
      !operator.activePaymentProvider ||
      !operator.encryptedPaymentConfig
    ) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }

    const provider = normalizePaymentGateway(operator.activePaymentProvider);
    const config = this.readStoredConfig(operator.encryptedPaymentConfig);
    if (!config) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }

    const gateway = this.buildGatewayFromConfig(provider, config);
    return { provider, gateway };
  }

  async resolveForWebhook(
    operatorId: string,
    providerParam: string
  ): Promise<{ provider: PaymentGatewayType; gateway: PaymentGateway }> {
    const requestedProvider = normalizePaymentGateway(providerParam);
    if (!this.prisma?.operator) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        activePaymentProvider: true,
        encryptedPaymentConfig: true,
      },
    });

    if (
      !operator ||
      !operator.activePaymentProvider ||
      !operator.encryptedPaymentConfig
    ) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }

    const activeProvider = normalizePaymentGateway(operator.activePaymentProvider);
    if (activeProvider !== requestedProvider) {
      throw new GatewayProviderMismatchError('Payment gateway is not active for this operator');
    }

    const config = this.readStoredConfig(operator.encryptedPaymentConfig);
    if (!config) {
      throw new GatewayNotConfiguredError('Online payments not yet configured');
    }

    const gateway = this.buildGatewayFromConfig(activeProvider, config);
    return { provider: activeProvider, gateway };
  }

  async getMaskedSettings(
    operatorId: string,
    fallbackBaseUrl?: string
  ): Promise<MaskedGatewaySettings> {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        activePaymentProvider: true,
        encryptedPaymentConfig: true,
      },
    });

    if (!operator) {
      throw new Error('Operator not found');
    }

    const config = this.readStoredConfig(operator.encryptedPaymentConfig);
    const provider = operator.activePaymentProvider
      ? normalizePaymentGateway(operator.activePaymentProvider)
      : null;

    const isConfigured = Boolean(
      provider &&
        config &&
        ((provider === 'PAYSTACK' && Boolean(config.paystack?.secretKey?.trim())) ||
          (provider === 'BACHS' && Boolean(config.bachs?.apiKey?.trim())))
    );

    const webhookBaseUrl = resolveWebhookBaseUrl(fallbackBaseUrl, this.apiDomain);

    return {
      operatorId,
      provider,
      isConfigured,
      paystack: {
        publicKey: config?.paystack?.publicKey?.trim() || null,
        secretKey: maskSecret(config?.paystack?.secretKey),
      },
      bachs: {
        apiKey: maskSecret(config?.bachs?.apiKey),
        webhookSecret: maskSecret(config?.bachs?.webhookSecret),
      },
      webhookUrls: {
        paystack: `${webhookBaseUrl}/api/payments/webhook/${operatorId}/paystack`,
        bachs: `${webhookBaseUrl}/api/payments/webhook/${operatorId}/bachs`,
      },
    };
  }

  async saveSettings(
    operatorId: string,
    input: SaveGatewaySettingsInput,
    fallbackBaseUrl?: string
  ): Promise<MaskedGatewaySettings> {
    const operator = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      select: {
        id: true,
        encryptedPaymentConfig: true,
      },
    });

    if (!operator) {
      throw new Error('Operator not found');
    }

    const provider = normalizePaymentGateway(input.provider);
    const existing = this.readStoredConfig(operator.encryptedPaymentConfig);

    const nextConfig: StoredGatewayConfig = {
      provider,
      paystack: {
        publicKey:
          input.paystack?.publicKey !== undefined
            ? input.paystack.publicKey.trim()
            : existing?.paystack?.publicKey,
        secretKey:
          input.paystack?.secretKey?.trim() || existing?.paystack?.secretKey,
      },
      bachs: {
        apiKey: input.bachs?.apiKey?.trim() || existing?.bachs?.apiKey,
        webhookSecret:
          input.bachs?.webhookSecret?.trim() || existing?.bachs?.webhookSecret,
      },
    };

    if (provider === 'PAYSTACK') {
      const secretKey = nextConfig.paystack?.secretKey?.trim() ?? '';
      if (!secretKey) {
        throw new Error('Paystack secret key is required');
      }
      if (!secretKey.startsWith('sk_test_') && !secretKey.startsWith('sk_live_')) {
        throw new Error('Invalid Paystack secret key: must start with sk_test_ or sk_live_');
      }
    } else {
      const apiKey = nextConfig.bachs?.apiKey?.trim() ?? '';
      if (!apiKey) {
        throw new Error('Bachs API key is required');
      }
      if (!apiKey.startsWith('sk_sandbox_') && !apiKey.startsWith('sk_live_')) {
        throw new Error('Invalid BACHS_API_KEY: must start with sk_sandbox_ or sk_live_');
      }
    }

    const encryptedPaymentConfig = encryptCredentials(
      nextConfig as unknown as Record<string, unknown>,
      this.encryptionKey
    );

    await this.prisma.operator.update({
      where: { id: operatorId },
      data: {
        activePaymentProvider: provider,
        encryptedPaymentConfig,
      },
    });

    return this.getMaskedSettings(operatorId, fallbackBaseUrl);
  }

  async testConnection(
    operatorId: string,
    overrideInput?: Partial<SaveGatewaySettingsInput>
  ): Promise<GatewayConnectionResult> {
    if (overrideInput?.provider) {
      const provider = normalizePaymentGateway(overrideInput.provider);
      const operator = await this.prisma.operator.findUnique({
        where: { id: operatorId },
        select: { encryptedPaymentConfig: true },
      });
      const existing = this.readStoredConfig(operator?.encryptedPaymentConfig);
      const merged: StoredGatewayConfig = {
        provider,
        paystack: {
          publicKey: overrideInput.paystack?.publicKey ?? existing?.paystack?.publicKey,
          secretKey: overrideInput.paystack?.secretKey?.trim() || existing?.paystack?.secretKey,
        },
        bachs: {
          apiKey: overrideInput.bachs?.apiKey?.trim() || existing?.bachs?.apiKey,
          webhookSecret:
            overrideInput.bachs?.webhookSecret?.trim() || existing?.bachs?.webhookSecret,
        },
      };
      const gateway = this.buildGatewayFromConfig(provider, merged);
      if (!gateway.testConnection) {
        return { ok: false, message: 'Connection test not supported for provider' };
      }
      return gateway.testConnection();
    }

    const { gateway } = await this.resolveForOperator(operatorId);
    if (!gateway.testConnection) {
      return { ok: false, message: 'Connection test not supported for provider' };
    }
    return gateway.testConnection();
  }
}
