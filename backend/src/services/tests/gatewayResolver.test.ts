import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { createMockPrisma } from '../../test-utils/mockPrisma';
import { GatewayResolver, GatewayNotConfiguredError } from '../gatewayResolver';
import { PaystackGateway, BachsGateway } from '../paymentGateway';

const FIXED_NOW_MS = 1_700_000_000_000;
const TEST_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

function setup(
  overrides: Partial<{
    apiDomain: string;
    encryptionKey: string;
    nowMs: number;
    respond: (url: string, init?: RequestInit) => Response | Promise<Response>;
  }> = {}
) {
  const prisma = createMockPrisma();
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = input.toString();
    requests.push({ url, init });
    if (overrides.respond) return overrides.respond(url, init);
    return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
  };
  const resolver = new GatewayResolver(prisma, {
    fetchFn,
    clock: () => overrides.nowMs ?? FIXED_NOW_MS,
    encryptionKey: overrides.encryptionKey ?? TEST_ENCRYPTION_KEY,
    apiDomain: overrides.apiDomain,
  });
  return { prisma, resolver, requests };
}

describe('GatewayResolver', () => {
  test('throws GatewayNotConfiguredError when operator has no configured gateway', async () => {
    const { prisma, resolver } = setup();
    const op = await prisma.operator.create({ data: { name: 'Unconfigured Op', slug: 'unconf-op' } });

    await assert.rejects(
      () => resolver.resolveForOperator(op.id),
      (err: unknown) =>
        err instanceof GatewayNotConfiguredError &&
        err.message === 'Online payments not yet configured'
    );

    const masked = await resolver.getMaskedSettings(op.id);
    assert.equal(masked.isConfigured, false);
    assert.equal(masked.provider, null);
    assert.equal(masked.paystack.secretKey.isConfigured, false);
    assert.equal(masked.bachs.apiKey.isConfigured, false);
  });

  test('saves encrypted Paystack credentials, returns masked last-4 only, and resolves wired PaystackGateway', async () => {
    const { prisma, resolver, requests } = setup({
      respond: () =>
        new Response(
          JSON.stringify({
            status: true,
            data: { authorization_url: 'https://checkout.paystack.com/x', access_code: 'ac_x', reference: 'pay-1' },
          }),
          { status: 200 }
        ),
    });
    const op = await prisma.operator.create({ data: { name: 'Paystack Op', slug: 'paystack-op' } });

    const saved = await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: { publicKey: 'pk_live_public_1234', secretKey: 'sk_live_secret_9876' },
    });

    assert.equal(saved.isConfigured, true);
    assert.equal(saved.provider, 'PAYSTACK');
    assert.equal(saved.paystack.publicKey, 'pk_live_public_1234');
    assert.deepEqual(saved.paystack.secretKey, { isConfigured: true, last4: '9876', masked: '••••9876' });
    assert.equal(JSON.stringify(saved).includes('sk_live_secret_9876'), false);

    const resolved = await resolver.resolveForOperator(op.id);
    assert.equal(resolved.provider, 'PAYSTACK');
    assert.ok(resolved.gateway instanceof PaystackGateway);

    await resolved.gateway.initiateTransaction({
      email: 'user@test.com',
      amount: 1000,
      planId: 'plan-1',
      paymentId: 'pay-1',
    });
    assert.equal(requests[0].url, 'https://api.paystack.co/transaction/initialize');
  });

  test('saves encrypted Bachs credentials and resolves wired BachsGateway', async () => {
    const { prisma, resolver } = setup();
    const op = await prisma.operator.create({ data: { name: 'Bachs Op', slug: 'bachs-op' } });

    const saved = await resolver.saveSettings(op.id, {
      provider: 'BACHS',
      bachs: { apiKey: 'sk_live_bachs_4321', webhookSecret: 'whsec_bachs_8765' },
    });

    assert.equal(saved.isConfigured, true);
    assert.equal(saved.provider, 'BACHS');
    assert.deepEqual(saved.bachs.apiKey, { isConfigured: true, last4: '4321', masked: '••••4321' });
    assert.deepEqual(saved.bachs.webhookSecret, { isConfigured: true, last4: '8765', masked: '••••8765' });
    assert.equal(JSON.stringify(saved).includes('sk_live_bachs_4321'), false);
    assert.equal(JSON.stringify(saved).includes('whsec_bachs_8765'), false);

    const resolved = await resolver.resolveForOperator(op.id);
    assert.equal(resolved.provider, 'BACHS');
    assert.ok(resolved.gateway instanceof BachsGateway);

    const ts = String(Math.floor(FIXED_NOW_MS / 1000));
    const body = JSON.stringify({ event: 'collection.succeeded' });
    const sig = crypto.createHmac('sha256', 'whsec_bachs_8765').update(`${ts}.${body}`).digest('hex');
    assert.equal(resolved.gateway.verifyWebhookSignature(body, sig, ts), true);
  });

  test('preserves existing secret when omitted on same-provider update', async () => {
    const { prisma, resolver } = setup();
    const op = await prisma.operator.create({ data: { name: 'Preserve Op', slug: 'preserve-op' } });

    await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: { publicKey: 'pk_test_1111', secretKey: 'sk_test_2222' },
    });
    const updated = await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: { publicKey: 'pk_test_3333' },
    });

    assert.equal(updated.paystack.publicKey, 'pk_test_3333');
    assert.equal(updated.paystack.secretKey.last4, '2222');
  });

  test('resolveForWebhook rejects mismatched provider', async () => {
    const { prisma, resolver } = setup();
    const op = await prisma.operator.create({ data: { name: 'Mismatch Op', slug: 'mismatch-op' } });

    await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: { publicKey: 'pk_test_1111', secretKey: 'sk_test_2222' },
    });

    await assert.rejects(() => resolver.resolveForWebhook(op.id, 'bachs'), /not active/i);
  });

  test('testConnection verifies inline credentials via injected fetchFn', async () => {
    const { prisma, resolver, requests } = setup();
    const op = await prisma.operator.create({ data: { name: 'TestConn Op', slug: 'testconn-op' } });

    const inlineRes = await resolver.testConnection(op.id, {
      provider: 'PAYSTACK',
      paystack: { secretKey: 'sk_test_inline_1234' },
    });
    assert.equal(inlineRes.ok, true);
    assert.equal(requests[0].url, 'https://api.paystack.co/bank?perPage=1');
  });

  test('builds full webhookUrls using injected apiDomain or fallbackBaseUrl', async () => {
    const withDomainSetup = setup({ apiDomain: 'mvisp.tech' });
    const opA = await withDomainSetup.prisma.operator.create({ data: { name: 'Domain Op', slug: 'domain-op' } });
    const withDomain = await withDomainSetup.resolver.getMaskedSettings(opA.id, 'http://127.0.0.1:5000');
    assert.equal(withDomain.webhookUrls.paystack, `https://mvisp.tech/api/payments/webhook/${opA.id}/paystack`);
    assert.equal(withDomain.webhookUrls.bachs, `https://mvisp.tech/api/payments/webhook/${opA.id}/bachs`);

    const withoutDomainSetup = setup({ apiDomain: undefined });
    const opB = await withoutDomainSetup.prisma.operator.create({ data: { name: 'Fallback Op', slug: 'fallback-op' } });
    const withFallback = await withoutDomainSetup.resolver.getMaskedSettings(opB.id, 'https://api.example.com/');
    assert.equal(withFallback.webhookUrls.paystack, `https://api.example.com/api/payments/webhook/${opB.id}/paystack`);
    assert.equal(withFallback.webhookUrls.bachs, `https://api.example.com/api/payments/webhook/${opB.id}/bachs`);
  });
});
