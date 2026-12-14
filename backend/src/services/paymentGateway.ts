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

export interface GatewayConnectionResult {
  ok: boolean;
  message?: string;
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
  testConnection?(): Promise<GatewayConnectionResult>;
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
  apiKey: string;
  fetchFn: typeof fetch;
  clock: () => number;
  webhookSecret?: string;
  baseURL?: string;
  paymentMethods?: string[];
  frontendUrl?: string;
  successUrl?: string;
  cancelUrl?: string;
}

export class BachsGateway implements PaymentGateway {
  private readonly baseURL: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly clock: () => number;
  private readonly configuredWebhookSecret: string;
  private readonly configuredPaymentMethods?: string[];
  private readonly frontendUrl?: string;
  private readonly successUrl?: string;
  private readonly cancelUrl?: string;

  constructor(options: BachsGatewayOptions) {
    const apiKey = (options?.apiKey ?? '').trim();

    if (!apiKey) {
      throw new Error('BACHS_API_KEY is required');
    }
    if (!apiKey.startsWith('sk_sandbox_') && !apiKey.startsWith('sk_live_')) {
      throw new Error('Invalid BACHS_API_KEY: must start with sk_sandbox_ or sk_live_');
    }
    if (typeof options.fetchFn !== 'function') {
      throw new Error('fetchFn is required');
    }
    if (typeof options.clock !== 'function') {
      throw new Error('clock is required');
    }

    this.apiKey = apiKey;
    this.fetchFn = options.fetchFn;
    this.clock = options.clock;
    this.configuredWebhookSecret = options.webhookSecret ?? '';
    this.configuredPaymentMethods = options.paymentMethods;
    this.frontendUrl = options.frontendUrl;
    this.successUrl = options.successUrl;
    this.cancelUrl = options.cancelUrl;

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
    return this.configuredWebhookSecret;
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

    if (Math.abs(this.clock() / 1000 - parsedTimestamp) > 300) {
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
    const frontendBase = this.isPublicUrl(this.frontendUrl)
      ? this.frontendUrl.trim().replace(/\/+$/, '')
      : undefined;

    const successUrl = this.isPublicUrl(this.successUrl)
      ? this.successUrl.trim()
      : frontendBase;

    const cancelUrl = this.isPublicUrl(this.cancelUrl)
      ? this.cancelUrl.trim()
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
    const redirectUrls = this.getRedirectUrls();

    const response = await this.fetchFn(`${this.baseURL}/v1/checkout-sessions`, {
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
    const response = await this.fetchFn(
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

  async testConnection(): Promise<GatewayConnectionResult> {
    try {
      const response = await this.fetchFn(`${this.baseURL}/v1/checkout-sessions?limit=1`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });

      if (!response.ok) {
        return {
          ok: false,
          message: `Bachs connection failed (${response.status} ${response.statusText})`.trim()
        };
      }

      return { ok: true, message: 'Bachs connection verified' };
    } catch (error: any) {
      return {
        ok: false,
        message: error?.message || 'Bachs connection failed'
      };
    }
  }
}

export interface PaystackGatewayOptions {
  secretKey: string;
  fetchFn: typeof fetch;
  clock: () => number;
  baseURL?: string;
  callbackUrl?: string;
}

export class PaystackGateway implements PaymentGateway {
  private readonly baseURL: string;
  private readonly secretKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly clock: () => number;
  private readonly callbackUrl?: string;

  constructor(options: PaystackGatewayOptions) {
    const secretKey = (options?.secretKey ?? '').trim();

    if (!secretKey) {
      throw new Error('Paystack secret key is required');
    }
    if (!secretKey.startsWith('sk_test_') && !secretKey.startsWith('sk_live_')) {
      throw new Error('Invalid Paystack secret key: must start with sk_test_ or sk_live_');
    }
    if (typeof options.fetchFn !== 'function') {
      throw new Error('fetchFn is required');
    }
    if (typeof options.clock !== 'function') {
      throw new Error('clock is required');
    }

    this.secretKey = secretKey;
    this.fetchFn = options.fetchFn;
    this.clock = options.clock;
    this.baseURL = options.baseURL ?? 'https://api.paystack.co';
    this.callbackUrl = options.callbackUrl?.trim() || undefined;
  }

  getBaseURL(): string {
    return this.baseURL;
  }

  verifyWebhookSignature(rawBody: string | Buffer | any, signature: string): boolean {
    if (!signature || !this.secretKey) {
      return false;
    }

    const payload = Buffer.isBuffer(rawBody)
      ? rawBody.toString('utf8')
      : typeof rawBody === 'string'
        ? rawBody
        : JSON.stringify(rawBody);

    const expectedHash = crypto
      .createHmac('sha512', this.secretKey)
      .update(payload)
      .digest('hex')
      .toLowerCase();

    const actualNormalized = signature.trim().toLowerCase();
    const expectedBuffer = Buffer.from(expectedHash, 'utf8');
    const actualBuffer = Buffer.from(actualNormalized, 'utf8');

    return (
      expectedBuffer.length === actualBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, actualBuffer)
    );
  }

  verifySignature(rawBody: string | Buffer | any, signature: string): boolean {
    return this.verifyWebhookSignature(rawBody, signature);
  }

  async initiateTransaction(
    paramsOrEmail: InitiatePaymentParams | string,
    amount?: number,
    planId?: string,
    paymentId?: string,
    metadata?: Record<string, any>
  ): Promise<InitiatePaymentResult> {
    const params = parseInitiatePaymentParams(paramsOrEmail, amount, planId, paymentId, metadata);
    const callbackUrl = this.callbackUrl;

    const response = await this.fetchFn(`${this.baseURL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: params.email,
        amount: Math.round(params.amount * 100),
        reference: params.paymentId,
        ...(callbackUrl ? { callback_url: callbackUrl } : {}),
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
        if (errBody?.message) {
          detail = `${response.statusText} - ${errBody.message}`;
        }
      } catch {
      }
      throw new Error(`Failed to initialize Paystack transaction: ${detail}`);
    }

    const body: any = await response.json();
    const payload = body.data ?? body;

    return createInitiatePaymentResult(
      payload.reference,
      payload.access_code ?? payload.reference,
      payload.authorization_url
    );
  }

  async verifyTransaction(reference: string): Promise<VerifyPaymentResult> {
    const response = await this.fetchFn(
      `${this.baseURL}/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.secretKey}`
        }
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to verify Paystack transaction: ${response.statusText}`);
    }

    const body: any = await response.json();
    const payload = body.data ?? body;
    const rawStatus = String(payload.status || '').toLowerCase();

    let status = 'pending';
    if (rawStatus === 'success') {
      status = 'success';
    } else if (rawStatus === 'failed' || rawStatus === 'abandoned' || rawStatus === 'reversed') {
      status = 'failed';
    }

    return {
      status,
      amount: Number(payload.amount ?? 0) / 100,
      reference: payload.reference || reference,
      paidAt: payload.paid_at,
      metadata: payload.metadata
    };
  }

  async testConnection(): Promise<GatewayConnectionResult> {
    try {
      const response = await this.fetchFn(`${this.baseURL}/bank?perPage=1`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.secretKey}`
        }
      });

      if (!response.ok) {
        return {
          ok: false,
          message: `Paystack connection failed (${response.status} ${response.statusText})`.trim()
        };
      }

      return { ok: true, message: 'Paystack connection verified' };
    } catch (error: any) {
      return {
        ok: false,
        message: error?.message || 'Paystack connection failed'
      };
    }
  }
}

