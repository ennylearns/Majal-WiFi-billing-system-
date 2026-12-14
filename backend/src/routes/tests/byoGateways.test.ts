import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { createPublicRouter } from '../public';
import { createPaymentsRouter } from '../payments';
import { PaymentService } from '../../services/paymentService';
import { SessionService } from '../../services/sessionService';
import { UserAuthService } from '../../services/userAuthService';
import { FakeHotspot } from '../../services/hotspotClient';
import { GatewayResolver } from '../../services/gatewayResolver';

const JWT_SECRET = 'byo_gateways_test_secret';
const ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
const FIXED_NOW_MS = 1_700_000_000_000;

async function setup(
  respond: (url: string, init?: RequestInit) => Response | Promise<Response> = () =>
    new Response(JSON.stringify({ status: true, data: [] }), { status: 200 })
) {
  const prisma = createMockPrisma();
  const fakeHotspot = new FakeHotspot();
  const gatewayResolver = new GatewayResolver(prisma, {
    fetchFn: async (input, init) => respond(input.toString(), init),
    clock: () => FIXED_NOW_MS,
    encryptionKey: ENCRYPTION_KEY,
  });
  const sessionService = new SessionService(prisma, () => fakeHotspot);
  const userAuthService = new UserAuthService(prisma, sessionService, { jwtSecret: JWT_SECRET });
  const paymentService = new PaymentService(prisma, undefined, sessionService, gatewayResolver);

  const app = express();
  app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/admin', createAdminRouter({ prisma, sessionService, paymentService, gatewayResolver, userAuthService }));
  app.use('/api/public', createPublicRouter({ prisma, sessionService, paymentService }));
  app.use('/api/payments', createPaymentsRouter({ prisma, paymentService }));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function seedOperator(name: string, slug: string) {
    const op = await prisma.operator.create({ data: { name, slug } });
    const owner = await prisma.user.create({
      data: { operatorId: op.id, email: `${slug}@owner.test`, phone: `+234800${Math.floor(1000000 + Math.random() * 8999999)}`, role: 'OPERATOR', isActive: true },
    });
    const token = jwt.sign({ userId: owner.id, role: 'OPERATOR', operatorId: op.id }, JWT_SECRET);
    const router = await prisma.router.create({
      data: { operatorId: op.id, name: `${name} Router`, location: 'Zone 1', host: '10.250.0.10', port: 8728, username: 'admin', password: 'pw', isActive: true },
    });
    const plan = await prisma.plan.create({
      data: { operatorId: op.id, routerId: router.id, name: '1 Hour Pass', price: 500, duration: 1, dataLimit: 'Unlimited', speedLimit: '10Mbps', isActive: true },
    });
    return { op, token, router, plan };
  }

  const cleanup = async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  };

  return { baseUrl, gatewayResolver, seedOperator, cleanup };
}

describe('BYO Payment Gateways & Multi-Tenant Webhooks - Integration Tests', () => {
  test('unconfigured operator returns clean error on paid checkout while Free Trial still works', async () => {
    const { baseUrl, seedOperator, cleanup } = await setup();
    try {
      const { router, plan } = await seedOperator('Unconfigured ISP', 'unconf-isp');

      const payRes = await fetch(`${baseUrl}/api/public/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: plan.id, amount: 500, phone: '+2348011112222' }),
      });
      assert.equal(payRes.status, 400);
      const payBody = (await payRes.json()) as any;
      assert.equal(payBody.success, false);
      assert.equal(payBody.error, 'Online payments not yet configured');

      const trialRes = await fetch(`${baseUrl}/api/public/trial/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ routerId: router.id, macAddress: 'AA:BB:CC:DD:EE:01' }),
      });
      assert.equal(trialRes.status, 201);
    } finally {
      await cleanup();
    }
  });

  test('admin settings API saves encrypted Paystack credentials, masks secrets, and tests connection', async () => {
    const { baseUrl, seedOperator, cleanup } = await setup((url) => {
      if (url.startsWith('https://api.paystack.co/bank')) {
        return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
      const { op, token } = await seedOperator('Paystack ISP', 'paystack-isp');

      const initialRes = await fetch(`${baseUrl}/api/admin/settings/payment-gateway`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(initialRes.status, 200);
      const initialBody = (await initialRes.json()) as any;
      assert.equal(initialBody.data.isConfigured, false);
      assert.equal(initialBody.data.webhookUrls.paystack, `${baseUrl}/api/payments/webhook/${op.id}/paystack`);

      const saveRes = await fetch(`${baseUrl}/api/admin/settings/payment-gateway`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'PAYSTACK',
          paystack: { publicKey: 'pk_test_alpha_1234', secretKey: 'sk_test_alpha_5678' },
        }),
      });
      assert.equal(saveRes.status, 200);
      const saveBody = (await saveRes.json()) as any;
      assert.equal(saveBody.data.isConfigured, true);
      assert.equal(saveBody.data.provider, 'PAYSTACK');
      assert.equal(saveBody.data.paystack.secretKey.last4, '5678');
      assert.equal(JSON.stringify(saveBody).includes('sk_test_alpha_5678'), false);

      const testRes = await fetch(`${baseUrl}/api/admin/settings/payment-gateway/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(testRes.status, 200);
      assert.equal(((await testRes.json()) as any).data.ok, true);
    } finally {
      await cleanup();
    }
  });

  test('Paystack and Bachs webhooks verify tenant secret, fulfill in-tenant, and reject cross-tenant & invalid signatures', async () => {
    const { baseUrl, gatewayResolver, seedOperator, cleanup } = await setup((url, init) => {
      if (url === 'https://api.paystack.co/transaction/initialize') {
        const reqBody = JSON.parse(init?.body as string);
        return new Response(
          JSON.stringify({ status: true, data: { authorization_url: 'https://checkout.paystack.com/pay_a_1', access_code: 'ac_a_1', reference: reqBody.reference } }),
          { status: 200 }
        );
      }
      if (url === 'https://api.bachs.io/v1/checkout-sessions') {
        return new Response(
          JSON.stringify({ checkout_id: 'chk_b_123', checkout_url: 'https://checkout.bachs.io/chk_b_123' }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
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

      const initARes = await fetch(`${baseUrl}/api/public/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: tenantA.plan.id, amount: 500, phone: '+2348022223333', macAddress: 'AA:BB:CC:DD:EE:02' }),
      });
      assert.equal(initARes.status, 200);
      const refA = ((await initARes.json()) as any).reference;

      const initBRes = await fetch(`${baseUrl}/api/public/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: tenantB.plan.id, amount: 500, phone: '+2348033334444', macAddress: 'AA:BB:CC:DD:EE:03' }),
      });
      assert.equal(initBRes.status, 200);
      const refB = ((await initBRes.json()) as any).reference;

      const badSigRes = await fetch(`${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': 'wrong_signature' },
        body: JSON.stringify({ event: 'charge.success', data: { reference: refA } }),
      });
      assert.equal(badSigRes.status, 401);

      const crossPayload = JSON.stringify({ event: 'charge.success', data: { reference: refB } });
      const crossSig = crypto.createHmac('sha512', secretA).update(crossPayload).digest('hex');
      const crossRes = await fetch(`${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': crossSig },
        body: crossPayload,
      });
      assert.equal(crossRes.status, 403);

      const validPayloadA = JSON.stringify({ event: 'charge.success', data: { reference: refA } });
      const validSigA = crypto.createHmac('sha512', secretA).update(validPayloadA).digest('hex');
      const okResA = await fetch(`${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': validSigA },
        body: validPayloadA,
      });
      assert.equal(okResA.status, 200);

      const paymentsARes = await fetch(`${baseUrl}/api/admin/payments`, {
        headers: { Authorization: `Bearer ${tenantA.token}` },
      });
      const paymentsA = ((await paymentsARes.json()) as any).data.payments;
      assert.equal(paymentsA.find((p: any) => p.checkoutRequestId === refA)?.status, 'COMPLETED');

      const ts = String(Math.floor(FIXED_NOW_MS / 1000));
      const validPayloadB = JSON.stringify({ event: 'collection.succeeded', data: { checkout_id: refB, status: 'PAID' } });
      const validSigB = crypto.createHmac('sha256', secretB).update(`${ts}.${validPayloadB}`).digest('hex');
      const okResB = await fetch(`${baseUrl}/api/payments/webhook/${tenantB.op.id}/bachs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-bachs-signature': validSigB, 'x-bachs-timestamp': ts },
        body: validPayloadB,
      });
      assert.equal(okResB.status, 200);

      const paymentsBRes = await fetch(`${baseUrl}/api/admin/payments`, {
        headers: { Authorization: `Bearer ${tenantB.token}` },
      });
      const paymentsB = ((await paymentsBRes.json()) as any).data.payments;
      assert.equal(paymentsB.find((p: any) => p.checkoutRequestId === refB)?.status, 'COMPLETED');

      const unknownPayload = JSON.stringify({ event: 'charge.success', data: { reference: 'ref_does_not_exist' } });
      const unknownSig = crypto.createHmac('sha512', secretA).update(unknownPayload).digest('hex');
      const unknownRes = await fetch(`${baseUrl}/api/payments/webhook/${tenantA.op.id}/paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': unknownSig },
        body: unknownPayload,
      });
      assert.equal(unknownRes.status, 404);
      assert.equal(((await unknownRes.json()) as any).error, 'Payment not found');
    } finally {
      await cleanup();
    }
  });
});
