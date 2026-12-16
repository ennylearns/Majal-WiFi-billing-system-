import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PaystackGateway } from '../paymentGateway';

const SECRET_KEY = 'sk_test_paystack_unit_secret';
const FIXED_NOW_MS = 1_700_000_000_000;

function setup(
  overrides: Partial<{
    secretKey: string;
    callbackUrl: string;
    respond: (url: string, init?: RequestInit) => Response | Promise<Response>;
  }> = {}
) {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = input.toString();
    requests.push({ url, init });
    if (overrides.respond) return overrides.respond(url, init);
    return new Response(JSON.stringify({ status: true, data: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const gateway = new PaystackGateway({
    secretKey: overrides.secretKey ?? SECRET_KEY,
    callbackUrl: overrides.callbackUrl,
    fetchFn,
    clock: () => FIXED_NOW_MS,
  });
  return { gateway, requests };
}

describe('PaystackGateway', () => {
  test('throws on missing or invalid secretKey', () => {
    const fetchFn: typeof fetch = async () => new Response();
    const clock = () => FIXED_NOW_MS;
    assert.throws(
      () => new PaystackGateway({ secretKey: '', fetchFn, clock }),
      /Paystack secret key/i
    );
    assert.throws(
      () => new PaystackGateway({ secretKey: 'pk_test_wrong', fetchFn, clock }),
      /sk_test_|sk_live_/i
    );
  });

  test('initiates transaction in kobo and maps authorization_url and reference', async () => {
    const { gateway, requests } = setup({
      callbackUrl: 'https://portal.example.com/callback',
      respond: () =>
        new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: 'https://checkout.paystack.com/abc123',
              access_code: 'ac_abc123',
              reference: 'pay-uuid-1',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
    });

    const result = await gateway.initiateTransaction({
      email: 'wifi@customer.test',
      amount: 1500,
      planId: 'plan-1',
      paymentId: 'pay-uuid-1',
      metadata: { macAddress: 'AA:BB:CC:DD:EE:FF' },
    });

    assert.equal(requests[0].url, 'https://api.paystack.co/transaction/initialize');
    assert.equal(requests[0].init?.method, 'POST');
    assert.equal((requests[0].init?.headers as Record<string, string>)['Authorization'], `Bearer ${SECRET_KEY}`);

    const parsedBody = JSON.parse(requests[0].init?.body as string);
    assert.equal(parsedBody.email, 'wifi@customer.test');
    assert.equal(parsedBody.amount, 150000);
    assert.equal(parsedBody.reference, 'pay-uuid-1');
    assert.equal(parsedBody.callback_url, 'https://portal.example.com/callback');
    assert.equal(parsedBody.metadata.paymentId, 'pay-uuid-1');
    assert.equal(parsedBody.metadata.planId, 'plan-1');

    assert.equal(result.reference, 'pay-uuid-1');
    assert.equal(result.access_code, 'ac_abc123');
    assert.equal(result.authorization_url, 'https://checkout.paystack.com/abc123');
  });

  test('verifies transaction and converts kobo amount to NGN', async () => {
    const { gateway, requests } = setup({
      respond: () =>
        new Response(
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
        ),
    });

    const verified = await gateway.verifyTransaction('ref_123');
    assert.equal(requests[0].url, 'https://api.paystack.co/transaction/verify/ref_123');
    assert.equal((requests[0].init?.headers as Record<string, string>)['Authorization'], `Bearer ${SECRET_KEY}`);
    assert.equal(verified.status, 'success');
    assert.equal(verified.amount, 2500);
    assert.equal(verified.reference, 'ref_123');
  });

  test('verifies x-paystack-signature using HMAC-SHA512', () => {
    const { gateway } = setup();
    const rawBody = JSON.stringify({ event: 'charge.success', data: { reference: 'ref_1' } });
    const validSig = crypto.createHmac('sha512', SECRET_KEY).update(rawBody).digest('hex');

    assert.equal(gateway.verifyWebhookSignature(rawBody, validSig), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, validSig.toUpperCase()), true);
    assert.equal(gateway.verifyWebhookSignature(rawBody, 'invalid_sig'), false);
    assert.equal(gateway.verifyWebhookSignature(`${rawBody} `, validSig), false);

    const other = setup({ secretKey: 'sk_test_different_secret' });
    assert.equal(other.gateway.verifyWebhookSignature(rawBody, validSig), false);
  });

  test('testConnection succeeds on 200 and fails cleanly on 401', async () => {
    const ok = setup({ respond: () => new Response(JSON.stringify({ status: true, data: [] }), { status: 200 }) });
    assert.equal((await ok.gateway.testConnection()).ok, true);

    const fail = setup({
      respond: () =>
        new Response(JSON.stringify({ message: 'Invalid key' }), {
          status: 401,
          statusText: 'Unauthorized',
        }),
    });
    const failRes = await fail.gateway.testConnection();
    assert.equal(failRes.ok, false);
    assert.ok(failRes.message);
  });
});
