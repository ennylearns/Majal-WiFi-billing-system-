import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PaystackGateway, BachsGateway } from '../paymentGateway';

describe('PaystackGateway', () => {
  const secretKey = 'sk_test_paystack_unit_secret';
  const originalEnv = process.env;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'test',
      MOCK_SERVICES: 'false',
    };
    delete process.env.FRONTEND_URL;
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  });

  test('throws on missing or invalid secretKey in non-mock mode', () => {
    assert.throws(() => new PaystackGateway({ secretKey: '' }), /Paystack secret key/i);
    assert.throws(() => new PaystackGateway({ secretKey: 'pk_test_wrong' }), /sk_test_|sk_live_/i);
  });

  test('initiates transaction in kobo and maps authorization_url and reference', async () => {
    let capturedUrl = '';
    let capturedInit: any;

    globalThis.fetch = (async (url: any, init?: any) => {
      capturedUrl = url.toString();
      capturedInit = init;
      return new Response(
        JSON.stringify({
          status: true,
          message: 'Authorization URL created',
          data: {
            authorization_url: 'https://checkout.paystack.com/abc123',
            access_code: 'ac_abc123',
            reference: 'pay-uuid-1',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const gateway = new PaystackGateway({ secretKey });
    const result = await gateway.initiateTransaction({
      email: 'wifi@customer.test',
      amount: 1500,
      planId: 'plan-1',
      paymentId: 'pay-uuid-1',
      metadata: { macAddress: 'AA:BB:CC:DD:EE:FF' },
    });

    assert.equal(capturedUrl, 'https://api.paystack.co/transaction/initialize');
    assert.equal(capturedInit?.method, 'POST');
    assert.equal(capturedInit?.headers?.Authorization, `Bearer ${secretKey}`);

    const parsedBody = JSON.parse(capturedInit.body);
    assert.equal(parsedBody.email, 'wifi@customer.test');
    assert.equal(parsedBody.amount, 150000);
    assert.equal(parsedBody.reference, 'pay-uuid-1');
    assert.equal(parsedBody.metadata.paymentId, 'pay-uuid-1');
    assert.equal(parsedBody.metadata.planId, 'plan-1');

    assert.equal(result.reference, 'pay-uuid-1');
    assert.equal(result.access_code, 'ac_abc123');
    assert.equal(result.authorization_url, 'https://checkout.paystack.com/abc123');
  });

  test('verifies transaction and converts kobo amount to NGN', async () => {
    globalThis.fetch = (async (url: any, init?: any) => {
      assert.equal(url.toString(), 'https://api.paystack.co/transaction/verify/ref_123');
      assert.equal(init?.headers?.Authorization, `Bearer ${secretKey}`);
      return new Response(
        JSON.stringify({
          status: true,
          data: {
            status: 'success',
            amount: 250000,
            reference: 'ref_123',
            paid_at: '2026-12-06T12:00:00Z',
            metadata: { paymentId: 'pay-1' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const gateway = new PaystackGateway({ secretKey });
    const verified = await gateway.verifyTransaction('ref_123');
    assert.equal(verified.status, 'success');
    assert.equal(verified.amount, 2500);
    assert.equal(verified.reference, 'ref_123');
  });

  test('verifies x-paystack-signature using HMAC-SHA512', () => {
    const gateway = new PaystackGateway({ secretKey });
    const rawBody = JSON.stringify({ event: 'charge.success', data: { reference: 'ref_1' } });
    const validSig = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');

    assert.equal(gateway.verifyWebhookSignature(rawBody, validSig), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, validSig.toUpperCase()), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, 'invalid_sig'), false);
    assert.equal(gateway.verifyWebhookSignature(`${rawBody} `, validSig), false);

    const otherGateway = new PaystackGateway({ secretKey: 'sk_test_different_secret' });
    assert.equal(otherGateway.verifyWebhookSignature(rawBody, validSig), false);
  });

  test('testConnection succeeds on 200 and fails cleanly on 401 for Paystack and Bachs', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: true, data: [] }), { status: 200 })) as any;

    const paystackOk = await new PaystackGateway({ secretKey }).testConnection();
    assert.equal(paystackOk.ok, true);

    const bachsOk = await new BachsGateway({ apiKey: 'sk_sandbox_test' }).testConnection();
    assert.equal(bachsOk.ok, true);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Invalid key' }), {
        status: 401,
        statusText: 'Unauthorized',
      })) as any;

    const paystackFail = await new PaystackGateway({ secretKey }).testConnection();
    assert.equal(paystackFail.ok, false);
    assert.ok(paystackFail.message);

    const bachsFail = await new BachsGateway({ apiKey: 'sk_sandbox_test' }).testConnection();
    assert.equal(bachsFail.ok, false);
    assert.ok(bachsFail.message);
  });
});
