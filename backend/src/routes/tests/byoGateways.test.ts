import { describe, test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { createPublicRouter } from '../public';
import { createPaymentsRouter } from '../payments';
import { PaymentService } from '../../services/paymentService';
import { SessionService } from '../../services/sessionService';
import { FakeHotspot } from '../../services/hotspotClient';
import { GatewayResolver } from '../../services/gatewayResolver';

describe('BYO Payment Gateways & Multi-Tenant Webhooks - Integration Tests', () => {
  const JWT_SECRET = 'byo_gateways_test_secret';
  const ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let gatewayResolver: GatewayResolver;
  let sessionService: SessionService;
  let paymentService: PaymentService;
  let server: http.Server;
  let baseUrl: string;
  const originalEnv = { ...process.env };
  let originalFetch: typeof globalThis.fetch;

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.MOCK_SERVICES = 'false';
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.CREDENTIALS_ENCRYPTION_KEY = ENCRYPTION_KEY;

    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    gatewayResolver = new GatewayResolver(prisma);
    sessionService = new SessionService(prisma, () => fakeHotspot);
    paymentService = new PaymentService(prisma, undefined, sessionService, gatewayResolver);

    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use(express.urlencoded({ extended: true }));
    app.use(
      '/api/admin',
      createAdminRouter({ prisma, sessionService, paymentService, gatewayResolver })
    );
    app.use(
      '/api/public',
      createPublicRouter({ prisma, sessionService, paymentService })
    );
    app.use('/api/payments', createPaymentsRouter({ prisma, paymentService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(() => {
    prisma._reset();
    fakeHotspot.reset();
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  async function seedOperator(name: string, slug: string) {
    const op = await prisma.operator.create({ data: { name, slug } });
    const owner = await prisma.user.create({
      data: {
        operatorId: op.id,
        email: `${slug}@owner.test`,
        phone: `+234800${Math.floor(1000000 + Math.random() * 8999999)}`,
        role: 'OPERATOR',
        isActive: true,
      },
    });
    const token = jwt.sign({ userId: owner.id, role: 'OPERATOR', operatorId: op.id }, JWT_SECRET);
    const router = await prisma.router.create({
      data: {
        operatorId: op.id,
        name: `${name} Router`,
        location: 'Zone 1',
        host: '10.250.0.10',
        port: 8728,
        username: 'admin',
        password: 'pw',
        isActive: true,
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: op.id,
        routerId: router.id,
        name: '1 Hour Pass',
        price: 500,
        duration: 1,
        dataLimit: 'Unlimited',
        speedLimit: '10Mbps',
        isActive: true,
      },
    });
    return { op, owner, token, router, plan };
  }

  test('unconfigured operator returns clean error on paid checkout while Free Trial still works', async () => {
    const { router, plan } = await seedOperator('Unconfigured ISP', 'unconf-isp');

    const payRes = await originalFetch(`${baseUrl}/api/public/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: plan.id,
        amount: 500,
        phone: '+2348011112222',
      }),
    });

    assert.equal(payRes.status, 400);
    const payBody = (await payRes.json()) as any;
    assert.equal(payBody.success, false);
    assert.equal(payBody.error, 'Online payments not yet configured');

    const trialRes = await originalFetch(`${baseUrl}/api/public/trial/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: router.id,
        macAddress: 'AA:BB:CC:DD:EE:01',
      }),
    });
    assert.equal(trialRes.status, 201);
  });

  test('admin settings API saves encrypted Paystack credentials, masks secrets, and tests connection', async () => {
    const { op, token } = await seedOperator('Paystack ISP', 'paystack-isp');

    const initialRes = await originalFetch(`${baseUrl}/api/admin/settings/payment-gateway`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(initialRes.status, 200);
    const initialBody = (await initialRes.json()) as any;
    assert.equal(initialBody.data.isConfigured, false);
    assert.equal(
      initialBody.data.webhookUrls.paystack,
      `${baseUrl}/api/payments/webhook/${op.id}/paystack`
    );

    const saveRes = await originalFetch(`${baseUrl}/api/admin/settings/payment-gateway`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        provider: 'PAYSTACK',
        paystack: {
          publicKey: 'pk_test_alpha_1234',
          secretKey: 'sk_test_alpha_5678',
        },
      }),
    });
    assert.equal(saveRes.status, 200);
    const saveBody = (await saveRes.json()) as any;
    assert.equal(saveBody.data.isConfigured, true);
    assert.equal(saveBody.data.provider, 'PAYSTACK');
    assert.equal(saveBody.data.paystack.secretKey.last4, '5678');
    assert.equal(JSON.stringify(saveBody).includes('sk_test_alpha_5678'), false);

    globalThis.fetch = (async (url: any, init?: any) => {
      if (url.toString().startsWith('https://api.paystack.co/bank')) {
        return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
      }
      return originalFetch(url, init);
    }) as any;

    const testRes = await originalFetch(`${baseUrl}/api/admin/settings/payment-gateway/test`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(testRes.status, 200);
    const testBody = (await testRes.json()) as any;
    assert.equal(testBody.data.ok, true);
  });

  test('Paystack webhook verifies Operator secret key, fulfills in-tenant, and rejects cross-tenant & invalid signatures', async () => {
    const tenantA = await seedOperator('Tenant A', 'tenant-a');
    const tenantB = await seedOperator('Tenant B', 'tenant-b');

    const secretA = 'sk_test_tenant_a_9999';
    const secretB = 'sk_live_tenant_b_8888';

    await gatewayResolver.saveSettings(tenantA.op.id, {
      provider: 'PAYSTACK',
      paystack: { publicKey: 'pk_test_a', secretKey: secretA },
    });
    await gatewayResolver.saveSettings(tenantB.op.id, {
      provider: 'BACHS',
      bachs: { apiKey: 'sk_live_bachs_b', webhookSecret: secretB },
    });

    globalThis.fetch = (async (url: any, init?: any) => {
      if (url.toString() === 'https://api.paystack.co/transaction/initialize') {
        const reqBody = JSON.parse(init.body);
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: 'https://checkout.paystack.com/pay_a_1',
              access_code: 'ac_a_1',
              reference: reqBody.reference,
            },
          }),
          { status: 200 }
        );
      }
      return originalFetch(url, init);
    }) as any;

    const initRes = await originalFetch(`${baseUrl}/api/public/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: tenantA.plan.id,
        amount: 500,
        phone: '+2348022223333',
        macAddress: 'AA:BB:CC:DD:EE:02',
      }),
    });
    assert.equal(initRes.status, 200);
    const initBody = (await initRes.json()) as any;
    const refA = initBody.reference;

    const customerB = await prisma.user.create({
      data: {
        operatorId: tenantB.op.id,
        phone: '+2348033334444',
        role: 'CUSTOMER',
      },
    });
    const paymentB = await prisma.payment.create({
      data: {
        operatorId: tenantB.op.id,
        userId: customerB.id,
        planId: tenantB.plan.id,
        amount: 500,
        status: 'PENDING',
        checkoutRequestId: 'chk_b_123',
      },
    });

    const badSigRes = await originalFetch(
      `${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': 'wrong_signature',
        },
        body: JSON.stringify({ event: 'charge.success', data: { reference: refA } }),
      }
    );
    assert.equal(badSigRes.status, 401);

    const crossPayload = JSON.stringify({
      event: 'charge.success',
      data: { reference: paymentB.checkoutRequestId },
    });
    const crossSig = crypto.createHmac('sha512', secretA).update(crossPayload).digest('hex');
    const crossRes = await originalFetch(
      `${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': crossSig,
        },
        body: crossPayload,
      }
    );
    assert.equal(crossRes.status, 403);

    const validPayloadA = JSON.stringify({
      event: 'charge.success',
      data: { reference: refA },
    });
    const validSigA = crypto.createHmac('sha512', secretA).update(validPayloadA).digest('hex');
    const okResA = await originalFetch(
      `${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': validSigA,
        },
        body: validPayloadA,
      }
    );
    assert.equal(okResA.status, 200);

    const fulfilledA = await prisma.payment.findFirst({ where: { checkoutRequestId: refA } });
    assert.equal(fulfilledA?.status, 'COMPLETED');

    const ts = String(Math.floor(Date.now() / 1000));
    const validPayloadB = JSON.stringify({
      event: 'collection.succeeded',
      data: { checkout_id: paymentB.checkoutRequestId, status: 'PAID' },
    });
    const validSigB = crypto
      .createHmac('sha256', secretB)
      .update(`${ts}.${validPayloadB}`)
      .digest('hex');
    const okResB = await originalFetch(
      `${baseUrl}/api/payments/webhook/${tenantB.op.id}/bachs`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bachs-signature': validSigB,
          'x-bachs-timestamp': ts,
        },
        body: validPayloadB,
      }
    );
    assert.equal(okResB.status, 200);

    const fulfilledB = await prisma.payment.findUnique({ where: { id: paymentB.id } });
    assert.equal(fulfilledB?.status, 'COMPLETED');

    const unknownPayload = JSON.stringify({
      event: 'charge.success',
      data: { reference: 'ref_does_not_exist' },
    });
    const unknownSig = crypto.createHmac('sha512', secretA).update(unknownPayload).digest('hex');
    const unknownRes = await originalFetch(
      `${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': unknownSig,
        },
        body: unknownPayload,
      }
    );
    assert.equal(unknownRes.status, 404);
    const unknownBody = (await unknownRes.json()) as any;
    assert.equal(unknownBody.error, 'Payment not found');
  });
});
