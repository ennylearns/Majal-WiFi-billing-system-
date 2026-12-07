import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { createPublicRouter } from '../public';
import { createPaymentsRouter } from '../payments';
import { createBillingRouter } from '../billing';
import { SubscriptionService } from '../../services/subscriptionService';
import { RouterService } from '../../services/routerService';
import { PaymentService } from '../../services/paymentService';
import { FakeHotspot } from '../../services/hotspotClient';
import { FakeWireguard } from '../../services/wireguardClient';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Subscription Billing, Soft Lock & Router Cap - Integration Tests', () => {
  let prisma: MockPrismaClient;
  let server: http.Server;
  let baseUrl: string;
  let nowMs = new Date('2026-06-01T00:00:00.000Z').getTime();
  const JWT_SECRET = 'test_jwt_secret_billing';
  const originalEnv = { ...process.env };

  let opLockedId: string;
  let opLockedToken: string;
  let opExemptId: string;
  let opExemptToken: string;
  let opActiveId: string;
  let opActiveToken: string;
  let lockedPlanId: string;
  let activeSessionToken: string;

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.MOCK_SERVICES = 'true';

    prisma = createMockPrisma();
    const clock = { now: () => new Date(nowMs) };

    const fakePlatformGateway = {
      initiateTransaction: async (params: any) => ({
        reference: `plat_${params.paymentId}`,
        access_code: `ac_${params.paymentId}`,
        authorization_url: `https://checkout.bachs.io/plat_${params.paymentId}`,
      }),
      verifyTransaction: async () => ({ status: 'PAID', amount: 8000 }),
      verifyWebhookSignature: (_raw: any, sig: string) => sig === 'valid_platform_sig',
    };

    const subscriptionService = new SubscriptionService(prisma, {
      clock,
      platformGateway: fakePlatformGateway,
    });

    const fakeWireguard = new FakeWireguard();
    const fakeHotspot = new FakeHotspot();
    const routerService = new RouterService(prisma, fakeWireguard, () => fakeHotspot, undefined, {
      jwtSecret: JWT_SECRET,
    });

    const paymentService = new PaymentService(prisma, undefined, undefined, undefined, subscriptionService);

    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use('/api/admin', createAdminRouter({ prisma, routerService, paymentService, subscriptionService }));
    app.use('/api/billing', createBillingRouter({ subscriptionService }));
    app.use('/api/payments', createPaymentsRouter({ paymentService, prisma }));
    app.use('/api/public', createPublicRouter({ prisma, routerService, paymentService, subscriptionService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;

    const opLocked = await prisma.operator.create({
      data: {
        name: 'Locked Hotspot',
        slug: 'locked-hotspot',
        subscriptionStatus: 'TRIAL',
        trialEndsAt: new Date(nowMs + 7 * DAY_MS),
      },
    });
    opLockedId = opLocked.id;
    const lockedUser = await prisma.user.create({
      data: {
        operatorId: opLockedId,
        email: 'locked@hotspot.ng',
        phone: '+2348010000001',
        role: 'OPERATOR',
        isActive: true,
      },
    });
    opLockedToken = jwt.sign({ userId: lockedUser.id, role: 'OPERATOR', operatorId: opLockedId }, JWT_SECRET);

    const opExempt = await prisma.operator.create({
      data: {
        name: 'Majal ISP',
        slug: 'majal-isp',
        billingExempt: true,
        subscriptionStatus: 'SOFT_LOCKED',
        trialEndsAt: new Date(nowMs - 10 * DAY_MS),
      },
    });
    opExemptId = opExempt.id;
    const exemptUser = await prisma.user.create({
      data: {
        operatorId: opExemptId,
        email: 'admin@majal.ng',
        phone: '+2348010000002',
        role: 'OPERATOR',
        isActive: true,
      },
    });
    opExemptToken = jwt.sign({ userId: exemptUser.id, role: 'OPERATOR', operatorId: opExemptId }, JWT_SECRET);

    const opActive = await prisma.operator.create({
      data: {
        name: 'Capped ISP',
        slug: 'capped-isp',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: new Date(nowMs + 30 * DAY_MS),
        maxRouters: 2,
      },
    });
    opActiveId = opActive.id;
    const activeUser = await prisma.user.create({
      data: {
        operatorId: opActiveId,
        email: 'capped@isp.ng',
        phone: '+2348010000003',
        role: 'OPERATOR',
        isActive: true,
      },
    });
    opActiveToken = jwt.sign({ userId: activeUser.id, role: 'OPERATOR', operatorId: opActiveId }, JWT_SECRET);

    const plan = await prisma.plan.create({
      data: {
        operatorId: opLockedId,
        name: '1 Day Unlimited',
        price: 500,
        duration: 1440,
        dataLimit: 'Unlimited',
        speedLimit: '10Mbps',
        isActive: true,
      },
    });
    lockedPlanId = plan.id;

    const customer = await prisma.user.create({
      data: {
        operatorId: opLockedId,
        phone: '+2348099990001',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const session = await prisma.session.create({
      data: {
        operatorId: opLockedId,
        userId: customer.id,
        planId: lockedPlanId,
        status: 'ACTIVE',
        sessionToken: 'active_sess_tok_123',
        endTime: new Date(Date.now() + 12 * 60 * 60 * 1000),
      },
    });
    activeSessionToken = session.sessionToken;
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  test('enforces maxRouters cap on POST /api/admin/routers', async () => {
    for (let i = 1; i <= 2; i += 1) {
      const res = await fetch(`${baseUrl}/api/admin/routers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opActiveToken}`,
        },
        body: JSON.stringify({ name: `Router ${i}`, location: `Site ${i}` }),
      });
      assert.equal(res.status, 201);
    }

    const thirdRes = await fetch(`${baseUrl}/api/admin/routers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opActiveToken}`,
      },
      body: JSON.stringify({ name: 'Router 3', location: 'Site 3' }),
    });
    assert.equal(thirdRes.status, 403);
    const body = (await thirdRes.json()) as any;
    assert.equal(body.code, 'ROUTER_LIMIT_REACHED');
    assert.match(body.error, /2 routers max/i);
  });

  test('billingExempt operator bypasses Soft Lock on all admin routes', async () => {
    const res = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${opExemptToken}` },
    });
    assert.equal(res.status, 200);
  });

  test('Soft Lock blocks non-billing admin routes with 402, pauses portal purchases, keeps active sessions alive, and unlocks via Platform Bachs webhook', async () => {
    nowMs = new Date('2026-06-12T00:00:00.000Z').getTime();

    const lockedDashboard = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${opLockedToken}` },
    });
    assert.equal(lockedDashboard.status, 402);
    const lockedBody = (await lockedDashboard.json()) as any;
    assert.equal(lockedBody.code, 'SUBSCRIPTION_LOCKED');

    const billingRes = await fetch(`${baseUrl}/api/admin/billing`, {
      headers: { Authorization: `Bearer ${opLockedToken}` },
    });
    assert.equal(billingRes.status, 200);
    const billingBody = (await billingRes.json()) as any;
    assert.equal(billingBody.data.status, 'SOFT_LOCKED');
    assert.equal(billingBody.data.maxRouters, 5);

    const portalRes = await fetch(`${baseUrl}/api/public/portal/locked-hotspot`);
    assert.equal(portalRes.status, 200);
    const portalBody = (await portalRes.json()) as any;
    assert.equal(portalBody.data.operator.serviceUnavailable, true);
    assert.equal(portalBody.data.operator.subscriptionStatus, 'SOFT_LOCKED');

    const checkoutPauseRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+2348099990002',
        planId: lockedPlanId,
        amount: 500,
      }),
    });
    assert.equal(checkoutPauseRes.status, 503);
    const pauseBody = (await checkoutPauseRes.json()) as any;
    assert.equal(pauseBody.error, 'Service temporarily unavailable');

    const connectRes = await fetch(`${baseUrl}/api/public/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: activeSessionToken }),
    });
    assert.equal(connectRes.status, 200);

    const initRes = await fetch(`${baseUrl}/api/admin/billing/checkout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${opLockedToken}` },
    });
    assert.equal(initRes.status, 200);
    const initBody = (await initRes.json()) as any;
    assert.equal(initBody.data.amount, 8000);
    assert.ok(initBody.data.reference);

    const badWebhook = await fetch(`${baseUrl}/api/billing/webhook/bachs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-bachs-signature-v2': 'invalid_sig',
        'x-bachs-timestamp': '1700000000',
      },
      body: JSON.stringify({
        event: 'collection.succeeded',
        data: { checkout_id: initBody.data.reference, status: 'PAID' },
      }),
    });
    assert.equal(badWebhook.status, 401);

    const goodWebhook = await fetch(`${baseUrl}/api/billing/webhook/bachs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-bachs-signature-v2': 'valid_platform_sig',
        'x-bachs-timestamp': '1700000000',
      },
      body: JSON.stringify({
        event: 'collection.succeeded',
        data: { checkout_id: initBody.data.reference, status: 'PAID' },
      }),
    });
    assert.equal(goodWebhook.status, 200);

    const unlockedDashboard = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${opLockedToken}` },
    });
    assert.equal(unlockedDashboard.status, 200);
  });
});
