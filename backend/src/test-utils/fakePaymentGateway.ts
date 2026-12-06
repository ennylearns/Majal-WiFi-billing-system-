import crypto from 'crypto';
import {
  InitiatePaymentParams,
  InitiatePaymentResult,
  PaymentGateway,
  VerifyPaymentResult,
  createInitiatePaymentResult,
  parseInitiatePaymentParams,
} from '../services/paymentGateway';

export interface FakePaymentGatewayOptions {
  secretKey?: string;
  defaultStatus?: string;
  referencePrefix?: string;
}

export class FakePaymentGateway implements PaymentGateway {
  private secretKey: string;
  private referencePrefix: string;
  private referenceCounter = 0;
  private defaultStatus: string;

  public initiatedPayments: InitiatePaymentParams[] = [];
  public verifiedReferences: string[] = [];
  public transactions = new Map<string, VerifyPaymentResult>();

  private failInitiationsError: Error | null = null;
  private failVerificationError: Error | null = null;
  private queuedInitiationResults: InitiatePaymentResult[] = [];
  private forcedSignatureValidity: boolean | null = null;

  constructor(options: FakePaymentGatewayOptions = {}) {
    this.secretKey = options.secretKey || 'fake_webhook_secret';
    this.referencePrefix = options.referencePrefix || 'fake_ref_';
    this.defaultStatus = options.defaultStatus || 'success';
  }

  setFailInitiations(error: Error | string | null): void {
    if (typeof error === 'string') {
      this.failInitiationsError = new Error(error);
    } else {
      this.failInitiationsError = error;
    }
  }

  setFailVerification(error: Error | string | null): void {
    if (typeof error === 'string') {
      this.failVerificationError = new Error(error);
    } else {
      this.failVerificationError = error;
    }
  }

  queueInitiationResult(result: Partial<InitiatePaymentResult> & { reference?: string; access_code?: string }): void {
    const reference = result.reference || `${this.referencePrefix}${++this.referenceCounter}`;
    const accessCode = result.access_code || `fake_code_${this.referenceCounter}`;
    this.queuedInitiationResults.push(
      createInitiatePaymentResult(reference, accessCode, result.authorization_url)
    );
  }

  setTransactionStatus(
    reference: string,
    resultOrStatus: Partial<VerifyPaymentResult> | string,
    amount?: number
  ): void {
    if (typeof resultOrStatus === 'string') {
      const existing = this.transactions.get(reference);
      this.transactions.set(reference, {
        status: resultOrStatus,
        amount: amount ?? existing?.amount ?? 10000,
        reference
      });
    } else {
      const existing = this.transactions.get(reference);
      this.transactions.set(reference, {
        status: resultOrStatus.status ?? existing?.status ?? this.defaultStatus,
        amount: resultOrStatus.amount ?? existing?.amount ?? 10000,
        reference,
        ...resultOrStatus
      });
    }
  }

  setSignatureValid(isValid: boolean | null): void {
    this.forcedSignatureValidity = isValid;
  }

  createWebhookSignature(rawBody: string | Buffer | any): string {
    const payload = typeof rawBody === 'string' || Buffer.isBuffer(rawBody)
      ? rawBody
      : JSON.stringify(rawBody);

    return crypto
      .createHmac('sha512', this.secretKey)
      .update(payload)
      .digest('hex');
  }

  verifyWebhookSignature(rawBody: string | Buffer | any, signature: string): boolean {
    if (!signature) {
      return false;
    }
    if (this.forcedSignatureValidity !== null) {
      return this.forcedSignatureValidity;
    }

    const payload = typeof rawBody === 'string' || Buffer.isBuffer(rawBody)
      ? rawBody
      : JSON.stringify(rawBody);

    const hash = crypto
      .createHmac('sha512', this.secretKey)
      .update(payload)
      .digest('hex');

    return hash === signature;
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
    this.initiatedPayments.push(params);

    if (this.failInitiationsError) {
      throw this.failInitiationsError;
    }

    if (this.queuedInitiationResults.length > 0) {
      const next = this.queuedInitiationResults.shift()!;
      this.transactions.set(next.reference, {
        status: this.defaultStatus,
        amount: Math.round(params.amount * 100),
        reference: next.reference
      });
      return next;
    }

    this.referenceCounter++;
    const reference = `${this.referencePrefix}${this.referenceCounter}`;
    const accessCode = `fake_code_${this.referenceCounter}`;
    const authorizationUrl = `https://checkout.fake-gateway.local/${accessCode}`;

    this.transactions.set(reference, {
      status: this.defaultStatus,
      amount: Math.round(params.amount * 100),
      reference
    });

    return createInitiatePaymentResult(reference, accessCode, authorizationUrl);
  }

  async verifyTransaction(reference: string): Promise<VerifyPaymentResult> {
    this.verifiedReferences.push(reference);

    if (this.failVerificationError) {
      throw this.failVerificationError;
    }

    const existing = this.transactions.get(reference);
    if (existing) {
      return { ...existing };
    }

    return {
      status: this.defaultStatus,
      amount: 10000,
      reference
    };
  }

  getLastInitiatedPayment(): InitiatePaymentParams | undefined {
    return this.initiatedPayments[this.initiatedPayments.length - 1];
  }

  reset(): void {
    this.referenceCounter = 0;
    this.initiatedPayments = [];
    this.verifiedReferences = [];
    this.transactions.clear();
    this.failInitiationsError = null;
    this.failVerificationError = null;
    this.queuedInitiationResults = [];
    this.forcedSignatureValidity = null;
  }

  clear(): void {
    this.reset();
  }
}
