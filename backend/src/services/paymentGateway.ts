import crypto from 'crypto';

export interface InitiatePaymentParams {
  email: string;
  amount: number;
  planId: string;
  paymentId: string;
  metadata?: Record<string, any>;
}

export interface InitiatePaymentResult {
  reference: string;
  access_code: string;
  accessCode?: string;
  authorization_url?: string;
  checkoutUrl?: string;
}

export interface VerifyPaymentResult {
  status: string;
  amount: number;
  reference?: string;
  paidAt?: Date | string;
  metadata?: Record<string, any>;
}

export interface PaymentGateway {
  initiateTransaction(
    paramsOrEmail: InitiatePaymentParams | string,
    amount?: number,
    planId?: string,
    paymentId?: string,
    metadata?: Record<string, any>
  ): Promise<InitiatePaymentResult>;

  verifyTransaction(reference: string): Promise<VerifyPaymentResult>;

  verifyWebhookSignature(rawBody: string | Buffer | any, signature: string, timestamp?: string): boolean;
  verifySignature?(rawBody: string | Buffer | any, signature: string, timestamp?: string): boolean;
}

export function parseInitiatePaymentParams(
  paramsOrEmail: InitiatePaymentParams | string,
  amount?: number,
  planId?: string,
  paymentId?: string,
  metadata?: Record<string, any>
): InitiatePaymentParams {
  if (typeof paramsOrEmail === 'object') {
    return paramsOrEmail;
  }
  return {
    email: paramsOrEmail,
    amount: amount ?? 0,
    planId: planId ?? '',
    paymentId: paymentId ?? '',
    metadata
  };
}

export function createInitiatePaymentResult(
  reference: string,
  accessCode: string,
  authorizationUrl?: string
): InitiatePaymentResult {
  const result: InitiatePaymentResult = {
    reference,
    access_code: accessCode,
    ...(authorizationUrl ? { authorization_url: authorizationUrl } : {})
  };

  Object.defineProperty(result, 'accessCode', {
    get() {
      return this.access_code;
    },
    enumerable: false
  });

  Object.defineProperty(result, 'checkoutUrl', {
    get() {
      return this.authorization_url;
    },
    enumerable: false
  });

  return result;
}

export interface BachsGatewayOptions {
  apiKey?: string;
  webhookSecret?: string;
  baseURL?: string;
  paymentMethods?: string[];
}

export class BachsGateway implements PaymentGateway {
  private readonly baseURL: string;
  private readonly apiKey: string;
  private readonly configuredWebhookSecret?: string;
  private readonly configuredPaymentMethods?: string[];

  constructor(options: BachsGatewayOptions = {}) {
    const isMockMode = process.env.MOCK_SERVICES === 'true';
    const apiKey = options.apiKey ?? process.env.BACHS_API_KEY ?? '';

    if (!isMockMode) {
      if (!apiKey) {
        throw new Error('BACHS_API_KEY is required in non-mock mode');
      }
      if (!apiKey.startsWith('sk_sandbox_') && !apiKey.startsWith('sk_live_')) {
        throw new Error('Invalid BACHS_API_KEY: must start with sk_sandbox_ or sk_live_');
      }
    }

    this.apiKey = apiKey;
    this.configuredWebhookSecret = options.webhookSecret;
    this.configuredPaymentMethods = options.paymentMethods;

    if (options.baseURL) {
      this.baseURL = options.baseURL;
    } else if (apiKey.startsWith('sk_live_')) {
      this.baseURL = 'https://api.bachs.io';
    } else {
      this.baseURL = 'https://sandbox-api.bachs.io';
    }
  }

  getBaseURL(): string {
    return this.baseURL;
  }

  private get webhookSecret(): string {
    return (
      this.configuredWebhookSecret ??
      process.env.BACHS_WEBHOOK_SECRET ??
      (process.env.MOCK_SERVICES === 'true' ? 'mock_bachs_webhook_secret' : '')
    );
  }

  createWebhookSignature(rawBody: string | Buffer | any, timestamp: string): string {
    const payload = Buffer.isBuffer(rawBody)
      ? rawBody.toString('utf8')
      : typeof rawBody === 'string'
        ? rawBody
        : JSON.stringify(rawBody);

    return crypto
      .createHmac('sha256', this.webhookSecret)
      .update(`${timestamp}.${payload}`)
      .digest('hex');
  }

  verifyWebhookSignature(rawBody: string | Buffer | any, signature: string, timestamp?: string): boolean {
    const secret = this.webhookSecret;
    if (!signature || !secret) {
      return false;
    }

    let effectiveTimestamp = timestamp;
    const candidateSignatures: string[] = [];

    if (signature.includes(',')) {
      for (const part of signature.split(',')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const key = part.slice(0, eqIdx).trim();
        const val = part.slice(eqIdx + 1).trim();
        if (key === 't' && !effectiveTimestamp) {
          effectiveTimestamp = val;
        } else if (key === 'v1' && val) {
          candidateSignatures.push(val);
        }
      }
    } else {
      candidateSignatures.push(signature.trim());
    }

    if (!effectiveTimestamp || candidateSignatures.length === 0) {
      return false;
    }

    const parsedTimestamp = Number(effectiveTimestamp);
    if (!Number.isFinite(parsedTimestamp)) {
      return false;
    }

    if (Math.abs(Date.now() / 1000 - parsedTimestamp) > 300) {
      return false;
    }

    const payload = Buffer.isBuffer(rawBody)
      ? rawBody.toString('utf8')
      : typeof rawBody === 'string'
        ? rawBody
        : JSON.stringify(rawBody);

    const expectedHash = crypto
      .createHmac('sha256', secret)
      .update(`${effectiveTimestamp}.${payload}`)
      .digest('hex');

    const expectedBuffer = Buffer.from(expectedHash, 'utf8');
    return candidateSignatures.some((sig) => {
      const actualBuffer = Buffer.from(sig, 'utf8');
      return (
        expectedBuffer.length === actualBuffer.length &&
        crypto.timingSafeEqual(expectedBuffer, actualBuffer)
      );
    });
  }

  verifySignature(rawBody: string | Buffer | any, signature: string, timestamp?: string): boolean {
    return this.verifyWebhookSignature(rawBody, signature, timestamp);
  }

  private get paymentMethods(): string[] {
    if (this.configuredPaymentMethods && this.configuredPaymentMethods.length > 0) {
      return this.configuredPaymentMethods;
    }
    const envMethods = process.env.BACHS_PAYMENT_METHODS;
    if (envMethods) {
      const parsed = envMethods.split(',').map((m) => m.trim()).filter(Boolean);
      if (parsed.length > 0) {
        return parsed;
      }
    }
    return ['NGN_CARD', 'NGN_BANK_TRANSFER'];
  }

  private isPublicUrl(url?: string): url is string {
    if (!url) return false;
    try {
      const parsed = new URL(url.trim());
      const host = parsed.hostname.toLowerCase();
      return (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        host !== 'localhost' &&
        host !== '127.0.0.1' &&
        host !== '::1'
      );
    } catch {
      return false;
    }
  }

  private getRedirectUrls(): { success_url?: string; cancel_url?: string } {
    const frontendBase = this.isPublicUrl(process.env.FRONTEND_URL)
      ? process.env.FRONTEND_URL.trim().replace(/\/+$/, '')
      : undefined;

    const successUrl = this.isPublicUrl(process.env.BACHS_SUCCESS_URL)
      ? process.env.BACHS_SUCCESS_URL.trim()
      : frontendBase;

    const cancelUrl = this.isPublicUrl(process.env.BACHS_CANCEL_URL)
      ? process.env.BACHS_CANCEL_URL.trim()
      : frontendBase
        ? `${frontendBase}?payment_cancelled=true`
        : undefined;

    return {
      ...(successUrl ? { success_url: successUrl } : {}),
      ...(cancelUrl ? { cancel_url: cancelUrl } : {})
    };
  }

  async initiateTransaction(
    paramsOrEmail: InitiatePaymentParams | string,
    amount?: number,
    planId?: string,
    paymentId?: string,
    metadata?: Record<string, any>
  ): Promise<InitiatePaymentResult> {
    const params = parseInitiatePaymentParams(paramsOrEmail, amount, planId, paymentId, metadata);

    if (process.env.MOCK_SERVICES === 'true') {
      const mockReference = `chk_mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return createInitiatePaymentResult(
        mockReference,
        mockReference,
        `https://checkout.bachs.io/mock/${mockReference}`
      );
    }

    const redirectUrls = this.getRedirectUrls();

    const response = await fetch(`${this.baseURL}/v1/checkout-sessions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        pricing: {
          currency: 'NGN',
          amount: params.amount.toFixed(2)
        },
        billing_currency: 'NGN',
        payment_method_types: this.paymentMethods,
        customer_creation: 'if_required',
        customer: { email: params.email },
        reference: params.paymentId,
        ...redirectUrls,
        metadata: {
          paymentId: params.paymentId,
          planId: params.planId,
          ...(params.metadata || {})
        }
      })
    });

    if (!response.ok) {
      let detail = response.statusText;
      try {
        const errBody: any = await response.json();
        if (errBody?.detail) {
          detail = `${response.statusText} - ${errBody.detail}`;
        }
      } catch {
      }
      throw new Error(`Failed to initialize Bachs checkout session: ${detail}`);
    }

    const data: any = await response.json();
    const payload = data.data ?? data;

    return createInitiatePaymentResult(
      payload.checkout_id,
      payload.checkout_id,
      payload.checkout_url
    );
  }

  async verifyTransaction(reference: string): Promise<VerifyPaymentResult> {
    if (process.env.MOCK_SERVICES === 'true') {
      return {
        status: 'pending',
        amount: 0,
        reference
      };
    }

    const response = await fetch(
      `${this.baseURL}/v1/checkout-sessions/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to verify Bachs checkout session: ${response.statusText}`);
    }

    const data: any = await response.json();
    const payload = data.data ?? data;

    const rawStatus = String(payload.status || '').toUpperCase();
    const paymentStatus = String(payload.payment_status || payload.charge?.status || '').toUpperCase();

    let status = 'pending';
    if (
      rawStatus === 'PAID' ||
      rawStatus === 'COMPLETED' ||
      paymentStatus === 'SUCCEEDED' ||
      paymentStatus === 'PAID'
    ) {
      status = 'success';
    } else if (
      rawStatus === 'EXPIRED' ||
      rawStatus === 'FAILED' ||
      rawStatus === 'CANCELLED' ||
      paymentStatus === 'FAILED'
    ) {
      status = 'failed';
    }

    const amount = Number(payload.pricing?.amount ?? payload.amount ?? 0);

    return {
      status,
      amount,
      reference: payload.checkout_id || reference,
      paidAt: payload.completed_at ?? payload.paid_at,
      metadata: payload.metadata
    };
  }
}

