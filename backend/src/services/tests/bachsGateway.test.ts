import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { BachsGateway } from '../paymentGateway';

const FIXED_NOW_MS = 1_700_000_000_000;

function setup(
  overrides: Partial<{
    apiKey: string;
    webhookSecret: string;
    paymentMethods: string[];
    frontendUrl: string;
    successUrl: string;
    cancelUrl: string;
    nowMs: number;
    respond: (url: string, init?: RequestInit) => Response | Promise<Response>;
  }> = {}
) {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = input.toString();
    requests.push({ url, init });
    if (overrides.respond) return overrides.respond(url, init);
    return new Response(
      JSON.stringify({ checkout_id: 'chk_default', checkout_url: 'https://checkout.bachs.io/chk_default' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  let currentNowMs = overrides.nowMs ?? FIXED_NOW_MS;
  const gateway = new BachsGateway({
    apiKey: overrides.apiKey ?? 'sk_sandbox_test_key',
    webhookSecret: overrides.webhookSecret ?? 'whsec_test_secret_123',
    paymentMethods: overrides.paymentMethods,
    frontendUrl: overrides.frontendUrl,
    successUrl: overrides.successUrl,
    cancelUrl: overrides.cancelUrl,
    fetchFn,
    clock: () => currentNowMs,
  });
  return { gateway, requests, setNowMs: (ms: number) => { currentNowMs = ms; } };
}

function sign(rawBody: string | Buffer, timestamp: string, secret = 'whsec_test_secret_123'): string {
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${bodyStr}`).digest('hex');
}

describe('BachsGateway', () => {
  test('throws on missing or unrecognized API key', () => {
    assert.throws(
      () => new BachsGateway({ apiKey: '', fetchFn: async () => new Response(), clock: () => FIXED_NOW_MS }),
      /BACHS_API_KEY/i
    );
    assert.throws(
      () => new BachsGateway({ apiKey: 'invalid_key_123', fetchFn: async () => new Response(), clock: () => FIXED_NOW_MS }),
      /sk_sandbox_|sk_live_/i
    );
  });

  test('routes sk_sandbox_ to sandbox API and sk_live_ to live API', async () => {
    const sandbox = setup({ apiKey: 'sk_sandbox_123' });
    await sandbox.gateway.initiateTransaction('u@domain.com', 100, 'plan-1', 'pay-1');
    assert.equal(sandbox.requests[0].url, 'https://sandbox-api.bachs.io/v1/checkout-sessions');

    const live = setup({ apiKey: 'sk_live_456' });
    await live.gateway.initiateTransaction('u@domain.com', 100, 'plan-1', 'pay-2');
    assert.equal(live.requests[0].url, 'https://api.bachs.io/v1/checkout-sessions');
  });

  test('posts checkout session with NGN two-decimal string, default payment methods, and maps response', async () => {
    const { gateway, requests } = setup({
      respond: () =>
        new Response(
          JSON.stringify({ checkout_id: 'chk_12345', checkout_url: 'https://checkout.bachs.io/chk_12345' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
    });

    const result = await gateway.initiateTransaction({
      email: 'customer@domain.com',
      amount: 500,
      planId: 'plan-1',
      paymentId: 'pay-uuid-1',
      metadata: { macAddress: 'AA:BB:CC:DD:EE:FF' },
    });

    assert.equal(requests[0].init?.method, 'POST');
    assert.equal((requests[0].init?.headers as Record<string, string>)['Authorization'], 'Bearer sk_sandbox_test_key');
    assert.deepEqual(JSON.parse(requests[0].init?.body as string), {
      pricing: { currency: 'NGN', amount: '500.00' },
      billing_currency: 'NGN',
      payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
      customer_creation: 'if_required',
      customer: { email: 'customer@domain.com' },
      reference: 'pay-uuid-1',
      metadata: { paymentId: 'pay-uuid-1', planId: 'plan-1', macAddress: 'AA:BB:CC:DD:EE:FF' },
    });
    assert.equal(result.reference, 'chk_12345');
    assert.equal(result.access_code, 'chk_12345');
    assert.equal(result.authorization_url, 'https://checkout.bachs.io/chk_12345');
  });

  test('formats fractional amounts to two decimals and uses injected paymentMethods', async () => {
    const { gateway, requests } = setup({
      apiKey: 'sk_live_key',
      paymentMethods: ['NGN_CARD', 'NGN_USSD'],
    });
    await gateway.initiateTransaction('pos@domain.com', 125.5, 'plan-2', 'pay-2');

    const body = JSON.parse(requests[0].init?.body as string);
    assert.equal(body.pricing.amount, '125.50');
    assert.deepEqual(body.payment_method_types, ['NGN_CARD', 'NGN_USSD']);
    assert.equal(body.reference, 'pay-2');
  });

  test('throws when checkout session creation returns non-ok HTTP status', async () => {
    const { gateway } = setup({
      respond: () => new Response('Bad Request', { status: 400, statusText: 'Bad Request' }),
    });
    await assert.rejects(
      () => gateway.initiateTransaction('fail@domain.com', 100, 'plan-1', 'pay-1'),
      /Failed to initialize Bachs checkout session: Bad Request/
    );
  });

  test('includes success_url and cancel_url from public frontendUrl or explicit overrides and omits localhost', async () => {
    const local = setup({ frontendUrl: 'http://localhost:3000' });
    await local.gateway.initiateTransaction('u@domain.com', 100, 'plan-1', 'pay-1');
    const localBody = JSON.parse(local.requests[0].init?.body as string);
    assert.equal(localBody.success_url, undefined);
    assert.equal(localBody.cancel_url, undefined);

    const pub = setup({ frontendUrl: 'https://portal.example.com/' });
    await pub.gateway.initiateTransaction('u@domain.com', 100, 'plan-1', 'pay-2');
    const pubBody = JSON.parse(pub.requests[0].init?.body as string);
    assert.equal(pubBody.success_url, 'https://portal.example.com');
    assert.equal(pubBody.cancel_url, 'https://portal.example.com?payment_cancelled=true');

    const custom = setup({
      frontendUrl: 'https://portal.example.com/',
      successUrl: 'https://custom.example.com/done',
      cancelUrl: 'https://custom.example.com/cancelled',
    });
    await custom.gateway.initiateTransaction('u@domain.com', 100, 'plan-1', 'pay-3');
    const customBody = JSON.parse(custom.requests[0].init?.body as string);
    assert.equal(customBody.success_url, 'https://custom.example.com/done');
    assert.equal(customBody.cancel_url, 'https://custom.example.com/cancelled');
  });

  test('verifies transaction, encodes reference, and maps PAID/completed to success', async () => {
    const { gateway, requests } = setup({
      respond: () =>
        new Response(
          JSON.stringify({
            checkout_id: 'chk/with/slash',
            status: 'PAID',
            pricing: { currency: 'NGN', amount: '750.00' },
            paid_at: '2026-11-25T10:00:00Z',
            metadata: { paymentId: 'pay-750' },
          }),
          { status: 200 }
        ),
    });

    const result = await gateway.verifyTransaction('chk/with/slash');
    assert.equal(requests[0].url, 'https://sandbox-api.bachs.io/v1/checkout-sessions/chk%2Fwith%2Fslash');
    assert.equal(requests[0].init?.method, 'GET');
    assert.equal(result.status, 'success');
    assert.equal(result.amount, 750);
    assert.equal(result.paidAt, '2026-11-25T10:00:00Z');
  });

  test('maps EXPIRED/FAILED to failed, OPEN/PENDING/PROCESSING to pending, and completed/succeeded to success', async () => {
    const cases: Array<[string, string | undefined, string]> = [
      ['EXPIRED', undefined, 'failed'],
      ['FAILED', undefined, 'failed'],
      ['OPEN', undefined, 'pending'],
      ['PENDING', undefined, 'pending'],
      ['PROCESSING', undefined, 'pending'],
      ['completed', 'succeeded', 'success'],
    ];
    for (const [remoteStatus, paymentStatus, expected] of cases) {
      const { gateway } = setup({
        respond: () =>
          new Response(
            JSON.stringify({
              checkout_id: 'chk_status',
              status: remoteStatus,
              ...(paymentStatus ? { payment_status: paymentStatus } : {}),
              amount: '100.00',
            }),
            { status: 200 }
          ),
      });
      const res = await gateway.verifyTransaction('chk_status');
      assert.equal(res.status, expected);
      assert.equal(res.amount, 100);
    }
  });

  test('throws when verification request returns non-ok HTTP status', async () => {
    const { gateway } = setup({
      respond: () => new Response('Not Found', { status: 404, statusText: 'Not Found' }),
    });
    await assert.rejects(
      () => gateway.verifyTransaction('chk_missing'),
      /Failed to verify Bachs checkout session: Not Found/
    );
  });

  test('validates HMAC-SHA256 webhook signature and rejects invalid or missing secret', () => {
    const { gateway } = setup();
    const ts = String(Math.floor(FIXED_NOW_MS / 1000));
    const rawBody = JSON.stringify({ event: 'collection.succeeded', data: { checkout_id: 'chk_1' } });
    const sig = sign(rawBody, ts);

    assert.equal(gateway.verifyWebhookSignature(rawBody, sig, ts), true);
    assert.equal(gateway.verifyWebhookSignature(Buffer.from(rawBody, 'utf8'), sig, ts), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, 'tampered_sig', ts), false);
    assert.equal(gateway.verifyWebhookSignature(rawBody, sig, undefined), false);
    assert.equal(gateway.verifyWebhookSignature(rawBody, sig, 'not-a-number'), false);

    const noSecret = setup({ webhookSecret: '' });
    assert.equal(noSecret.gateway.verifyWebhookSignature(rawBody, sig, ts), false);
  });

  test('enforces 300-second timestamp tolerance using injected clock', () => {
    const { gateway } = setup({ nowMs: FIXED_NOW_MS });
    const nowSec = Math.floor(FIXED_NOW_MS / 1000);
    const rawBody = JSON.stringify({ event: 'collection.succeeded' });

    assert.equal(gateway.verifyWebhookSignature(rawBody, sign(rawBody, String(nowSec - 301)), String(nowSec - 301)), false);
    assert.equal(gateway.verifyWebhookSignature(rawBody, sign(rawBody, String(nowSec + 301)), String(nowSec + 301)), false);
    assert.equal(gateway.verifyWebhookSignature(rawBody, sign(rawBody, String(nowSec - 299)), String(nowSec - 299)), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, sign(rawBody, String(nowSec + 299)), String(nowSec + 299)), true);
  });

  test('verifies X-Bachs-Signature-V2 header format (t=...,v1=...) including multiple v1 signatures', () => {
    const v2Secret = 'whsec_test_secret_v2';
    const { gateway } = setup({ webhookSecret: v2Secret });
    const rawBody = JSON.stringify({ event: 'collection.succeeded', data: { reference: 'pay_v2' } });
    const ts = String(Math.floor(FIXED_NOW_MS / 1000));
    const validSig = sign(rawBody, ts, v2Secret);

    assert.equal(gateway.verifyWebhookSignature(rawBody, `t=${ts},v1=${validSig}`), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, `t=${ts},v1=${'0'.repeat(64)},v1=${validSig}`), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, `t=${ts},v1=${'0'.repeat(64)}`), false);
  });

  test('testConnection succeeds on 200 and fails cleanly on 401', async () => {
    const ok = setup({ respond: () => new Response(JSON.stringify({ data: [] }), { status: 200 }) });
    assert.equal((await ok.gateway.testConnection()).ok, true);

    const fail = setup({
      respond: () => new Response(JSON.stringify({ message: 'Invalid key' }), { status: 401, statusText: 'Unauthorized' }),
    });
    const failRes = await fail.gateway.testConnection();
    assert.equal(failRes.ok, false);
    assert.ok(failRes.message);
  });
});
