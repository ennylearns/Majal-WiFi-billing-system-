import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import {
  GatewayResolver,
  GatewayNotConfiguredError,
} from '../gatewayResolver';
import { PaystackGateway, BachsGateway } from '../paymentGateway';

describe('GatewayResolver', () => {
  let prisma: MockPrismaClient;
  let resolver: GatewayResolver;
  const originalEnv = process.env;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'test',
      MOCK_SERVICES: 'false',
      CREDENTIALS_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    };
    originalFetch = globalThis.fetch;
    prisma = createMockPrisma();
    resolver = new GatewayResolver(prisma);
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  });

  test('throws GatewayNotConfiguredError when operator has no configured gateway', async () => {
    const op = await prisma.operator.create({
      data: { name: 'Unconfigured Op', slug: 'unconf-op' },
    });

    await assert.rejects(
      () => resolver.resolveForOperator(op.id),
      (err: any) =>
        err instanceof GatewayNotConfiguredError &&
        err.message === 'Online payments not yet configured'
    );

    const masked = await resolver.getMaskedSettings(op.id);
    assert.equal(masked.isConfigured, false);
    assert.equal(masked.provider, null);
    assert.equal(masked.paystack.secretKey.isConfigured, false);
    assert.equal(masked.bachs.apiKey.isConfigured, false);
  });

  test('saves encrypted Paystack credentials, returns masked last-4 only, and resolves PaystackGateway', async () => {
    const op = await prisma.operator.create({
      data: { name: 'Paystack Op', slug: 'paystack-op' },
    });

    const saved = await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: {
        publicKey: 'pk_live_public_1234',
        secretKey: 'sk_live_secret_9876',
      },
    });

    assert.equal(saved.isConfigured, true);
    assert.equal(saved.provider, 'PAYSTACK');
    assert.equal(saved.paystack.publicKey, 'pk_live_public_1234');
    assert.deepEqual(saved.paystack.secretKey, {
      isConfigured: true,
      last4: '9876',
      masked: '••••9876',
    });
    assert.equal(JSON.stringify(saved).includes('sk_live_secret_9876'), false);

    const dbOp = await prisma.operator.findUnique({ where: { id: op.id } });
    assert.equal(dbOp?.activePaymentProvider, 'PAYSTACK');
    assert.ok(dbOp?.encryptedPaymentConfig);
    assert.equal(dbOp.encryptedPaymentConfig.includes('sk_live_secret_9876'), false);

    const resolved = await resolver.resolveForOperator(op.id);
    assert.equal(resolved.provider, 'PAYSTACK');
    assert.ok(resolved.gateway instanceof PaystackGateway);
  });

  test('saves encrypted Bachs credentials and resolves BachsGateway', async () => {
    const op = await prisma.operator.create({
      data: { name: 'Bachs Op', slug: 'bachs-op' },
    });

    const saved = await resolver.saveSettings(op.id, {
      provider: 'BACHS',
      bachs: {
        apiKey: 'sk_live_bachs_4321',
        webhookSecret: 'whsec_bachs_8765',
      },
    });

    assert.equal(saved.isConfigured, true);
    assert.equal(saved.provider, 'BACHS');
    assert.deepEqual(saved.bachs.apiKey, {
      isConfigured: true,
      last4: '4321',
      masked: '••••4321',
    });
    assert.deepEqual(saved.bachs.webhookSecret, {
      isConfigured: true,
      last4: '8765',
      masked: '••••8765',
    });
    assert.equal(JSON.stringify(saved).includes('sk_live_bachs_4321'), false);
    assert.equal(JSON.stringify(saved).includes('whsec_bachs_8765'), false);

    const resolved = await resolver.resolveForOperator(op.id);
    assert.equal(resolved.provider, 'BACHS');
    assert.ok(resolved.gateway instanceof BachsGateway);
  });

  test('preserves existing secret when omitted on same-provider update', async () => {
    const op = await prisma.operator.create({
      data: { name: 'Preserve Op', slug: 'preserve-op' },
    });

    await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: {
        publicKey: 'pk_test_1111',
        secretKey: 'sk_test_2222',
      },
    });

    const updated = await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: {
        publicKey: 'pk_test_3333',
      },
    });

    assert.equal(updated.paystack.publicKey, 'pk_test_3333');
    assert.equal(updated.paystack.secretKey.last4, '2222');
  });

  test('resolveForWebhook rejects mismatched provider', async () => {
    const op = await prisma.operator.create({
      data: { name: 'Mismatch Op', slug: 'mismatch-op' },
    });

    await resolver.saveSettings(op.id, {
      provider: 'PAYSTACK',
      paystack: {
        publicKey: 'pk_test_1111',
        secretKey: 'sk_test_2222',
      },
    });

    await assert.rejects(
      () => resolver.resolveForWebhook(op.id, 'bachs'),
      /not active/i
    );
  });

  test('testConnection verifies saved or inline credentials', async () => {
    const op = await prisma.operator.create({
      data: { name: 'TestConn Op', slug: 'testconn-op' },
    });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: true, data: [] }), { status: 200 })) as any;

    const inlineRes = await resolver.testConnection(op.id, {
      provider: 'PAYSTACK',
      paystack: {
        secretKey: 'sk_test_inline_1234',
      },
    });
    assert.equal(inlineRes.ok, true);
  });

  test('builds full webhookUrls using API_DOMAIN or fallbackBaseUrl', async () => {
    const op = await prisma.operator.create({
      data: { name: 'Webhook URL Op', slug: 'webhook-url-op' },
    });

    process.env.API_DOMAIN = 'mvisp.tech';
    const withDomain = await resolver.getMaskedSettings(op.id, 'http://127.0.0.1:5000');
    assert.equal(
      withDomain.webhookUrls.paystack,
      `https://mvisp.tech/api/payments/webhook/${op.id}/paystack`
    );
    assert.equal(
      withDomain.webhookUrls.bachs,
      `https://mvisp.tech/api/payments/webhook/${op.id}/bachs`
    );

    delete process.env.API_DOMAIN;
    const withFallback = await resolver.getMaskedSettings(op.id, 'https://api.example.com/');
    assert.equal(
      withFallback.webhookUrls.paystack,
      `https://api.example.com/api/payments/webhook/${op.id}/paystack`
    );
    assert.equal(
      withFallback.webhookUrls.bachs,
      `https://api.example.com/api/payments/webhook/${op.id}/bachs`
    );
  });
});
